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

import {
  GET as getDayTodos,
  POST as postDayTodo,
} from "@/app/api/todos/day/[date]/route";
import {
  GET as getListTodos,
  POST as postListTodo,
} from "@/app/api/todos/list/[tabId]/[listId]/route";
import {
  PATCH as patchTodo,
  DELETE as deleteTodo,
} from "@/app/api/todos/[id]/route";
import { POST as moveTodo } from "@/app/api/todos/move/route";
import { POST as reorderTodo } from "@/app/api/todos/reorder/route";

describe("GET /api/todos/day/:date", () => {
  beforeEach(() => resetMocks());

  it("returns empty todos for a day with none", async () => {
    mockRedis.zrange.mockResolvedValue([]);
    const res = await getDayTodos(new Request("http://localhost"), {
      params: Promise.resolve({ date: "2025-01-15" }),
    });
    const data = await res.json();
    expect(data.date).toBe("2025-01-15");
    expect(data.todos).toEqual([]);
  });

  it("rejects invalid date format", async () => {
    const res = await getDayTodos(new Request("http://localhost"), {
      params: Promise.resolve({ date: "bad-date" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns todos for a day", async () => {
    mockRedis.zrange.mockResolvedValue(["id1"]);
    const mockPipe = {
      hgetall: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        {
          id: "id1",
          text: "Test",
          completed: false,
          createdAt: "2025-01-01",
          updatedAt: "2025-01-01",
        },
      ]),
    };
    mockRedis.pipeline.mockReturnValue(mockPipe);

    const res = await getDayTodos(new Request("http://localhost"), {
      params: Promise.resolve({ date: "2025-01-15" }),
    });
    const data = await res.json();
    expect(data.todos).toHaveLength(1);
    expect(data.todos[0].id).toBe("id1");
  });
});

describe("POST /api/todos/day/:date", () => {
  beforeEach(() => resetMocks());

  it("creates a todo on a valid day", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Buy groceries" }),
    });
    const res = await postDayTodo(req, {
      params: Promise.resolve({ date: "2025-01-15" }),
    });
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.text).toBe("Buy groceries");
    expect(data.completed).toBe(false);
  });

  it("rejects invalid date", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Test" }),
    });
    const res = await postDayTodo(req, {
      params: Promise.resolve({ date: "nope" }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects empty text", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "" }),
    });
    const res = await postDayTodo(req, {
      params: Promise.resolve({ date: "2025-01-15" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/todos/list/:tabId/:listId", () => {
  beforeEach(() => resetMocks());

  it("returns empty todos for a new list", async () => {
    mockRedis.zrange.mockResolvedValue([]);
    const res = await getListTodos(new Request("http://localhost"), {
      params: Promise.resolve({ tabId: "tab1", listId: "list1" }),
    });
    const data = await res.json();
    expect(data.todos).toEqual([]);
  });

  it("rejects invalid IDs", async () => {
    const res = await getListTodos(new Request("http://localhost"), {
      params: Promise.resolve({ tabId: "has space", listId: "ok" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/todos/list/:tabId/:listId", () => {
  beforeEach(() => resetMocks());

  it("creates a todo in a list", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Do laundry" }),
    });
    const res = await postListTodo(req, {
      params: Promise.resolve({ tabId: "tab1", listId: "list1" }),
    });
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.text).toBe("Do laundry");
  });
});

describe("PATCH /api/todos/:id", () => {
  beforeEach(() => resetMocks());

  it("updates todo text", async () => {
    mockRedis.eval.mockResolvedValueOnce({ text: "New text" });
    const req = new Request("http://localhost", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "New text" }),
    });
    const res = await patchTodo(req, {
      params: Promise.resolve({ id: "t1" }),
    });
    const data = await res.json();
    expect(JSON.parse(mockRedis.eval.mock.calls[0][2][1])).toEqual({ text: "New text" });
    expect(data.text).toBe("New text");
  });

  it("toggles completed status", async () => {
    mockRedis.eval.mockResolvedValueOnce({ completed: true });
    const req = new Request("http://localhost", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true }),
    });
    const res = await patchTodo(req, {
      params: Promise.resolve({ id: "t1" }),
    });
    const data = await res.json();
    expect(JSON.parse(mockRedis.eval.mock.calls[0][2][1])).toEqual({ completed: true });
    expect(data.completed).toBe(true);
  });

  it("returns 404 for unknown todo", async () => {
    mockRedis.eval.mockResolvedValueOnce(-1);
    const req = new Request("http://localhost", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "nope" }),
    });
    const res = await patchTodo(req, {
      params: Promise.resolve({ id: "missing" }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects request with no fields", async () => {
    const req = new Request("http://localhost", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const res = await patchTodo(req, {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("DELETE /api/todos/:id", () => {
  beforeEach(() => resetMocks());

  it("offers Undo after deleting a todo with valid source", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const req = new Request("http://localhost", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "day:2025-01-15" }),
    });
    const res = await deleteTodo(req, {
      params: Promise.resolve({ id: "t1" }),
    });
    const data = await res.json();
    expect(data.undo).toEqual(expect.any(String));
    expect(mockRedis.eval).toHaveBeenCalledWith(
      expect.any(String), ["day:2025-01-15", "todo:t1", `undo:${data.undo}`, "task-focus", "task-next"], ["t1", "120", expect.any(String), expect.any(String)]
    );
    expect(data.success).toBe(true);
  });

  it("rejects invalid source", async () => {
    const req = new Request("http://localhost", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "bad:source" }),
    });
    const res = await deleteTodo(req, {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/todos/move", () => {
  beforeEach(() => resetMocks());

  it("moves a todo between sources", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        todoId: "t1",
        fromSource: "day:2025-01-15",
        toSource: "list:tab1:list1",
      }),
    });
    const res = await moveTodo(req);
    const data = await res.json();
    expect(data.success).toBe(true);
  });

  it("rejects invalid todoId", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        todoId: "has space",
        fromSource: "day:2025-01-15",
        toSource: "list:tab1:list1",
      }),
    });
    const res = await moveTodo(req);
    expect(res.status).toBe(400);
  });

  it("rejects invalid fromSource", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        todoId: "t1",
        fromSource: "bad",
        toSource: "list:tab1:list1",
      }),
    });
    const res = await moveTodo(req);
    expect(res.status).toBe(400);
  });

  it("persists destination order when toIds is provided", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        todoId: "t1",
        fromSource: "day:2025-01-15",
        toSource: "list:tab1:list1",
        toIds: ["a", "t1", "b"],
      }),
    });
    const res = await moveTodo(req);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(mockRedis.eval).toHaveBeenCalledWith(expect.any(String),
      ["day:2025-01-15","list:tab1:list1","todo:t1"],
      ["t1",expect.any(String),expect.any(String),JSON.stringify(["a","t1","b"])]);
  });

  it("rejects a stale move", async () => {
    mockRedis.eval.mockResolvedValueOnce(0);
    const req = new Request("http://localhost", {method:"POST", body:JSON.stringify({
      todoId:"t1",fromSource:"day:2025-01-15",toSource:"day:2025-01-16"
    })});
    expect((await moveTodo(req)).status).toBe(409);
  });

  it("rejects toIds that omit the moved todo", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        todoId: "t1",
        fromSource: "day:2025-01-15",
        toSource: "list:tab1:list1",
        toIds: ["a", "b"],
      }),
    });
    const res = await moveTodo(req);
    expect(res.status).toBe(400);
  });

  it("rejects toIds containing invalid ids", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        todoId: "t1",
        fromSource: "day:2025-01-15",
        toSource: "list:tab1:list1",
        toIds: ["t1", "has space"],
      }),
    });
    const res = await moveTodo(req);
    expect(res.status).toBe(400);
  });
});

describe("POST /api/todos/reorder", () => {
  beforeEach(() => resetMocks());

  it("reorders todos in a source", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "day:2025-01-15",
        todoIds: ["t2", "t1", "t3"],
      }),
    });
    const res = await reorderTodo(req);
    const data = await res.json();
    expect(data.success).toBe(true);
  });

  it("rejects invalid source", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "bad", todoIds: ["t1"] }),
    });
    const res = await reorderTodo(req);
    expect(res.status).toBe(400);
  });

  it("rejects empty todoIds", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "day:2025-01-15", todoIds: [] }),
    });
    const res = await reorderTodo(req);
    expect(res.status).toBe(400);
  });
});

it("does not check off a task from a stale rollover preview after it moved", async () => {
  resetMocks();
  mockRedis.hgetall.mockResolvedValue({ id: "t1", completed: false, text: "Test" });
  mockRedis.eval.mockResolvedValueOnce(0);
  const req = new Request("http://localhost", {
    method: "PATCH",
    body: JSON.stringify({ completed: true, fromSource: "day:2026-12-16" }),
  });
  const res = await patchTodo(req, { params: Promise.resolve({ id: "t1" }) });
  expect(res.status).toBe(409);
  expect(mockRedis.hset).not.toHaveBeenCalled();
});

it.each([{priority: 0}, {priority: 6}, {priority: "1"}, {focused: "yes"}, {next: "yes"}, {next:true,completed:true}, {text:"!next"}, {text: "!1 !now"}, {text: "# Title", focused: true}])(
  "rejects invalid state without writing (%o)", async (extra) => {
    resetMocks();
    const res = await postDayTodo(new Request("http://localhost", {
      method: "POST", body: JSON.stringify({text: "Plan", ...extra}),
    }), { params: Promise.resolve({ date: "2026-12-17" }) });
    expect(res.status).toBe(400);
    expect(mockRedis.eval).not.toHaveBeenCalled();
    expect(mockRedis.pipeline).not.toHaveBeenCalled();
  }
);

it("parses priority in named lists and returns normalized state", async () => {
  resetMocks();
  const res = await postListTodo(new Request("http://localhost", {
    method: "POST", body: JSON.stringify({ text: "Write !2 tests" }),
  }), { params: Promise.resolve({ tabId: "t", listId: "l" }) });
  expect(await res.json()).toMatchObject({ text: "Write tests", priority: 2, focused: false });
});

it("exposes global focus, next and priority order without changing the stored order", async () => {
  resetMocks();
  mockRedis.zrange.mockResolvedValue(["a", "b", "c"]);
  mockRedis.mget.mockResolvedValue(["c", "a"]);
  mockRedis.pipeline.mockReturnValue({...createPipeline(), exec: async () => [
    {id: "a", text: "A"}, {id: "b", text: "B", priority: 1}, {id: "c", text: "C"},
  ]});
  const ctx = {params: Promise.resolve({date:"2026-12-17"})};
  const { todos } = await (await getDayTodos(new Request("http://localhost"), ctx)).json();
  expect(todos).toMatchObject([{id:"c", focused:true}, {id:"a", next:true, priority:null}, {id:"b", priority:1}]);
  const manual = await (await getDayTodos(new Request("http://localhost?order=manual"), ctx)).json();
  expect(manual.todos.map((t: {id:string}) => t.id)).toEqual(["a","b","c"]);
});

it("keeps a numeric title usable after extracting its priority", async () => {
  resetMocks();
  mockRedis.zrange.mockResolvedValue(["a"]);
  mockRedis.pipeline.mockReturnValue({...createPipeline(), exec: async () => [
    {id: "a", text: 2027, priority: 2},
  ]});
  const res = await getDayTodos(new Request("http://localhost"), {
    params: Promise.resolve({date:"2026-12-17"}),
  });
  expect((await res.json()).todos[0]).toMatchObject({text:"2027", priority:2});
});

it.each([{time:"25:00"}, {noteDate:"2026-02-30"}, {destination:"day:2026-02-31"}])(
  "rejects invalid scheduling fields %o", async extra => {
    resetMocks();
    const res = await postDayTodo(new Request("http://localhost", {
      method:"POST", body:JSON.stringify({text:"Plan", ...extra})
    }), {params:Promise.resolve({date:"2026-12-17"})});
    expect(res.status).toBe(400);
    expect(mockRedis.eval).not.toHaveBeenCalled();
  }
);
it("routes a reminder to the specified day", async () => {
  resetMocks();
  const res = await postDayTodo(new Request("http://localhost", {
    method:"POST", body:JSON.stringify({text:"Plan @7pm @2026-12-18 !2"})
  }), {params:Promise.resolve({date:"2026-12-17"})});
  expect(await res.json()).toMatchObject({text:"Plan", time:"19:00", priority:2, destination:"day:2026-12-18"});
});
