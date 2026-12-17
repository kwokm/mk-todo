import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RolloverPill, rolloverDayLabel } from "@/components/RolloverPill";
import type { RolloverTodo } from "@/hooks/useTodos";

const { toastSuccess, toastInfo, toastError } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastInfo: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: toastSuccess, info: toastInfo, error: toastError },
}));

const TODAY = "2026-12-03";

const candidate = (id: string, text: string, day: string): RolloverTodo => ({
  id,
  text,
  completed: false,
  createdAt: "x",
  updatedAt: "x",
  fromSource: `day:${day}`,
});

const CANDIDATES = [
  candidate("a", "Renew passport", "2026-11-24"),
  candidate("b", "Reply to landlord", "2026-12-02"),
  candidate("c", "Return library books", "2026-12-02"),
];

type Call = { url: string; method: string; body: { completed?: boolean } };

type Hold = { when: (call: Call) => boolean; until: Promise<void> };

/**
 * Serves the rollover preview from `candidates`; POSTs and PATCHes are
 * recorded, applied to the server-side list, and fail when `fail` is set.
 * Writes matching `hold.when` stay in flight until `hold.until` resolves.
 * With `undo`, a sweep answers with a token that POST /api/todos/undo
 * redeems, putting what it moved back where it stood — or, with
 * `undoOrder`, into that order, as if another tab reordered meanwhile.
 */
function mockApi(
  candidates: RolloverTodo[],
  {
    fail = false,
    hold,
    undo = false,
    undoOrder,
  }: { fail?: boolean; hold?: Hold; undo?: boolean; undoOrder?: string[] } = {}
) {
  let server = [...candidates];
  const calls: Call[] = [];
  const stashed = new Map<string, RolloverTodo[]>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (method !== "GET") calls.push({ url, method, body });
      if (method !== "GET" && hold?.when({ url, method, body })) await hold.until;
      if (fail && method !== "GET") return { ok: false, json: async () => ({}) };
      if (url === "/api/todos/undo") {
        const back = stashed.get(body.token) ?? [];
        stashed.delete(body.token);
        // Back in their old places, as the route restores their scores.
        const order = undoOrder ?? candidates.map((c) => c.id);
        const place = (t: RolloverTodo) => order.indexOf(t.id);
        server = [...server, ...back].sort((x, y) => place(x) - place(y));
        return { ok: true, status: 200, json: async () => ({ success: true, restored: back.length }) };
      }
      if (method === "POST") {
        // Like the route, move and count only the unfinished todos still in
        // the day they're swept from; one moved elsewhere stays where it
        // went, one checked off stays done in its day.
        const swept = (t: RolloverTodo) =>
          !t.completed &&
          body.moves.some(
            (m: { todoId: string; fromSource: string }) =>
              m.todoId === t.id && m.fromSource === t.fromSource
          );
        const taken = server.filter(swept);
        const moved = taken.length;
        server = server.filter((t) => !swept(t));
        const token = `tok-${stashed.size}`;
        if (undo && moved) stashed.set(token, taken);
        return {
          ok: true,
          json: async () => ({ success: true, moved, ...(undo && moved && { undo: token }) }),
        };
      }
      if (method === "PATCH") {
        const id = url.split("/").pop();
        const todo = candidates.find((t) => t.id === id)!;
        server = body.completed
          ? server.filter((t) => t.id !== id)
          : [...server.filter((t) => t.id !== id), todo];
        return { ok: true, json: async () => ({ ...todo, completed: body.completed }) };
      }
      return { ok: true, json: async () => ({ todos: server.filter((t) => !t.completed) }) };
    })
  );
  return calls;
}

function renderPill() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <RolloverPill todayKey={TODAY} />
    </QueryClientProvider>
  );
  return { ...view, client };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

async function openPopover() {
  await userEvent.click(
    await screen.findByRole("button", { name: "3 unfinished from earlier" })
  );
  return screen.findByRole("dialog", { name: "Unfinished from earlier" });
}

const moveButton = (text: string) =>
  screen.getByRole("button", { name: "Move to today", description: text });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("rolloverDayLabel", () => {
  it("names the day before today Yesterday", () => {
    expect(rolloverDayLabel("day:2026-12-02", TODAY)).toBe("Yesterday");
  });

  it("formats older days as weekday, month and day", () => {
    expect(rolloverDayLabel("day:2026-11-24", TODAY)).toBe("Tue, Nov 24");
  });
});

describe("RolloverPill", () => {
  it("renders nothing when no earlier todos are unfinished", async () => {
    mockApi([]);
    const { container } = renderPill();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("previews candidates grouped by day, oldest first", async () => {
    mockApi(CANDIDATES);
    renderPill();
    const dialog = await openPopover();

    const days = within(dialog).getAllByRole("heading").map((h) => h.textContent);
    expect(days).toEqual(["Tue, Nov 24", "Yesterday"]);
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(3);
    expect(
      within(dialog).getByRole("region", { name: "Yesterday" })
    ).toHaveTextContent("Reply to landlordReturn library books");
  });

  it("moves a single todo to today and keeps the popover open", async () => {
    const calls = mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    await userEvent.click(moveButton("Reply to landlord"));

    await waitFor(() =>
      expect(screen.queryByRole("checkbox", { name: "Reply to landlord" })).toBeNull()
    );
    expect(calls).toEqual([
      {
        url: "/api/todos/rollover",
        method: "POST",
        body: {
          moves: [{ todoId: "b", fromSource: "day:2026-12-02" }],
          toSource: `day:${TODAY}`,
        },
      },
    ]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(moveButton("Return library books")).toHaveFocus());
    expect(
      screen.getByRole("button", { name: "2 unfinished from earlier" })
    ).toBeInTheDocument();
  });

  it("sends one move when the button is clicked twice in a row", async () => {
    const calls = mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    const button = moveButton("Reply to landlord");
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "2 unfinished from earlier" })
      ).toBeInTheDocument()
    );
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("leaves a todo that is already moving out of Move all", async () => {
    const calls = mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    fireEvent.click(moveButton("Reply to landlord"));
    fireEvent.click(screen.getByRole("button", { name: "Move all to today" }));

    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
    expect(calls.map((c) => c.body)).toEqual([
      { moves: [{ todoId: "b", fromSource: "day:2026-12-02" }], toSource: `day:${TODAY}` },
      {
        moves: [
          { todoId: "a", fromSource: "day:2026-11-24" },
          { todoId: "c", fromSource: "day:2026-12-02" },
        ],
        toSource: `day:${TODAY}`,
      },
    ]);
  });

  it("checks a todo off in place, and can uncheck it before closing", async () => {
    const calls = mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    const box = screen.getByRole("checkbox", { name: "Renew passport" });
    await userEvent.click(box);

    expect(box).toHaveAttribute("aria-checked", "true");
    expect(
      screen.queryByRole("button", { name: "Move to today", description: "Renew passport" })
    ).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "2 unfinished from earlier" })
      ).toBeInTheDocument()
    );

    await userEvent.click(box);
    expect(box).toHaveAttribute("aria-checked", "false");
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["PATCH", "/api/todos/a", { completed: true }],
      ["PATCH", "/api/todos/a", { completed: false }],
    ]);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "3 unfinished from earlier" })
      ).toBeInTheDocument()
    );
  });

  it("keeps the count when a todo is unchecked and the popover closed at once", async () => {
    const uncheck = deferred();
    mockApi(CANDIDATES, {
      hold: { when: (c) => c.body.completed === false, until: uncheck.promise },
    });
    renderPill();
    await openPopover();

    const box = screen.getByRole("checkbox", { name: "Renew passport" });
    await userEvent.click(box);
    // Let the check-off settle and refetch, so the server copy lacks the row.
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));

    await userEvent.click(box);
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "3 unfinished from earlier" })
      ).toBeInTheDocument()
    );
    uncheck.resolve();
  });

  it("moves every unchecked todo at once and closes", async () => {
    const calls = mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    await userEvent.click(screen.getByRole("checkbox", { name: "Renew passport" }));
    await userEvent.click(screen.getByRole("button", { name: "Move all to today" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const sweep = calls.find((c) => c.method === "POST");
    expect(sweep?.body).toEqual({
      moves: [
        { todoId: "b", fromSource: "day:2026-12-02" },
        { todoId: "c", fromSource: "day:2026-12-02" },
      ],
      toSource: `day:${TODAY}`,
    });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Moved 2 unfinished todos to today")
    );
  });

  it("says nothing moved when every todo is already gone from the server", async () => {
    mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    // Swept or deleted from another tab, which this one hasn't refetched.
    const calls = mockApi([]);
    await userEvent.click(screen.getByRole("button", { name: "Move all to today" }));

    await waitFor(() =>
      expect(toastInfo).toHaveBeenCalledWith("Already completed, moved, or deleted elsewhere")
    );
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("says nothing moved when every todo was checked off elsewhere", async () => {
    mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    // Checked off in another tab, which this one hasn't refetched.
    mockApi(CANDIDATES.map((t) => ({ ...t, completed: true })));
    await userEvent.click(screen.getByRole("button", { name: "Move all to today" }));

    await waitFor(() =>
      expect(toastInfo).toHaveBeenCalledWith("Already completed, moved, or deleted elsewhere")
    );
    expect(toastSuccess).not.toHaveBeenCalled();
    // They stay done in their days, so nothing is left from earlier.
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  });

  it("says nothing moved when a todo has since moved to another earlier day", async () => {
    mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    // Another tab dragged each todo to a different earlier day.
    mockApi(CANDIDATES.map((t) => ({ ...t, fromSource: "day:2026-11-30" })));
    await userEvent.click(screen.getByRole("button", { name: "Move all to today" }));

    await waitFor(() =>
      expect(toastInfo).toHaveBeenCalledWith("Already completed, moved, or deleted elsewhere")
    );
    expect(toastSuccess).not.toHaveBeenCalled();
    // They stay unfinished where they went, so the refetch brings them back.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "3 unfinished from earlier" })
      ).toBeInTheDocument()
    );
  });

  describe("when a refetch finds a todo on another earlier day", () => {
    // Another tab dragged "Return library books" from yesterday to Nov 20.
    const relocated = CANDIDATES.map((t) =>
      t.id === "c" ? { ...t, fromSource: "day:2026-11-20" } : t
    );

    async function openThenRelocate() {
      mockApi(CANDIDATES);
      const { client } = renderPill();
      const dialog = await openPopover();
      const calls = mockApi(relocated);
      await client.invalidateQueries({ queryKey: ["rollover"] });
      await waitFor(() =>
        expect(within(dialog).getByRole("region", { name: "Fri, Nov 20" })).toBeInTheDocument()
      );
      return { dialog, calls };
    }

    it("regroups the row under its new day, in day order", async () => {
      const { dialog } = await openThenRelocate();

      const days = within(dialog).getAllByRole("heading").map((h) => h.textContent);
      expect(days).toEqual(["Fri, Nov 20", "Tue, Nov 24", "Yesterday"]);
      expect(within(dialog).getByRole("region", { name: "Fri, Nov 20" })).toHaveTextContent(
        "Return library books"
      );
      expect(within(dialog).getByRole("region", { name: "Yesterday" })).not.toHaveTextContent(
        "Return library books"
      );
    });

    it("moves it to today from the day it now lives in", async () => {
      const { calls } = await openThenRelocate();

      await userEvent.click(moveButton("Return library books"));

      await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
      expect(calls[0].body).toEqual({
        moves: [{ todoId: "c", fromSource: "day:2026-11-20" }],
        toSource: `day:${TODAY}`,
      });
      // Focus passes to the next row as listed, the first in Nov 24.
      await waitFor(() => expect(moveButton("Renew passport")).toHaveFocus());
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "2 unfinished from earlier" })
        ).toBeInTheDocument()
      );
    });

    it("sweeps it with the rest on Move all", async () => {
      const { calls } = await openThenRelocate();

      await userEvent.click(screen.getByRole("button", { name: "Move all to today" }));

      await waitFor(() =>
        expect(toastSuccess).toHaveBeenCalledWith("Moved 3 unfinished todos to today")
      );
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({
        moves: [
          { todoId: "c", fromSource: "day:2026-11-20" },
          { todoId: "a", fromSource: "day:2026-11-24" },
          { todoId: "b", fromSource: "day:2026-12-02" },
        ],
        toSource: `day:${TODAY}`,
      });
      expect(toastInfo).not.toHaveBeenCalled();
    });

    it("keeps it under its new day once checked off", async () => {
      const { dialog } = await openThenRelocate();

      await userEvent.click(screen.getByRole("checkbox", { name: "Return library books" }));
      // The check-off drops the row from the preview; it stays listed, struck.
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "2 unfinished from earlier" })
        ).toBeInTheDocument()
      );

      expect(within(dialog).getByRole("region", { name: "Fri, Nov 20" })).toHaveTextContent(
        "Return library books"
      );
    });
  });

  it("holds a checked-off row in its day when the row after it moves to a later day", async () => {
    const todos = [
      candidate("a", "Renew passport", "2026-11-24"),
      candidate("e", "Book the dentist", "2026-11-24"),
      candidate("f", "Call the bank", "2026-11-24"),
      candidate("b", "Reply to landlord", "2026-12-02"),
    ];
    mockApi(todos);
    const { client } = renderPill();
    await userEvent.click(
      await screen.findByRole("button", { name: "4 unfinished from earlier" })
    );
    const dialog = await screen.findByRole("dialog", { name: "Unfinished from earlier" });
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Renew passport" }));
    await waitFor(() => expect(client.isFetching()).toBe(0));

    // Another tab dragged "Book the dentist" on to yesterday.
    mockApi([todos[2], todos[3], { ...todos[1], fromSource: "day:2026-12-02" }]);
    await client.invalidateQueries({ queryKey: ["rollover"] });

    const day = (name: string) =>
      within(within(dialog).getByRole("region", { name }))
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    await waitFor(() =>
      expect(day("Yesterday")).toEqual(["Reply to landlord", "Book the dentist"])
    );
    expect(day("Tue, Nov 24")).toEqual(["Renew passport", "Call the bank"]);
  });

  it("counts only the todos the server still held", async () => {
    mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    mockApi([CANDIDATES[2]]);
    await userEvent.click(screen.getByRole("button", { name: "Move all to today" }));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Moved 1 unfinished todo to today")
    );
    expect(toastInfo).not.toHaveBeenCalled();
  });

  it("closes when a background refetch empties the list", async () => {
    mockApi(CANDIDATES);
    const { client } = renderPill();
    await openPopover();

    // Swept from another tab or device.
    mockApi([]);
    await client.invalidateQueries({ queryKey: ["rollover"] });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("stays open over a refetched empty list while a row is checked", async () => {
    mockApi(CANDIDATES);
    const { client } = renderPill();
    await openPopover();
    await userEvent.click(screen.getByRole("checkbox", { name: "Renew passport" }));

    mockApi([]);
    await client.invalidateQueries({ queryKey: ["rollover"] });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "All caught up" })).toBeInTheDocument()
    );
    expect(screen.getByRole("checkbox", { name: "Renew passport" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });

  it("puts a todo back when the move fails", async () => {
    mockApi(CANDIDATES, { fail: true });
    renderPill();
    await openPopover();

    await userEvent.click(moveButton("Renew passport"));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Failed to roll todos over"));
    expect(screen.getByRole("checkbox", { name: "Renew passport" })).toBeInTheDocument();
  });

  it("unchecks a todo again when checking it off fails", async () => {
    mockApi(CANDIDATES, { fail: true });
    renderPill();
    await openPopover();

    const box = screen.getByRole("checkbox", { name: "Renew passport" });
    await userEvent.click(box);

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Failed to update todo"));
    expect(box).toHaveAttribute("aria-checked", "false");
  });
});
