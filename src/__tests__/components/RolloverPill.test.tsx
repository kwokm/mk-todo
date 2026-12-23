import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { keepOpenOverToasts, RolloverPill } from "@/components/RolloverPill";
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

type Call = { url: string; method: string; body: { completed?: boolean; moves?: unknown[]; token?: string } };
type Hold = { when: (call: Call) => boolean; until: Promise<void> };

function mockApi(
  candidates: RolloverTodo[],
  { fail = false, hold, undo = false, undoOrder }: { fail?: boolean; hold?: Hold; undo?: boolean; undoOrder?: string[] } = {}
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
        const order = undoOrder ?? candidates.map((c) => c.id);
        server = [...server, ...back].sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
        return { ok: true, status: 200, json: async () => ({ success: true, restored: back.length }) };
      }
      if (method === "POST") {
        const swept = (t: RolloverTodo) =>
          !t.completed &&
          body.moves.some(
            (m: { todoId: string; fromSource: string }) => m.todoId === t.id && m.fromSource === t.fromSource
          );
        const taken = server.filter(swept);
        server = server.filter((t) => !swept(t));
        const token = `tok-${stashed.size}`;
        if (undo && taken.length) stashed.set(token, taken);
        return {
          ok: true,
          json: async () => ({ success: true, moved: taken.length, ...(undo && taken.length && { undo: token }) }),
        };
      }
      if (method === "PATCH") {
        const id = url.split("/").pop();
        const todo = candidates.find((t) => t.id === id)!;
        server = body.completed ? server.filter((t) => t.id !== id) : [...server.filter((t) => t.id !== id), todo];
        return { ok: true, json: async () => ({ ...todo, completed: body.completed }) };
      }
      return { ok: true, json: async () => ({ todos: server.filter((t) => !t.completed) }) };
    })
  );
  return calls;
}

function renderPill() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <RolloverPill todayKey={TODAY} />
    </QueryClientProvider>
  );
  return { ...view, client };
}

async function openPopover(count = 3) {
  await userEvent.click(await screen.findByRole("button", { name: `${count} unfinished from earlier` }));
  return screen.findByRole("dialog", { name: "Unfinished from earlier" });
}

const moveButton = (text: string) => screen.getByRole("button", { name: "Move to today", description: text });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("RolloverPill races", () => {
  it("deduplicates rapid move clicks and excludes an in-flight todo from Move all", async () => {
    const calls = mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    const btn = moveButton("Reply to landlord");
    fireEvent.click(btn);
    fireEvent.click(btn);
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

  it("regroups a todo relocated by another tab and moves it from its new source", async () => {
    mockApi(CANDIDATES);
    const { client } = renderPill();
    const dialog = await openPopover();

    const relocated = CANDIDATES.map((t) => (t.id === "c" ? { ...t, fromSource: "day:2026-11-20" } : t));
    const calls = mockApi(relocated);
    await client.invalidateQueries({ queryKey: ["rollover"] });
    await waitFor(() => expect(within(dialog).getByRole("region", { name: "Fri, Nov 20" })).toBeInTheDocument());

    await userEvent.click(moveButton("Return library books"));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
    expect(calls[0].body).toEqual({
      moves: [{ todoId: "c", fromSource: "day:2026-11-20" }],
      toSource: `day:${TODAY}`,
    });
  });

  it("settles a slow undo into server order while preserving checked rows and keeping the popover open over toasts", async () => {
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    mockApi([...CANDIDATES, candidate("d", "Water the plants", "2026-12-02")], {
      undo: true,
      undoOrder: ["a", "d", "b", "c"],
      hold: { when: (c) => c.url === "/api/todos/undo", until: hold },
    });
    const { client } = renderPill();
    const dialog = await openPopover(4);

    await userEvent.click(moveButton("Reply to landlord"));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Return library books" }));
    await waitFor(() => expect(client.isFetching()).toBe(0));

    // Clicking inside a Sonner toast must not dismiss the popover.
    const toaster = document.createElement("ol");
    toaster.setAttribute("data-sonner-toaster", "");
    toaster.innerHTML = '<li data-sonner-toast><button type="button">Undo</button></li>';
    document.body.append(toaster);
    const onToast = { target: toaster.querySelector("button"), preventDefault: vi.fn() };
    keepOpenOverToasts(onToast);
    expect(onToast.preventDefault).toHaveBeenCalledOnce();
    toaster.remove();

    const [, data] = toastSuccess.mock.calls.at(-1)!;
    let undone!: Promise<void>;
    act(() => {
      undone = (data as { action: { onClick: () => Promise<void> } }).action.onClick();
    });
    expect(await within(dialog).findByRole("checkbox", { name: "Reply to landlord" })).toBeInTheDocument();

    release();
    await act(() => undone);
    await waitFor(() => expect(client.isFetching()).toBe(0));

    // Server returned ["Water the plants", "Reply to landlord"] while "Return library books"
    // stayed held locally as checked off before its anchor ("Water the plants").
    await waitFor(() =>
      expect(
        within(within(dialog).getByRole("region", { name: "Yesterday" }))
          .getAllByRole("listitem")
          .map((li) => li.textContent)
      ).toEqual(["Return library books", "Water the plants", "Reply to landlord"])
    );
    expect(within(dialog).getByRole("checkbox", { name: "Return library books" })).toHaveAttribute("aria-checked", "true");
  });

  it("reports stale moves handled elsewhere and rolls back failed writes", async () => {
    mockApi(CANDIDATES);
    renderPill();
    await openPopover();

    mockApi(CANDIDATES.map((t) => ({ ...t, completed: true })));
    await userEvent.click(screen.getByRole("button", { name: "Move all to today" }));
    await waitFor(() => expect(toastInfo).toHaveBeenCalledWith("Already completed, moved, or deleted elsewhere"));
    expect(toastSuccess).not.toHaveBeenCalled();

    cleanup();
    mockApi(CANDIDATES, { fail: true });
    renderPill();
    await openPopover();
    await userEvent.click(moveButton("Renew passport"));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Failed to roll todos over"));
    expect(screen.getByRole("checkbox", { name: "Renew passport" })).toBeInTheDocument();
  });
});
