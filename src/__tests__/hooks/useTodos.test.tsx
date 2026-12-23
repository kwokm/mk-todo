import type { Todo } from "@/lib/types";
import type { ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useCreateTodo,
  useDeleteTodo,
  useMoveTodo,
  useReorderTodo,
  useUpdateTodo,
} from "@/hooks/useTodos";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const TODAY = "2026-12-03";
const YESTERDAY = "2026-12-02";
const LIST = "list:tab1:list1";

let queryClient: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

const stale = (todayKey: string) =>
  queryClient.getQueryState(["rollover", todayKey])?.isInvalidated;

function hook<T>(useHook: () => T): T {
  return renderHook(useHook, { wrapper }).result.current;
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  queryClient.setQueryData(["rollover", TODAY], { todos: [] });
  queryClient.setQueryData(["rollover", "2026-12-01"], { todos: [] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ id: "x", success: true }) }))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("useUpdateTodo sends only the changed fields", async () => {
  await hook(useUpdateTodo).mutateAsync({ id: "a", source: `day:${TODAY}`, completed: true });
  expect(fetch).toHaveBeenCalledWith("/api/todos/a", expect.objectContaining({ method: "PATCH" }));
  const [, init] = vi.mocked(fetch).mock.calls[0];
  expect(JSON.parse(init!.body as string)).toEqual({ source: `day:${TODAY}`, completed: true });
});

describe("todo mutations refresh the rollover preview", () => {
  it.each([
    ["create", () => hook(useCreateTodo).mutateAsync({ text: "t", source: { type: "day", date: YESTERDAY } })],
    ["update", () => hook(useUpdateTodo).mutateAsync({ id: "a", source: `day:${YESTERDAY}`, completed: true })],
    ["delete", () => hook(useDeleteTodo).mutateAsync({ id: "a", source: `day:${YESTERDAY}` })],
    ["reorder", () => hook(useReorderTodo).mutateAsync({ source: `day:${YESTERDAY}`, todoIds: ["a"] })],
    ["move in", () => hook(useMoveTodo).mutateAsync({ todoId: "a", fromSource: LIST, toSource: `day:${YESTERDAY}` })],
    ["move out", () => hook(useMoveTodo).mutateAsync({ todoId: "a", fromSource: `day:${YESTERDAY}`, toSource: LIST })],
  ])("%s on a past day", async (_name, mutate) => {
    await mutate();
    expect(stale(TODAY)).toBe(true);
  });

  it("only refreshes previews dated after the edited day", async () => {
    await hook(useUpdateTodo).mutateAsync({ id: "a", source: `day:${YESTERDAY}`, completed: true });
    expect(stale(TODAY)).toBe(true);
    expect(stale("2026-12-01")).toBe(false);
  });

  it("skips rollover queries without a date key", async () => {
    queryClient.setQueryData(["rollover"], { todos: [] });
    queryClient.setQueryData(["rollover", 20261203], { todos: [] });
    await hook(useUpdateTodo).mutateAsync({ id: "a", source: `day:${YESTERDAY}`, completed: true });
    expect(queryClient.getQueryState(["rollover"])?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(["rollover", 20261203])?.isInvalidated).toBe(false);
  });

  it("also refreshes after a failed write", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    await expect(
      hook(useDeleteTodo).mutateAsync({ id: "a", source: `day:${YESTERDAY}` })
    ).rejects.toThrow();
    expect(stale(TODAY)).toBe(true);
  });

  it.each([
    ["today", `day:${TODAY}`],
    ["a list", LIST],
  ])("leaves it alone for edits on %s", async (_name, source) => {
    await hook(useUpdateTodo).mutateAsync({ id: "a", source, text: "t" });
    await hook(useMoveTodo).mutateAsync({ todoId: "a", fromSource: source, toSource: LIST });
    expect(stale(TODAY)).toBe(false);
  });
});

it("sends explicit clears and releases previous focus across columns", async () => {
  const old = {id: "b", text:"B", focused:true};
  queryClient.setQueryData(["listTodos","tab1","list1"], {todos:[old]});
  queryClient.setQueryData(["dayTodos",TODAY], {todos:[{id:"a", text:"A",priority:2}]});
  await hook(useUpdateTodo).mutateAsync({id:"a", source:`day:${TODAY}`, priority:null, focused:true});
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]!.body))).toEqual({source:`day:${TODAY}`,priority:null,focused:true});
  expect(queryClient.getQueryData(["listTodos","tab1","list1"])).toEqual({todos:[{...old,focused:false}]});
});

it("restores only the failed deletion alongside newer edits", async () => {
  const key = ["dayTodos", TODAY];
  queryClient.setQueryData(key, { todos: [{id:"a"}, {id:"b"}] });
  vi.stubGlobal("fetch", async () => {
    queryClient.setQueryData(key, { todos: [{id:"b", completed:true}, {id:"c"}] });
    return { ok: false };
  });
  await expect(hook(useDeleteTodo).mutateAsync({id:"a", source:`day:${TODAY}`})).rejects.toThrow();
  expect(queryClient.getQueryData(key)).toEqual({
    todos: [{id:"a"}, {id:"b", completed:true}, {id:"c"}],
  });
});

it("records a check once, clears focus and restores only priority when reopened", async () => {
  const key = ["dayTodos", TODAY];
  const args = { id: "a", source: `day:${TODAY}` };
  queryClient.setQueryData(key, {todos: [{id:"a", text:"Pack", completed:false, focused:true, priority:2}]});
  const update = hook(useUpdateTodo);
  const row = () => queryClient.getQueryData<{todos: Todo[]}>(key)!.todos[0];
  await update.mutateAsync({...args, completed:true});
  expect(row()).toMatchObject({completed:true, focused:false, priority:2, completedAt:expect.any(String)});
  const checked = row().completedAt;
  await update.mutateAsync({...args, text:"Pack bags"});
  expect(row().completedAt).toBe(checked);
  await update.mutateAsync({...args, completed:false});
  expect(row()).toMatchObject({completed:false, focused:false, priority:2});
  expect(row().completedAt).toBeUndefined();
});

it("releases only the old next task across lists, then promotes explicitly", async () => {
  const day = ["dayTodos", TODAY], list = ["listTodos", "tab1", "list1"];
  queryClient.setQueryData(list, {todos:[{id:"a",text:"A",focused:true},{id:"b",text:"B",next:true}]});
  queryClient.setQueryData(day, {todos:[{id:"c",text:"C",priority:"fun"}]});
  const edit = hook(useUpdateTodo);
  await edit.mutateAsync({id:"c", source:"day:"+TODAY, next:true});
  expect(queryClient.getQueryData(list)).toMatchObject({todos:[{focused:true},{next:false}]});
  await edit.mutateAsync({id:"a", source:LIST, completed:true});
  expect(queryClient.getQueryData(day)).toMatchObject({todos:[{next:true,priority:"fun"}]});
  await edit.mutateAsync({id:"c", source:"day:"+TODAY, focused:true});
  expect(queryClient.getQueryData(day)).toMatchObject({todos:[{next:false,focused:true,priority:"fun"}]});
});
