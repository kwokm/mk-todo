import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockRedis } = vi.hoisted(() => ({
  mockRedis: {
    eval: vi.fn(),
    get: vi.fn(),
    mget: vi.fn().mockResolvedValue([null, null]),
    set: vi.fn(),
    del: vi.fn(),
    hgetall: vi.fn(),
    hset: vi.fn(),
    zrange: vi.fn(),
    pipeline: vi.fn(),
  },
}));

vi.mock("@/lib/redis", () => ({ redis: mockRedis }));
vi.mock("@/lib/utils", async () => {
  const actual = await vi.importActual("@/lib/utils");
  return { ...actual, generateId: vi.fn(() => "test-todo-id") };
});

function createPipeline() {
  const pipe = {
    hset: vi.fn(),
    hgetall: vi.fn(),
    zadd: vi.fn(),
    zrem: vi.fn(),
    del: vi.fn(),
    exec: vi.fn().mockResolvedValue([]),
  };
  pipe.hset.mockReturnValue(pipe);
  pipe.hgetall.mockReturnValue(pipe);
  pipe.zadd.mockReturnValue(pipe);
  pipe.zrem.mockReturnValue(pipe);
  pipe.del.mockReturnValue(pipe);
  return pipe;
}

function resetMocks() {
  vi.clearAllMocks();
  mockRedis.zrange.mockResolvedValue([]);
  mockRedis.mget.mockResolvedValue([null, null]);
  mockRedis.pipeline.mockImplementation(() => createPipeline());
}

const jsonReq = (method: string, body: unknown) =>
  new Request("http://localhost", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

import { GET as getDayTodos, POST as postDayTodo } from "@/app/api/todos/day/[date]/route";
import { GET as getListTodos, POST as postListTodo } from "@/app/api/todos/list/[tabId]/[listId]/route";
import { PATCH as patchTodo, DELETE as deleteTodo } from "@/app/api/todos/[id]/route";
import { POST as moveTodo } from "@/app/api/todos/move/route";
import { POST as reorderTodo } from "@/app/api/todos/reorder/route";

describe("todos API", () => {
  beforeEach(() => resetMocks());

  it("reads and validates day and list todos", async () => {
    expect((await getDayTodos(new Request("http://localhost"), { params: Promise.resolve({ date: "bad" }) })).status).toBe(400);
    expect((await getListTodos(new Request("http://localhost"), { params: Promise.resolve({ tabId: "has space", listId: "ok" }) })).status).toBe(400);

    mockRedis.zrange.mockResolvedValue(["a"]);
    mockRedis.pipeline.mockReturnValue({
      ...createPipeline(),
      exec: async () => [{ id: "a", text: 2027, priority: 2 }],
    });
    const res = await getDayTodos(new Request("http://localhost"), { params: Promise.resolve({ date: "2026-12-17" }) });
    expect((await res.json()).todos[0]).toMatchObject({ id: "a", text: "2027", priority: 2 });
  });

  it("exposes global focus, next, and priority order without mutating manual order", async () => {
    mockRedis.zrange.mockResolvedValue(["a", "b", "c"]);
    mockRedis.mget.mockResolvedValue(["c", "a"]);
    mockRedis.pipeline.mockReturnValue({
      ...createPipeline(),
      exec: async () => [{ id: "a", text: "A" }, { id: "b", text: "B", priority: 1 }, { id: "c", text: "C" }],
    });
    const ctx = { params: Promise.resolve({ date: "2026-12-17" }) };
    const { todos } = await (await getDayTodos(new Request("http://localhost"), ctx)).json();
    expect(todos).toMatchObject([{ id: "c", focused: true }, { id: "a", next: true, priority: null }, { id: "b", priority: 1 }]);
    const manual = await (await getDayTodos(new Request("http://localhost?order=manual"), ctx)).json();
    expect(manual.todos.map((t: { id: string }) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("creates day and list todos, parses shortcuts, and routes reminders", async () => {
    const dayRes = await postDayTodo(jsonReq("POST", { text: "Plan @7pm @2026-12-18 !2" }), {
      params: Promise.resolve({ date: "2026-12-17" }),
    });
    expect(dayRes.status).toBe(201);
    expect(await dayRes.json()).toMatchObject({ text: "Plan", time: "19:00", priority: 2, destination: "day:2026-12-18" });

    const listRes = await postListTodo(jsonReq("POST", { text: "Write !2 tests" }), {
      params: Promise.resolve({ tabId: "t", listId: "l" }),
    });
    expect(listRes.status).toBe(201);
    expect(await listRes.json()).toMatchObject({ text: "Write tests", priority: 2, focused: false });
  });

  it("rejects invalid state, scheduling, or empty text without writing", async () => {
    const invalidBodies = [
      { text: "" },
      { text: "Plan", priority: 0 },
      { text: "Plan", priority: 6 },
      { text: "Plan", focused: "yes" },
      { text: "Plan", next: true, completed: true },
      { text: "!1 !now" },
      { text: "# Title", focused: true },
      { text: "Plan", time: "25:00" },
      { text: "Plan", noteDate: "2026-02-30" },
      { text: "Plan", destination: "day:2026-02-31" },
    ];
    for (const body of invalidBodies) {
      const res = await postDayTodo(jsonReq("POST", body), { params: Promise.resolve({ date: "2026-12-17" }) });
      expect(res.status).toBe(400);
    }
    expect(mockRedis.eval).not.toHaveBeenCalled();
    expect(mockRedis.pipeline).not.toHaveBeenCalled();
  });

  it("patches todo fields, returns 404 when missing, and rejects stale rollover checks", async () => {
    mockRedis.eval.mockResolvedValueOnce({ text: "New text" });
    const ok = await patchTodo(jsonReq("PATCH", { text: "New text" }), { params: Promise.resolve({ id: "t1" }) });
    expect((await ok.json()).text).toBe("New text");

    mockRedis.eval.mockResolvedValueOnce(-1);
    expect((await patchTodo(jsonReq("PATCH", { text: "x" }), { params: Promise.resolve({ id: "missing" }) })).status).toBe(404);
    expect((await patchTodo(jsonReq("PATCH", {}), { params: Promise.resolve({ id: "t1" }) })).status).toBe(400);

    mockRedis.eval.mockResolvedValueOnce(0);
    const stale = await patchTodo(jsonReq("PATCH", { completed: true, fromSource: "day:2026-12-16" }), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(stale.status).toBe(409);
  });

  it("deletes a todo with an Undo token and rejects invalid sources", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const res = await deleteTodo(jsonReq("DELETE", { source: "day:2025-01-15" }), { params: Promise.resolve({ id: "t1" }) });
    const data = await res.json();
    expect(data).toMatchObject({ success: true, undo: expect.any(String) });
    expect(mockRedis.eval).toHaveBeenCalledWith(
      expect.any(String),
      ["day:2025-01-15", "todo:t1", `undo:${data.undo}`, "task-focus", "task-next"],
      ["t1", "120", expect.any(String), expect.any(String)]
    );

    expect((await deleteTodo(jsonReq("DELETE", { source: "bad:source" }), { params: Promise.resolve({ id: "t1" }) })).status).toBe(400);
  });

  it("moves todos with destination order, rejects stale moves and invalid payloads", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const res = await moveTodo(
      jsonReq("POST", { todoId: "t1", fromSource: "day:2025-01-15", toSource: "list:tab1:list1", toIds: ["a", "t1", "b"] })
    );
    expect((await res.json()).success).toBe(true);
    expect(mockRedis.eval).toHaveBeenCalledWith(
      expect.any(String),
      ["day:2025-01-15", "list:tab1:list1", "todo:t1"],
      ["t1", expect.any(String), expect.any(String), JSON.stringify(["a", "t1", "b"])]
    );

    mockRedis.eval.mockResolvedValueOnce(0);
    expect((await moveTodo(jsonReq("POST", { todoId: "t1", fromSource: "day:2025-01-15", toSource: "day:2025-01-16" }))).status).toBe(409);
    expect((await moveTodo(jsonReq("POST", { todoId: "t1", fromSource: "day:2025-01-15", toSource: "list:tab1:list1", toIds: ["a", "b"] }))).status).toBe(400);
    expect((await moveTodo(jsonReq("POST", { todoId: "has space", fromSource: "day:2025-01-15", toSource: "list:tab1:list1" }))).status).toBe(400);
  });

  it("reorders todos and validates source and todoIds", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const ok = await reorderTodo(jsonReq("POST", { source: "day:2025-01-15", todoIds: ["t2", "t1"] }));
    expect((await ok.json()).success).toBe(true);
    expect((await reorderTodo(jsonReq("POST", { source: "bad", todoIds: ["t1"] }))).status).toBe(400);
    expect((await reorderTodo(jsonReq("POST", { source: "day:2025-01-15", todoIds: [] }))).status).toBe(400);
  });
});
