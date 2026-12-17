import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { detailsPatch, useUpdateDetails, type UpdateDetailsArgs } from "@/hooks/useUpdateDetails";
import { applyDetails, type DetailsPatch } from "@/lib/details";
import type { ChecklistItem, DayTodosResponse, Todo } from "@/lib/types";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

const TODAY = "2026-12-03";
const SOURCE = `day:${TODAY}`;
const DAY = ["dayTodos", TODAY];

const item = (id: string, done = false): ChecklistItem => ({ id, text: `Item ${id}`, done });

const todo = (fields: Partial<Todo> = {}): Todo => ({
  id: "a",
  text: "Pack",
  completed: false,
  createdAt: "",
  updatedAt: "",
  ...fields,
});

let queryClient: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

const hook = (id = "a") => renderHook(() => useUpdateDetails(id), { wrapper }).result.current;

function seed(...todos: Todo[]) {
  queryClient.setQueryData<DayTodosResponse>(DAY, { date: TODAY, todos });
}

const cached = (id = "a") =>
  queryClient.getQueryData<DayTodosResponse>(DAY)!.todos.find((t) => t.id === id)!;

const stale = () => queryClient.getQueryState(DAY)?.isInvalidated;

/** Let pending promise callbacks run. */
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

type Request = { id: string; body: DetailsPatch; answer: (ok?: boolean) => void };

/**
 * A server holding each todo's stored state, answering each PATCH only when
 * the test calls `answer`. A successful answer stores the patch and responds
 * with the todo as stored.
 */
function server(...stored: Todo[]) {
  const todos = new Map(stored.map((t) => [t.id, t]));
  const requests: Request[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const id = url.split("/").pop()!;
      const body = JSON.parse(init.body as string) as DetailsPatch;
      const ok = await new Promise<boolean>((resolve) =>
        requests.push({ id, body, answer: (ok = true) => resolve(ok) })
      );
      if (!ok) return { ok: false, status: 500, json: async () => ({}) };
      const next = applyDetails(todos.get(id)!, body);
      todos.set(id, next);
      return { ok: true, status: 200, json: async () => next };
    })
  );
  return { todos, requests };
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("detailsPatch", () => {
  it.each<[string, Todo, UpdateDetailsArgs["op"], DetailsPatch | null]>([
    ["sets notes", todo(), { type: "notes", notes: "Gate 4" }, { notes: "Gate 4" }],
    ["clears notes with a blank", todo({ notes: "x" }), { type: "notes", notes: "  " }, { notes: "  " }],
    ["skips notes as they are", todo({ notes: "x" }), { type: "notes", notes: "x" }, null],
    ["skips clearing absent notes", todo(), { type: "notes", notes: "  " }, null],
    ["skips overlong notes", todo(), { type: "notes", notes: "x".repeat(5001) }, null],
    ["adds to no checklist", todo(), { type: "add", itemId: "i1", text: " Tea " }, { checklist: [{ id: "i1", text: "Tea", done: false }] }],
    ["toggles", todo({ checklist: [item("1")] }), { type: "toggle", itemId: "1", done: true }, { checklist: [item("1", true)] }],
    ["skips a toggle to the same state", todo({ checklist: [item("1", true)] }), { type: "toggle", itemId: "1", done: true }, null],
    ["skips an edit to a missing subtask", todo({ checklist: [item("1")] }), { type: "remove", itemId: "2" }, null],
    ["renames", todo({ checklist: [item("1")] }), { type: "rename", itemId: "1", text: "Tea" }, { checklist: [{ id: "1", text: "Tea", done: false }] }],
    ["removes the last, emptying it", todo({ checklist: [item("1")] }), { type: "remove", itemId: "1" }, { checklist: [] }],
    ["moves", todo({ checklist: [item("1"), item("2")] }), { type: "move", itemId: "2", toIndex: 0 }, { checklist: [item("2"), item("1")] }],
  ])("%s", (_name, before, op, expected) => {
    expect(detailsPatch(before, op)).toEqual(expected);
  });
});

describe("useUpdateDetails", () => {
  it("sends only the field it touches, and shows the edit before the server answers", async () => {
    const stored = todo({ notes: "Gate 4", checklist: [item("1")] });
    seed(stored);
    const { requests } = server(stored);

    const done = hook().mutateAsync({ source: SOURCE, op: { type: "toggle", itemId: "1", done: true } });
    await flush();

    expect(cached().checklist).toEqual([item("1", true)]);
    expect(cached().notes).toBe("Gate 4");
    expect(fetch).toHaveBeenCalledWith("/api/todos/a", expect.objectContaining({ method: "PATCH" }));
    expect(requests.map((r) => r.body)).toEqual([{ checklist: [item("1", true)] }]);

    requests[0].answer();
    await done;
    expect(cached().checklist).toEqual([item("1", true)]);
  });

  it("drops notes and an emptied checklist from the row rather than leaving blanks", async () => {
    const stored = todo({ notes: "x", checklist: [item("1")] });
    seed(stored);
    const { requests } = server(stored);

    const mutation = hook();
    void mutation.mutateAsync({ source: SOURCE, op: { type: "notes", notes: "" } });
    void mutation.mutateAsync({ source: SOURCE, op: { type: "remove", itemId: "1" } });
    await flush();

    expect(cached()).not.toHaveProperty("notes");
    expect(cached()).not.toHaveProperty("checklist");
    expect(requests[0].body).toEqual({ notes: "" });
  });

  it("shows the edit wherever the todo is cached", async () => {
    const stored = todo({ checklist: [item("1")] });
    seed(stored);
    queryClient.setQueryData(["rollover", "2026-12-04"], { todos: [{ ...stored, fromSource: SOURCE }] });
    const other = { date: "2026-12-05", todos: [todo({ id: "b" })] };
    queryClient.setQueryData(["dayTodos", "2026-12-05"], other);
    server(stored);
    const touched: unknown[] = [];
    queryClient.getQueryCache().subscribe(({ type, query }) => {
      if (type === "updated") touched.push(query.queryKey);
    });

    void hook().mutateAsync({ source: SOURCE, op: { type: "toggle", itemId: "1", done: true } });
    await flush();

    expect(touched).not.toContainEqual(["dayTodos", "2026-12-05"]);
    const rollover = queryClient.getQueryData<{ todos: Todo[] }>(["rollover", "2026-12-04"])!;
    expect(rollover.todos[0].checklist).toEqual([item("1", true)]);
    expect(queryClient.getQueryData(["dayTodos", "2026-12-05"])).toBe(other);
  });

  it.each([
    ["a todo still holding its temp id", "temp-123"],
    ["a todo that isn't cached", "zzz"],
  ])("ignores an edit to %s, with no request", async (_name, id) => {
    seed(todo({ id: "temp-123" }));
    const before = queryClient.getQueryData(DAY);
    server();

    await hook(id).mutateAsync({ source: SOURCE, op: { type: "notes", notes: "x" } });

    expect(fetch).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(DAY)).toBe(before);
    expect(stale()).toBe(false);
  });

  it("never sends an ignored edit, even once a later one finds the todo", async () => {
    const stored = todo();
    seed(stored);
    const { requests } = server(stored);
    const mutation = hook();

    void mutation.mutateAsync({ source: "day:2026-12-09", op: { type: "notes", notes: "lost" } });
    void mutation.mutateAsync({ source: SOURCE, op: { type: "notes", notes: "kept" } });
    await flush();

    expect(requests.map((r) => r.body)).toEqual([{ notes: "kept" }]);
  });

  it.each<[string, Partial<Todo>, UpdateDetailsArgs["op"]]>([
    ["notes blurred unedited", { notes: "x" }, { type: "notes", notes: "x" }],
    ["blank notes on a todo without any", {}, { type: "notes", notes: " " }],
    ["an edit to a missing subtask", { checklist: [item("1")] }, { type: "remove", itemId: "missing" }],
  ])("leaves the day alone for %s: no request, no cancelled refetch, no refresh", async (_name, fields, op) => {
    const stored = todo(fields);
    seed(stored);
    server();
    const before = queryClient.getQueryData(DAY);
    let land!: () => void;
    const refetch = queryClient.fetchQuery({
      queryKey: DAY,
      queryFn: () =>
        new Promise<DayTodosResponse>((resolve) => {
          land = () => resolve({ date: TODAY, todos: [{ ...stored, text: "Pack bags" }] });
        }),
    });

    await hook().mutateAsync({ source: SOURCE, op });
    expect(queryClient.getQueryData(DAY)).toBe(before);
    land();
    await refetch;

    expect(fetch).not.toHaveBeenCalled();
    expect(cached().text).toBe("Pack bags");
    expect(stale()).toBe(false);
  });

  it("still queues an edit that changes nothing behind one saving, refreshing once both settle", async () => {
    const stored = todo({ notes: "x" });
    seed(stored);
    const { requests } = server(stored);
    const mutation = hook();

    const first = mutation.mutateAsync({ source: SOURCE, op: { type: "notes", notes: "y" } });
    // Back to what the server holds, while "y" is still saving.
    const second = mutation.mutateAsync({ source: SOURCE, op: { type: "notes", notes: "x" } });
    await flush();
    expect(cached().notes).toBe("x");

    requests[0].answer();
    await flush();
    expect(requests[1].body).toEqual({ notes: "x" });
    requests[1].answer();
    await Promise.all([first, second]);

    expect(cached().notes).toBe("x");
    expect(stale()).toBe(true);
  });

  it("rolls back only the details on failure, keeping what changed meanwhile, and says so", async () => {
    const stored = todo({ checklist: [item("1")] });
    seed(stored);
    const { requests } = server(stored);

    const done = hook().mutateAsync({ source: SOURCE, op: { type: "toggle", itemId: "1", done: true } });
    await flush();
    // Checked off elsewhere while the edit was saving.
    seed({ ...cached(), completed: true });
    requests[0].answer(false);
    await expect(done).rejects.toThrow();

    expect(cached()).toEqual({ ...stored, completed: true });
    expect(toast.error).toHaveBeenCalledWith("Failed to update checklist");
    expect(stale()).toBe(true);
  });

  it("names notes in the failure toast", async () => {
    const stored = todo();
    seed(stored);
    const { requests } = server(stored);

    const done = hook().mutateAsync({ source: SOURCE, op: { type: "notes", notes: "x" } });
    await flush();
    requests[0].answer(false);
    await expect(done).rejects.toThrow();

    expect(cached()).toEqual(stored);
    expect(toast.error).toHaveBeenCalledWith("Failed to save notes");
  });

  it.each<[string, UpdateDetailsArgs["op"], DetailsPatch, Partial<Todo>]>([
    [
      "notes keeps a checklist another device changed",
      { type: "notes", notes: "Gate 5" },
      { notes: "Gate 5" },
      { notes: "Gate 5", checklist: [item("1", true), item("2")] },
    ],
    [
      "a subtask keeps notes another device changed",
      { type: "toggle", itemId: "1", done: true },
      { checklist: [item("1", true)] },
      { notes: "Gate 9", checklist: [item("1", true)] },
    ],
  ])("an edit to %s meanwhile", async (_name, op, body, after) => {
    const stored = todo({ notes: "Gate 4", checklist: [item("1")] });
    seed(stored);
    const { requests, todos } = server(stored);

    const done = hook().mutateAsync({ source: SOURCE, op });
    await flush();
    // Another device edits the field this edit leaves alone.
    todos.set("a", { ...stored, ...(op.type === "notes" ? { checklist: [item("1", true), item("2")] } : { notes: "Gate 9" }) });
    requests[0].answer();
    await done;

    expect(requests[0].body).toEqual(body);
    expect(todos.get("a")).toEqual({ ...stored, ...after });
    expect(cached()).toEqual({ ...stored, ...after });
  });

  it("edits a todo in a list, refreshing that list", async () => {
    const LIST = ["listTodos", "home", "errands"];
    const stored = todo({ checklist: [item("1")] });
    queryClient.setQueryData(LIST, { tabId: "home", listId: "errands", todos: [stored] });
    seed(todo({ id: "b" }));
    queryClient.setQueryData(["rollover", "2026-12-04"], { todos: [] });
    const { requests } = server(stored);

    const done = hook().mutateAsync({ source: "list:home:errands", op: { type: "toggle", itemId: "1", done: true } });
    await flush();
    const list = () => queryClient.getQueryData<{ todos: Todo[] }>(LIST)!.todos[0];
    expect(list().checklist).toEqual([item("1", true)]);

    requests[0].answer();
    await done;
    expect(list().checklist).toEqual([item("1", true)]);
    expect(queryClient.getQueryState(LIST)?.isInvalidated).toBe(true);
    expect(stale()).toBe(false);
    expect(queryClient.getQueryState(["rollover", "2026-12-04"])?.isInvalidated).toBe(false);
  });

  it("ignores an edit to a list todo named under a source that doesn't hold it", async () => {
    queryClient.setQueryData(["listTodos", "home", "errands"], { tabId: "home", listId: "errands", todos: [todo()] });
    server();

    await hook().mutateAsync({ source: "list:home:groceries", op: { type: "notes", notes: "x" } });

    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows the server's answer once an edit lands", async () => {
    const stored = todo({ checklist: [item("1")] });
    seed(stored);
    const { requests, todos } = server(stored);

    const done = hook().mutateAsync({ source: SOURCE, op: { type: "add", itemId: "2", text: "Tea" } });
    await flush();
    // Another device added a subtask meanwhile.
    todos.set("a", { ...stored, checklist: [item("1"), item("0")] });
    requests[0].answer();
    await done;

    expect(cached().checklist).toEqual([item("1"), { id: "2", text: "Tea", done: false }]);
  });

  describe("overlapping edits to one todo", () => {
    const stored = todo({ notes: "Gate 4", checklist: [item("1"), item("2")] });
    let requests: Request[];
    let todos: Map<string, Todo>;
    let mutation: ReturnType<typeof useUpdateDetails>;
    let results: Promise<unknown>[];

    beforeEach(() => {
      seed(stored);
      ({ requests, todos } = server(stored));
      mutation = hook();
      results = [];
    });

    function edit(op: UpdateDetailsArgs["op"]) {
      const result = mutation.mutateAsync({ source: SOURCE, op });
      result.catch(() => {});
      results.push(result);
    }

    it("shows every one at once, and sends them one at a time, in order", async () => {
      edit({ type: "toggle", itemId: "1", done: true });
      edit({ type: "toggle", itemId: "2", done: true });
      edit({ type: "notes", notes: "Gate 5" });
      await flush();

      expect(cached().checklist).toEqual([item("1", true), item("2", true)]);
      expect(cached().notes).toBe("Gate 5");
      expect(requests).toHaveLength(1);

      requests[0].answer();
      await flush();
      expect(requests).toHaveLength(2);
      expect(requests[1].body).toEqual({ checklist: [item("1", true), item("2", true)] });

      requests[1].answer();
      await flush();
      expect(requests[2].body).toEqual({ notes: "Gate 5" });
      requests[2].answer();
      await Promise.all(results);

      expect(todos.get("a")).toEqual({ ...stored, notes: "Gate 5", checklist: [item("1", true), item("2", true)] });
    });

    it("rolls back a failed one alone, and the next is sent without it", async () => {
      edit({ type: "toggle", itemId: "1", done: true });
      edit({ type: "toggle", itemId: "2", done: true });
      await flush();

      requests[0].answer(false);
      await flush();
      expect(cached().checklist).toEqual([item("1"), item("2", true)]);
      expect(requests[1].body).toEqual({ checklist: [item("1"), item("2", true)] });

      requests[1].answer();
      await Promise.allSettled(results);
      expect(todos.get("a")!.checklist).toEqual([item("1"), item("2", true)]);
      expect(cached().checklist).toEqual([item("1"), item("2", true)]);
    });

    it("drops an edit to a subtask whose add failed", async () => {
      edit({ type: "add", itemId: "3", text: "Tea" });
      edit({ type: "toggle", itemId: "3", done: true });
      await flush();
      expect(cached().checklist).toEqual([item("1"), item("2"), { id: "3", text: "Tea", done: true }]);

      requests[0].answer(false);
      await Promise.allSettled(results);

      expect(requests).toHaveLength(1);
      expect(cached().checklist).toEqual([item("1"), item("2")]);
      expect(toast.error).toHaveBeenCalledTimes(1);
    });

    it("stays quiet when notes fail while newer notes are still saving, then reports those", async () => {
      edit({ type: "notes", notes: "Gate 5" });
      edit({ type: "notes", notes: "Gate 6" });
      await flush();

      requests[0].answer(false);
      await flush();
      expect(toast.error).not.toHaveBeenCalled();
      expect(cached().notes).toBe("Gate 6");
      expect(requests[1].body).toEqual({ notes: "Gate 6" });

      requests[1].answer(false);
      await Promise.allSettled(results);
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith("Failed to save notes");
      expect(cached().notes).toBe("Gate 4");
    });

    it("still reports notes when the newer notes are too long to save", async () => {
      edit({ type: "notes", notes: "Gate 5" });
      edit({ type: "notes", notes: "x".repeat(5001) });
      await flush();

      requests[0].answer(false);
      await Promise.allSettled(results);

      expect(requests).toHaveLength(1);
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith("Failed to save notes");
      expect(cached().notes).toBe("Gate 4");
    });

    it.each<[string, UpdateDetailsArgs["op"], UpdateDetailsArgs["op"], string]>([
      ["notes behind a subtask edit", { type: "notes", notes: "Gate 5" }, { type: "toggle", itemId: "1", done: true }, "Failed to save notes"],
      ["a subtask edit behind notes", { type: "toggle", itemId: "1", done: true }, { type: "notes", notes: "Gate 5" }, "Failed to update checklist"],
    ])("still reports %s", async (_name, failing, newer, message) => {
      edit(failing);
      edit(newer);
      await flush();

      requests[0].answer(false);
      await flush();

      expect(toast.error).toHaveBeenCalledWith(message);
      requests[1].answer();
      await Promise.allSettled(results);
    });

    it("keeps an edit still saving when a refetch lands without it", async () => {
      edit({ type: "toggle", itemId: "1", done: true });
      edit({ type: "toggle", itemId: "2", done: true });
      await flush();

      requests[0].answer();
      await flush();
      // A refetch brings back the day as stored: the second edit hasn't landed.
      seed(todos.get("a")!);
      expect(cached().checklist).toEqual([item("1", true), item("2")]);

      requests[1].answer();
      await Promise.all(results);
      expect(cached().checklist).toEqual([item("1", true), item("2", true)]);
    });

    it("refreshes the day only once the last one settles", async () => {
      edit({ type: "notes", notes: "Gate 5" });
      edit({ type: "notes", notes: "Gate 6" });
      await flush();

      requests[0].answer();
      await flush();
      expect(stale()).toBe(false);

      requests[1].answer();
      await Promise.all(results);
      expect(stale()).toBe(true);
    });

    it("starts afresh from the refetched day once all have settled", async () => {
      edit({ type: "toggle", itemId: "1", done: true });
      await flush();
      requests[0].answer();
      await Promise.all(results);

      // The refetch brings a subtask another device added.
      const refetched = { ...todos.get("a")!, checklist: [item("1", true), item("2"), item("3")] };
      todos.set("a", refetched);
      seed(refetched);
      edit({ type: "toggle", itemId: "2", done: true });
      await flush();
      expect(requests[1].body).toEqual({ checklist: [item("1", true), item("2", true), item("3")] });
    });
  });

  it("cancels a refetch of the day already in flight, so it can't overwrite the edit", async () => {
    const stored = todo();
    seed(stored);
    server(stored);
    let land!: () => void;
    const refetch = queryClient
      .fetchQuery({
        queryKey: DAY,
        queryFn: () =>
          new Promise<DayTodosResponse>((resolve) => {
            land = () => resolve({ date: TODAY, todos: [stored] });
          }),
      })
      .catch(() => {});

    void hook().mutateAsync({ source: SOURCE, op: { type: "notes", notes: "x" } });
    await flush();
    land();
    await refetch;

    expect(cached().notes).toBe("x");
  });

  it("keeps edits to different todos apart, neither waiting on the other", async () => {
    const a = todo({ notes: "a" });
    const b = todo({ id: "b", notes: "b" });
    seed(a, b);
    const { requests } = server(a, b);

    void hook("a").mutateAsync({ source: SOURCE, op: { type: "notes", notes: "a2" } });
    hook("b").mutateAsync({ source: SOURCE, op: { type: "notes", notes: "b2" } }).catch(() => {});
    await flush();

    expect(requests.map((r) => [r.id, r.body])).toEqual([
      ["a", { notes: "a2" }],
      ["b", { notes: "b2" }],
    ]);
    requests[1].answer(false);
    await flush();
    expect(cached("a").notes).toBe("a2");
    expect(cached("b").notes).toBe("b");
  });
});
