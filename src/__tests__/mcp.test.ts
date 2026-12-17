// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../mcp/server";
import { redis } from "@/lib/redis";

vi.mock("@/lib/redis", () => ({
  redis: { eval: vi.fn(), get: vi.fn(), pipeline: vi.fn(), zrange: vi.fn(), hgetall: vi.fn(), hset: vi.fn(), keys: vi.fn() },
}));

let client: Client;
const call = (name: string, args: Record<string, unknown> = {}) =>
  client.callTool({ name, arguments: args });
const pipe = {
  hset: vi.fn().mockReturnThis(), zadd: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue([]),
};

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(redis.pipeline).mockReturnValue(pipe as never);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1" });
  await createServer().connect(a);
  await client.connect(b);
});
afterEach(async () => { await client.close(); });

it("exposes only task and destination tools", async () => {
  expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual([
    "add_task", "edit_task", "list_destinations", "list_tasks", "search_tasks",
  ]);
});

it("uses the same day index as the app", async () => {
  const result = await call("add_task", { text: "Water plants", destination: "2028-02-29" });
  expect(result.isError).toBeFalsy();
  expect(pipe.zadd).toHaveBeenCalledWith("day:2028-02-29", expect.objectContaining({ member: expect.any(String) }));
});

it("discovers and adds to an empty list", async () => {
  const tabs = [{ id: "home", name: "Home" }];
  const lists = [{ id: "food", tabId: "home", name: "Groceries" }];
  vi.mocked(redis.get).mockImplementation(async key => key === "tabs" ? tabs : lists);
  expect(JSON.stringify(await call("list_destinations"))).toContain("list:home:food");
  expect((await call("add_task", { text: "Tea", destination: "list:home:food" })).isError).toBeFalsy();
  expect(pipe.zadd).toHaveBeenCalledWith("list:home:food", expect.anything());
});

it.each(["2026-02-30", "list:home:missing", "not a day", ""])("refuses %s without creating a task", async destination => {
  vi.mocked(redis.get).mockResolvedValue([]);
  expect((await call("add_task", { text: "Tea", destination })).isError).toBe(true);
  expect(pipe.hset).not.toHaveBeenCalled();
});

it("edits only supplied fields, including reopening", async () => {
  vi.mocked(redis.eval).mockResolvedValue({ id: "t", text: "Tea", completed: false });
  expect((await call("edit_task", { id: "t", completed: false })).isError).toBeFalsy();
  expect(redis.eval).toHaveBeenCalledWith(expect.any(String), ["todo:t", "task-focus"], ["t", JSON.stringify({ completed: false }), expect.any(String)]);
});

it("does not write on invalid input or recreate a deleted task", async () => {
  vi.mocked(redis.eval).mockResolvedValue(-1);
  for (const args of [{ id: "t" }, { id: "x:y", text: "X" }, { id: "t", text: " " }, { id: "gone", text: "X" }]) {
    expect((await call("edit_task", args)).isError).toBe(true);
  }
  expect(redis.eval).toHaveBeenCalledTimes(1);
});

it("keeps backend errors out of tool results", async () => {
  vi.mocked(redis.zrange).mockRejectedValueOnce(new Error("private connection string"));
  const result = await call("list_tasks");
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result)).not.toContain("private connection");
});

it("advertises and accepts priority and global focus on both writes", async () => {
  const { tools } = await client.listTools();
  for (const name of ["add_task", "edit_task"]) {
    const fields = tools.find(t => t.name === name)!.inputSchema.properties;
    expect(fields).toHaveProperty("priority");
    expect(fields).toHaveProperty("focused");
    for (const bad of [{priority: 6}, {priority: "1"}, {focused: 1}]) {
      expect((await call(name, {...(name === "edit_task" ? {id: "a"} : {text:"Task"}), ...bad})).isError).toBe(true);
    }
  }
  const added = await call("add_task", {text: "Test focus", priority: 5, focused: true});
  expect(added.isError).toBeFalsy();
  expect(JSON.parse((added.content as {text:string}[])[0].text)).toMatchObject({ priority: 5, focused: true });
  vi.mocked(redis.eval).mockResolvedValueOnce({id:"a", priority:null, focused:false});
  expect((await call("edit_task", {id:"a", priority:null, focused:false})).isError).toBeFalsy();
  expect(redis.eval).toHaveBeenLastCalledWith(expect.any(String), ["todo:a","task-focus"],
    ["a", JSON.stringify({priority:0,focused:false}), expect.any(String)]);
});

it("discovers the active task and available options without a destination", async () => {
  vi.mocked(redis.get).mockImplementation(async key => key === "tabs" ? [] : "active");
  vi.mocked(redis.hgetall).mockResolvedValue({id:"active", text:"Focus", priority:3, completed:false});
  const result = await call("list_destinations");
  const data = JSON.parse((result.content as {text:string}[])[0].text);
  expect(data.currentFocus).toMatchObject({id:"active", focused:true, priority:3});
  expect(data.taskOptions.priorities.map((p: {level:number}) => p.level)).toEqual([1,2,3,4,5]);
});
