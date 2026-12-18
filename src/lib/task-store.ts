import { detailsWrites, isValidChecklist, isValidNotes, readTodo } from "./details";
import { redis } from "./redis";
import { displayTodos, parseTitle, priorities } from "./task-state";
import type { TaskChanges, Todo } from "./types";
import { generateId } from "./utils";
import { isValidText } from "./validation";

export const FOCUS_KEY = "task-focus";

export function taskChanges(input: TaskChanges): TaskChanges | null {
  if (!input || typeof input !== "object") return null;
  const { text, priority, focused, completed, notes, checklist } = input;
  if (notes !== undefined && !isValidNotes(notes)) return null;
  if (checklist !== undefined && !isValidChecklist(checklist)) return null;
  if (text !== undefined && !isValidText(text)) return null;
  if (priority != null && !priorities.some(p => p.level === priority)) return null;
  if (focused !== undefined && typeof focused !== "boolean") return null;
  if (completed !== undefined && typeof completed !== "boolean") return null;
  const changes: TaskChanges = text === undefined ? {} : parseTitle(text);
  if (text !== undefined && !isValidText(changes.text)) return null;
  if (notes !== undefined) changes.notes = notes;
  if (checklist !== undefined) changes.checklist = checklist;
  if (priority !== undefined) changes.priority = priority;
  if (focused !== undefined) changes.focused = focused;
  if (completed !== undefined) changes.completed = completed;
  if (changes.text?.startsWith("# ") && (changes.priority || changes.focused)) return null;
  if (changes.completed && changes.focused) return null;
  return Object.keys(changes).length ? changes : null;
}

/** Focus lives in one pointer, so switching tasks never needs two hash edits. */
export function withState(raw: object, focus: string | null): Todo {
  const todo = readTodo({ ...raw });
  // The Redis client decodes JSON-looking hash fields, including plain
  // numbers such as the remaining title after "2027 !2" is parsed.
  const text = typeof todo.text === "string" ? todo.text : JSON.stringify(todo.text) ?? "";
  return { ...todo, text, priority: todo.priority ?? null, focused: !todo.completed && focus === todo.id };
}

export async function readTasks(source: string, req: Request) {
  const ids = await redis.zrange<string[]>(source, 0, -1);
  if (!ids.length) return [];
  const pipe = redis.pipeline();
  for (const id of ids) pipe.hgetall(`todo:${id}`);
  const [rows, focus] = await Promise.all([pipe.exec(), redis.get<string>(FOCUS_KEY)]);
  const tasks = (rows as unknown as (Todo | null)[]).flatMap(t => t ? [withState(t, focus)] : []);
  return new URL(req.url).searchParams.get("order") === "manual" ? tasks : displayTodos(tasks, source);
}

export async function createTask(source: string, req: Request) {
  const changes = taskChanges(await req.json().catch(() => null));
  if (!changes?.text || changes.completed !== undefined) {
    return Response.json({ error: "Invalid task fields" }, { status: 400 });
  }
  const id = generateId();
  const now = new Date().toISOString();
  const { text, priority, focused } = changes;
  const { set } = detailsWrites(changes);
  const row = { ...set, id, text, completed: false, createdAt: now, updatedAt: now, ...(priority && { priority }) };
  if (focused) {
    await redis.eval(
      `redis.call("HSET", KEYS[1], "id", ARGV[1], "text", ARGV[2], "completed", "false",
        "createdAt", ARGV[3], "updatedAt", ARGV[3])
      if ARGV[4] ~= "" then redis.call("HSET", KEYS[1], "priority", ARGV[4]) end
      if ARGV[6] ~= "" then redis.call("HSET", KEYS[1], "notes", ARGV[6]) end
      if ARGV[7] ~= "" then redis.call("HSET", KEYS[1], "checklist", ARGV[7]) end
      redis.call("ZADD", KEYS[2], ARGV[5], ARGV[1])
      redis.call("SET", KEYS[3], ARGV[1])
      return 1`,
      [`todo:${id}`, source, FOCUS_KEY],
      [id, text, now, String(priority ?? ""), String(Date.now()), set.notes ?? "", set.checklist ?? ""]
    );
  } else {
    const pipe = redis.pipeline();
    pipe.hset(`todo:${id}`, row);
    pipe.zadd(source, { score: Date.now(), member: id });
    await pipe.exec();
  }
  return Response.json(withState(row, focused ? id : null), { status: 201 });
}

// Check stale previews, completion and focus together. A concurrent edit
// must never resurrect a deleted hash or clear another task's focus.
export async function updateTask(id: string, changes: TaskChanges, fromSource?: string) {
  // Lua may decode JSON null as an absent key. Zero means explicit clear.
  const { set, remove } = detailsWrites(changes);
  const patch = { ...changes, ...set, ...(changes.priority === null && { priority: 0 }) };
  for (const field of remove) patch[field] = "";
  const result = await redis.eval<string[], Todo | number>(
    `
    local key, focus = KEYS[1], KEYS[2]
    local old = redis.call("HGET", key, "text")
    if not old then return -1 end
    if KEYS[3] and (string.sub(old, 1, 2) == "# " or not redis.call("ZSCORE", KEYS[3], ARGV[1])) then
      return 0
    end
    local patch = cjson.decode(ARGV[2])
    local text = patch.text or old
    local heading = string.sub(text, 1, 2) == "# "
    local wasDone = redis.call("HGET", key, "completed") == "true"
    local done = patch.completed
    if done == nil then done = wasDone end
    if (patch.focused and done) or (heading and (patch.focused or (patch.priority and patch.priority ~= 0))) then
      return -2
    end
    local active = redis.call("GET", focus) == ARGV[1]
    if done or heading or patch.focused == false then
      if active then redis.call("DEL", focus) end
      active = false
    elseif patch.focused then
      redis.call("SET", focus, ARGV[1])
      active = true
    end
    if done and not wasDone then
      redis.call("HSET", key, "completedAt", ARGV[3])
    elseif wasDone and not done then
      redis.call("HDEL", key, "completedAt")
    end
    if heading or patch.priority == 0 then
      redis.call("HDEL", key, "priority")
    elseif patch.priority then
      redis.call("HSET", key, "priority", patch.priority)
    end
    for _, field in ipairs({"notes", "checklist"}) do
      if patch[field] == "" then redis.call("HDEL", key, field)
      elseif patch[field] then redis.call("HSET", key, field, patch[field]) end
    end
    redis.call("HSET", key, "text", text, "completed", tostring(done), "updatedAt", ARGV[3])
    local priority = redis.call("HGET", key, "priority")
    return cjson.encode({id = ARGV[1], text = text, completed = done, focused = active,
      completedAt = redis.call("HGET", key, "completedAt") or nil,
      notes = redis.call("HGET", key, "notes") or nil,
      checklist = redis.call("HGET", key, "checklist") or nil,
      priority = priority and tonumber(priority) or nil,
      createdAt = redis.call("HGET", key, "createdAt"), updatedAt = ARGV[3]})
    `,
    [`todo:${id}`, FOCUS_KEY, ...(fromSource ? [fromSource] : [])],
    [id, JSON.stringify(patch), new Date().toISOString()]
  );
  if (result === -1) return Response.json({ error: "Todo not found" }, { status: 404 });
  if (result === 0) return Response.json({ error: "Task changed elsewhere" }, { status: 409 });
  if (result === -2) return Response.json({ error: "Cannot focus completed tasks or rank headings" }, { status: 400 });
  if (typeof result === "number") throw new Error("Unexpected task response");
  return Response.json(readTodo({ ...result, priority: result.priority ?? null }));
}
