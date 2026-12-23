// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../mcp/server";
import { redis } from "@/lib/redis";

vi.mock("@/lib/redis", () => ({
  redis: { mget: vi.fn(), set: vi.fn(), hget: vi.fn(), hkeys: vi.fn(), hmget: vi.fn(), eval: vi.fn(), get: vi.fn(), pipeline: vi.fn(), zrange: vi.fn(), hgetall: vi.fn(), hset: vi.fn(), keys: vi.fn() },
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
  vi.mocked(redis.mget).mockResolvedValue([null, null]);
  vi.mocked(redis.pipeline).mockReturnValue(pipe as never);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1" });
  await createServer().connect(a);
  await client.connect(b);
});
afterEach(async () => { await client.close(); });

it("exposes daily notes alongside task and destination tools", async () => {
  expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual([
    "add_task", "add_tasks", "append_note", "edit_daily_notes", "edit_subtask", "edit_task", "get_daily_notes",
    "list_destinations", "list_note_tasks", "list_tasks", "list_unfinished", "move_task", "reorder_tabs", "search_notes", "search_tasks", "task_history",
  ]);
});

it("uses the same day index as the app", async () => {
  const result = await call("add_task", { text: "Water plants", destination: "2028-02-29" });
  expect(result.isError).toBeFalsy();
  expect(redis.set).toHaveBeenCalledWith("agent-revision", expect.any(String));
  expect(JSON.parse(String(vi.mocked(redis.eval).mock.calls[0][2]![0]))[0]).toMatchObject({destination:"day:2028-02-29", row:{text:"Water plants"}});
});

it("discovers and adds to an empty list", async () => {
  const tabs = [{ id: "home", name: "Home" }];
  const lists = [{ id: "food", tabId: "home", name: "Groceries" }];
  vi.mocked(redis.get).mockImplementation(async key => key === "tabs" ? tabs : lists);
  expect(JSON.stringify(await call("list_destinations"))).toContain("list:home:food");
  expect((await call("add_task", { text: "Tea", destination: "list:home:food" })).isError).toBeFalsy();
  expect(JSON.parse(String(vi.mocked(redis.eval).mock.calls[0][2]![0]))[0]).toMatchObject({destination:"list:home:food"});
});

it.each(["2026-02-30", "list:home:missing", "not a day", ""])("refuses %s without creating a task", async destination => {
  vi.mocked(redis.get).mockResolvedValue([]);
  expect((await call("add_task", { text: "Tea", destination })).isError).toBe(true);
  expect(redis.eval).not.toHaveBeenCalled();
});

it("edits only supplied fields, including reopening", async () => {
  vi.mocked(redis.eval).mockResolvedValue({ id: "t", text: "Tea", completed: false });
  expect((await call("edit_task", { id: "t", completed: false })).isError).toBeFalsy();
  expect(redis.eval).toHaveBeenCalledWith(expect.any(String), ["todo:t", "task-focus", "task-next"], ["t", JSON.stringify({ completed: false }), expect.any(String), expect.any(String)]);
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

it("advertises priority and both global pins on task writes", async () => {
  const { tools } = await client.listTools();
  for (const name of ["add_task", "edit_task"]) {
    const fields = tools.find(t => t.name === name)!.inputSchema.properties;
    expect(fields).toHaveProperty("priority");
    expect(fields).toHaveProperty("focused");
    expect(fields).toHaveProperty("next");
    for (const bad of [{priority: 6}, {priority: "1"}, {focused: 1}]) {
      expect((await call(name, {...(name === "edit_task" ? {id: "a"} : {text:"Task"}), ...bad})).isError).toBe(true);
    }
  }
  const added = await call("add_task", {text: "Test focus", priority: 5, focused: true});
  expect(added.isError).toBeFalsy();
  expect(JSON.parse((added.content as {text:string}[])[0].text)).toMatchObject({ priority: 5, focused: true });
  vi.mocked(redis.eval).mockResolvedValueOnce({id:"a", priority:null, focused:false});
  expect((await call("edit_task", {id:"a", priority:null, focused:false})).isError).toBeFalsy();
  expect(redis.eval).toHaveBeenLastCalledWith(expect.any(String), ["todo:a","task-focus", "task-next"],
    ["a", JSON.stringify({priority:0,focused:false}), expect.any(String), expect.any(String)]);
});

it("discovers the active task and available options without a destination", async () => {
  vi.mocked(redis.get).mockResolvedValue([]);
  vi.mocked(redis.mget).mockResolvedValue(["active","later"]);
  vi.mocked(redis.hgetall).mockResolvedValueOnce({id:"active", text:"Focus", priority:3, completed:false})
    .mockResolvedValueOnce({id:"later", text:"Send proofs", priority:"fun", completed:false});
  const result = await call("list_destinations");
  const data = JSON.parse((result.content as {text:string}[])[0].text);
  expect(data.currentFocus).toMatchObject({id:"active", focused:true, priority:3});
  expect(data.currentNext).toMatchObject({id:"later", next:true, focused:false, priority:"fun"});
  expect(data.taskOptions.next).toContain("!next");
  expect(data.taskOptions).not.toHaveProperty("repeat");
  expect(data.taskOptions.priorities.map((p: {level:number | string}) => p.level)).toEqual([1,2,"fun",3,4,5]);
  expect(data.taskOptions.priorities[2]).toMatchObject({label:"Personal enrichment",shortcut:"!fun"});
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
  expect(JSON.parse(String(vi.mocked(redis.eval).mock.calls.at(-1)![2]?.[1]))).toEqual({checklist:JSON.stringify(checklist)});
});

it("rejects malformed details before writing, even alongside a valid title", async () => {
  const item = {id:"a", text:"Hat", done:false};
  for (const bad of [{notes:"x".repeat(5001)}, {checklist:[item,item]}, {checklist:[{text:" "}]}]) {
    expect((await call("add_task", {text:"Pack", ...bad})).isError).toBe(true);
  }
  expect(redis.eval).not.toHaveBeenCalled();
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
  vi.mocked(redis.mget).mockResolvedValueOnce(["a",null]);
  pipe.exec.mockResolvedValueOnce([done, {id:"b", text:"Open", completed:false}]);
  const result = await call("list_tasks", {destination});
  const {todos} = JSON.parse((result.content as {text:string}[])[0].text);
  expect(todos).toMatchObject([{id:"b"}, {...done, focused:false}]);
});

it("rejects retired scheduling fields before writing tasks", async () => {
  const retired = { text: "Trip", repeat: "weekly" };
  expect((await call("add_task", retired)).isError).toBe(true);
  expect((await call("add_tasks", { tasks: [retired] })).isError).toBe(true);
  expect((await call("edit_task", { id: "a", ...retired })).isError).toBe(true);
  expect(redis.eval).not.toHaveBeenCalled();
});

it("validates the entire batch before writing and resolves separate destinations", async () => {
  const tasks = [{text:"Try",destination:"2098-01-01",time:"17:00",noteDate:"2097-12-21"}, {text:"Again",destination:"2098-01-02"}];
  const invalid = await call("add_tasks", {tasks:[...tasks,{text:"Bad",destination:"2026-02-30"}]});
  expect(invalid.isError).toBe(true);
  expect(redis.eval).not.toHaveBeenCalled();
  const result = await call("add_tasks",{tasks});
  expect(result.isError).toBeFalsy();
  expect(redis.eval).toHaveBeenCalledTimes(1);
  expect(JSON.parse((result.content as {text:string}[])[0].text).tasks).toMatchObject([
    {...tasks[0], destination:"day:2098-01-01"}, {...tasks[1], destination:"day:2098-01-02"},
  ]);
});

it("verifies the source on move and patches one subtask by ID", async () => {
  vi.mocked(redis.eval).mockResolvedValueOnce(0);
  expect((await call("move_task", {id:"a",from:"2097-03-10",destination:"2097-03-11"})).isError).toBe(true);
  expect(vi.mocked(redis.eval).mock.calls[0][1]).toContain("day:2097-03-10");
  vi.mocked(redis.eval).mockResolvedValueOnce({id:"a",text:"Trip"});
  expect((await call("edit_subtask", {id:"a",subtaskId:"b",done:false})).isError).toBeFalsy();
  expect(JSON.parse(String(vi.mocked(redis.eval).mock.calls.at(-1)![2]![1]))).toEqual({subtask:{id:"b",done:false}});
});

it("rejects reversed and overlong unfinished ranges", async () => {
  for (const to of ["2025-01-01","2027-01-01"]) {
    expect((await call("list_unfinished",{from:"2026-01-01",to})).isError).toBe(true);
  }
});

it("uses the same tomorrow and compact date shortcuts in MCP fields and titles", async () => {
  vi.setSystemTime(new Date(2026, 11, 20, 12));
  try {
    const result = await call("add_tasks", {tasks: [
      {text:"Call @tom"}, {text:"Read", destination:"@TOMO"},
      {text:"Pack", destination:"tom"}, {text:"Book", destination:"@dec19"},
      {text:"Send @tomo", destination:"Jan05"}, {text:"Log", destination:"@yday"},
    ]});
    expect(result.isError).toBeFalsy();
    expect(JSON.parse((result.content as {text:string}[])[0].text).tasks).toMatchObject([
      {text:"Call", destination:"day:2026-12-21"}, {text:"Read", destination:"day:2026-12-21"},
      {text:"Pack", destination:"day:2026-12-21"}, {text:"Book", destination:"day:2027-12-19"},
      {text:"Send", destination:"day:2027-01-05"}, {text:"Log", destination:"day:2026-12-19"},
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it("accepts fun as a structured priority on MCP creates, batches and edits", async () => {
  const added = await call("add_task", {text:"Cook !2", priority:"fun", focused:true});
  expect(added.isError).toBeFalsy();
  expect(JSON.parse((added.content as {text:string}[])[0].text)).toMatchObject({text:"Cook", priority:"fun", focused:true});
  const batch = await call("add_tasks", {tasks:[{text:"Paint !fun"},{text:"Read",priority:"fun"}]});
  expect(JSON.parse((batch.content as {text:string}[])[0].text).tasks).toMatchObject([
    {text:"Paint",priority:"fun"}, {text:"Read",priority:"fun"},
  ]);
  vi.mocked(redis.eval).mockResolvedValueOnce({id:"a", text:"Cook", priority:"fun"});
  expect((await call("edit_task", {id:"a", priority:"fun"})).isError).toBeFalsy();
  expect(JSON.parse(String(vi.mocked(redis.eval).mock.calls.at(-1)![2]![1]))).toEqual({priority:"fun"});
  expect((await call("edit_task", {id:"a", priority:2.5})).isError).toBe(true);
});

it("supports next in structured writes, validates both pins, and preserves priority", async () => {
  for (const request of [{text:"A", next:"yes"}, {text:"A", next:true, focused:true}, {text:"# A",next:true}]) {
    expect((await call("add_task",request)).isError).toBe(true);
  }
  expect((await call("add_tasks", {tasks:[{text:"A !next"},{text:"B",next:true}]})).isError).toBe(true);
  expect(redis.eval).not.toHaveBeenCalled();
  const added = await call("add_tasks", {tasks:[{text:"A !now"},{text:"B !now",next:true,priority:2}]});
  expect(JSON.parse((added.content as {text:string}[])[0].text).tasks).toMatchObject([
    {text:"A",focused:true,next:false}, {text:"B",next:true,focused:false,priority:2}
  ]);
  vi.mocked(redis.eval).mockResolvedValueOnce({id:"a", next:false});
  expect((await call("edit_task",{id:"a",next:false})).isError).toBe(false);
  expect(JSON.parse(String(vi.mocked(redis.eval).mock.calls.at(-1)![2]![1]))).toEqual({next:false});
});

it("exposes category IDs, including empty tabs, and reorders them without editing lists", async () => {
  const tabs = [{id:"a",name:"Ideas"}, {id:"b",name:"Plans"}];
  vi.mocked(redis.get).mockImplementation(async key => key === "tabs" ? tabs : []);
  const result = await call("list_destinations");
  expect(JSON.parse((result.content as { text: string }[])[0].text).tabs).toEqual(tabs.map(tab => ({ ...tab, lists: [] })));
  vi.mocked(redis.eval).mockResolvedValueOnce(1);
  expect((await call("reorder_tabs", {tabIds:["b","a"]})).isError).toBeFalsy();
  expect(redis.eval).toHaveBeenCalledWith(expect.any(String), ["tabs"], ["b","a"]);
  expect(redis.set).toHaveBeenCalledWith("agent-revision", expect.any(String));
  vi.mocked(redis.eval).mockResolvedValueOnce(0);
  expect((await call("reorder_tabs", {tabIds:["a"]})).isError).toBe(true);
  expect(redis.set).toHaveBeenCalledTimes(1);
});
