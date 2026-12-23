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
const seed = (...todos: Todo[]) => queryClient.setQueryData<DayTodosResponse>(DAY, { date: TODAY, todos });
const cached = (id = "a") => queryClient.getQueryData<DayTodosResponse>(DAY)!.todos.find((t) => t.id === id)!;
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

type Request = { id: string; body: DetailsPatch; answer: (ok?: boolean) => void };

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

describe("useUpdateDetails", () => {
  it("builds minimal patches, ignores no-ops/temp IDs, and sends only the touched field", async () => {
    expect(detailsPatch(todo({ notes: "x" }), { type: "notes", notes: "x" })).toBeNull();
    expect(detailsPatch(todo(), { type: "notes", notes: "x".repeat(5001) })).toBeNull();

    const stored = todo({ notes: "Gate 4", checklist: [item("1")] });
    seed(stored, todo({ id: "temp-1" }));
    const { requests } = server(stored);

    await hook("temp-1").mutateAsync({ source: SOURCE, op: { type: "notes", notes: "y" } });
    expect(fetch).not.toHaveBeenCalled();

    const done = hook().mutateAsync({ source: SOURCE, op: { type: "toggle", itemId: "1", done: true } });
    await flush();
    expect(cached().checklist).toEqual([item("1", true)]);
    expect(requests[0].body).toEqual({ checklist: [item("1", true)] });
    requests[0].answer();
    await done;
  });

  it("rolls back only the failed details field while keeping concurrent task changes", async () => {
    const stored = todo({ checklist: [item("1")] });
    seed(stored);
    const { requests } = server(stored);

    const done = hook().mutateAsync({ source: SOURCE, op: { type: "toggle", itemId: "1", done: true } });
    await flush();
    seed({ ...cached(), completed: true });
    requests[0].answer(false);
    await expect(done).rejects.toThrow();

    expect(cached()).toEqual({ ...stored, completed: true });
    expect(toast.error).toHaveBeenCalledWith("Failed to update checklist");
  });

  it("serializes overlapping edits, rolls back a single failed step, and drops edits to a failed add", async () => {
    const stored = todo({ checklist: [item("1"), item("2")] });
    seed(stored);
    const { requests, todos } = server(stored);
    const mutation = hook();
    const edit = (op: UpdateDetailsArgs["op"]) => mutation.mutateAsync({ source: SOURCE, op }).catch(() => {});

    const p1 = edit({ type: "toggle", itemId: "1", done: true });
    const p2 = edit({ type: "toggle", itemId: "2", done: true });
    await flush();
    expect(requests).toHaveLength(1);

    requests[0].answer(false);
    await flush();
    expect(cached().checklist).toEqual([item("1"), item("2", true)]);
    expect(requests[1].body).toEqual({ checklist: [item("1"), item("2", true)] });
    requests[1].answer();
    await Promise.all([p1, p2]);
    expect(todos.get("a")!.checklist).toEqual([item("1"), item("2", true)]);

    const p3 = edit({ type: "add", itemId: "3", text: "Tea" });
    const p4 = edit({ type: "toggle", itemId: "3", done: true });
    await flush();
    requests[2].answer(false);
    await Promise.all([p3, p4]);
    expect(requests).toHaveLength(3);
    expect(cached().checklist).toEqual([item("1"), item("2", true)]);
  });
});
