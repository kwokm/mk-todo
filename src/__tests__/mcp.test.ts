// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../mcp/server";
import { redis } from "@/lib/redis";

vi.mock("@/lib/redis", () => ({
  redis: { hget: vi.fn(), hkeys: vi.fn(), hmget: vi.fn(), eval: vi.fn(), get: vi.fn(), pipeline: vi.fn(), zrange: vi.fn(), hgetall: vi.fn(), hset: vi.fn(), keys: vi.fn() },
}));

let client: Client;
const call = (name: string, args: Record<string, unknown> = {}) =>
  client.callTool({ name, arguments: args });
const pipe = {
  hgetall: vi.fn().mockReturnThis(),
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

it("exposes daily notes alongside task and destination tools", async () => {
  expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual([
    "add_task", "append_note", "edit_daily_notes", "edit_task", "get_daily_notes", "list_destinations", "list_tasks", "search_notes", "search_tasks",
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

it("creates and edits details without dropping numeric notes or subtask IDs", async () => {
  const added = await call("add_task", {text:"Pack", notes:"42", checklist:[{text:"Hat"}]});
  expect(added.isError).toBeFalsy();
  const task = JSON.parse((added.content as {text:string}[])[0].text);
  expect(task).toMatchObject({notes:"42", checklist:[{id:expect.any(String),text:"Hat",done:false}]});
  const checklist = [{...task.checklist[0], done:true}];
  vi.mocked(redis.eval).mockResolvedValueOnce({...task, notes:{v:"42"}, checklist:JSON.stringify(checklist)});
  const edited = await call("edit_task", {id:task.id, checklist});
  expect(JSON.parse((edited.content as {text:string}[])[0].text)).toMatchObject({notes:"42", checklist});
  expect(JSON.parse(String(vi.mocked(redis.eval).mock.calls[0][2]?.[1]))).toEqual({checklist:JSON.stringify(checklist)});
});

it("rejects malformed details before writing, even alongside a valid title", async () => {
  const item = {id:"a", text:"Hat", done:false};
  for (const bad of [{notes:"x".repeat(5001)}, {checklist:[item,item]}, {checklist:[{text:" "}]}]) {
    expect((await call("add_task", {text:"Pack", ...bad})).isError).toBe(true);
  }
  expect(pipe.hset).not.toHaveBeenCalled();
});

it("reads and appends one day without touching tasks",async()=>{
 vi.mocked(redis.hget).mockResolvedValue(null);
 vi.mocked(redis.eval).mockResolvedValue(1);
 const date="2028-02-29";
 expect(JSON.stringify(await call("get_daily_notes",{date}))).toContain(date);
 const result=await call("append_note",{date,markdown:"A thought",heading:"Design"});
 expect(result.isError).toBeFalsy();
 expect(JSON.stringify(result)).toContain("## Design");
 expect(redis.hset).not.toHaveBeenCalled();
 expect((await call("edit_daily_notes",{date,markdown:"overwrite"})).isError).toBe(true);
 expect((await call("edit_daily_notes",{date,markdown:"overwrite",version:"stale"})).isError).toBe(true);
 expect((await call("append_note",{date,markdown:"  "})).isError).toBe(true);
});
it("searches only matching passages, with dates",async()=>{
 const date="2028-02-29";
 vi.mocked(redis.hkeys).mockResolvedValue([date]);
 vi.mocked(redis.hmget).mockResolvedValue({[date]:{date,markdown:"One thought",bookmarked:false,version:"v"}});
 const result=await call("search_notes",{query:"THOUGHT"});
 expect(JSON.stringify(result)).toContain("One thought");
 expect(JSON.stringify(result)).toContain(date);
});

it("can bookmark a day using the version without replacing the Markdown",async()=>{
 const date="2028-02-29";
 vi.mocked(redis.hget).mockResolvedValue({date,markdown:"Keep this",bookmarked:false,version:"v"});
 vi.mocked(redis.eval).mockResolvedValue(1);
 const result=await call("edit_daily_notes",{date,version:"v",bookmarked:true});
 expect(result.isError).toBeFalsy();
 expect(JSON.parse((result.content as {text:string}[])[0].text)).toMatchObject({markdown:"Keep this",bookmarked:true});
 expect((await call("edit_daily_notes",{date,version:"v"})).isError).toBe(true);
});

it.each(["2026-12-17", "list:home:chores"])("lists completed tasks last in %s, retaining priority without focus", async destination => {
  if (destination.startsWith("list:")) {
    vi.mocked(redis.get).mockResolvedValueOnce([{id:"home"}]).mockResolvedValueOnce([{id:"chores"}]);
  }
  const done = {id:"a", text:"Done", priority:1, completed:true};
  vi.mocked(redis.zrange).mockResolvedValueOnce(["a","b"]);
  vi.mocked(redis.get).mockResolvedValueOnce("a");
  pipe.exec.mockResolvedValueOnce([done, {id:"b", text:"Open", completed:false}]);
  const result = await call("list_tasks", {destination});
  const {todos} = JSON.parse((result.content as {text:string}[])[0].text);
  expect(todos).toMatchObject([{id:"b"}, {...done, focused:false}]);
});
