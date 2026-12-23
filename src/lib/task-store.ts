import { detailsWrites, isValidChecklist, isValidNotes, readTodo } from "./details";
import { redis } from "./redis";
import { displayTodos, parseTitle, priorities } from "./task-state";
import type { TaskChanges, Todo } from "./types";
import { calendarToday, clockTime } from "./schedule";
import { isValidSourceKey, isValidDateKey, isValidText } from "./validation";
import { searchDate } from "./search-date";
import { activityLua } from "./task-events";
import { generateId } from "./utils";

export const FOCUS_KEY = "task-focus";
export const NEXT_KEY = "task-next";

// Read both global pins together so a promotion never produces a split view.
type Pins = [focused: string | null, next: string | null];
export function readPins() {
  return redis.mget<Pins>(FOCUS_KEY, NEXT_KEY);
}

function validDay(value: string) {
  return typeof value === "string" && isValidDateKey(value) && !!searchDate(value);
}

export function taskChanges(input: TaskChanges, today = calendarToday("America/Los_Angeles")): TaskChanges | null {
  if (!input || typeof input !== "object") return null;
  const { text, priority, focused, next, completed, notes, checklist } = input;
  if (notes !== undefined && !isValidNotes(notes)) return null;
  if (checklist !== undefined && !isValidChecklist(checklist)) return null;
  if (text !== undefined && !isValidText(text)) return null;
  if (priority != null && !priorities.some(p => p.level === priority)) return null;
  if (focused !== undefined && typeof focused !== "boolean") return null;
  if (next !== undefined && typeof next !== "boolean") return null;
  if (focused && next) return null;
  if (completed !== undefined && typeof completed !== "boolean") return null;
  const changes: TaskChanges = text === undefined ? {} : parseTitle(text, today);
  const { time, noteDate, destination } = input;
  if (time != null && (typeof time !== "string" || time !== clockTime(time))) return null;
  if (noteDate != null && !validDay(noteDate)) return null;
  if (destination !== undefined) {
    if (typeof destination !== "string" || !isValidSourceKey(destination) ||
      (destination.startsWith("day:") && !validDay(destination.slice(4)))) return null;
    changes.destination = destination;
  }
  if (time !== undefined) changes.time = time;
  if (noteDate !== undefined) changes.noteDate = noteDate;
  if (text !== undefined && !isValidText(changes.text)) return null;
  if (notes !== undefined) changes.notes = notes;
  if (checklist !== undefined) changes.checklist = checklist;
  if (priority !== undefined) changes.priority = priority;
  if (focused) delete changes.next;
  if (next) delete changes.focused;
  if (focused !== undefined) changes.focused = focused;
  if (next !== undefined) changes.next = next;
  if (completed !== undefined) changes.completed = completed;
  if (changes.text?.startsWith("# ") && (changes.priority || changes.focused || changes.next || changes.time)) return null;
  if (changes.completed && (changes.focused || changes.next)) return null;
  return Object.keys(changes).length ? changes : null;
}

export function withState(raw: object, [focus, next]: Pins): Todo {
  const todo = readTodo({ ...raw });
  // The Redis client decodes JSON-looking hash fields, including plain
  // numbers such as the remaining title after "2027 !2" is parsed.
  const text = typeof todo.text === "string" ? todo.text : JSON.stringify(todo.text) ?? "";
  return {
    ...todo, text, priority: todo.priority ?? null,
    focused: !todo.completed && focus === todo.id,
    next: !todo.completed && next === todo.id,
  };
}

export async function readTasks(source: string, req: Request) {
  const ids = await redis.zrange<string[]>(source, 0, -1);
  if (!ids.length) return [];
  const pipe = redis.pipeline();
  for (const id of ids) pipe.hgetall(`todo:${id}`);
  const [rows, pins] = await Promise.all([pipe.exec(), readPins()]);
  const tasks = (rows as unknown as (Todo | null)[]).flatMap(t => t ? [withState(t, pins)] : []);
  return new URL(req.url).searchParams.get("order") === "manual" ? tasks : displayTodos(tasks);
}

// Check list IDs against the current tab index before accepting an inline move.
export async function knownDestination(source: string) {
  if (!isValidSourceKey(source)) return false;
  if (source.startsWith("day:")) return validDay(source.slice(4));
  const [, tab, list] = source.split(":");
  const [tabs, lists] = await Promise.all([
    redis.get<{id:string}[]>("tabs"),
    redis.get<{id:string}[]>(`tab:${tab}:lists`),
  ]);
  return !!tabs?.some(t => t.id === tab) && !!lists?.some(l => l.id === list);
}

export function prepareTask(source: string, changes: TaskChanges) {
  const { text, priority, focused, next, time, noteDate } = changes;
  const { set } = detailsWrites(changes);
  const destination = changes.destination ?? source;
  const now = new Date().toISOString();
  const row = {
    ...set, id: generateId(), text, completed: false, createdAt: now, updatedAt: now,
    ...(priority && { priority }), ...(time && { time }),
    ...(noteDate && { noteDate }),
  };
  return { row, destination, focused: !!focused, next: !!next };
}

// One script for single and batch writes. Assign consecutive scores so pasted
// or agent-created tasks retain their order even within one millisecond.
export async function insertTasks(tasks: ReturnType<typeof prepareTask>[]) {
  await redis.eval(`${activityLua}
    local tasks = cjson.decode(ARGV[1])
    local score = tonumber(ARGV[2])
    for _, task in ipairs(tasks) do
      local row = task.row
      for field, value in pairs(row) do
        redis.call("HSET", "todo:" .. row.id, field, tostring(value))
      end
      local tail = redis.call("ZRANGE", task.destination, -1, -1, "WITHSCORES")
      score = math.max(score, tonumber(tail[2] or 0) + 1)
      redis.call("ZADD", task.destination, score, row.id)
      if task.focused then redis.call("SET", KEYS[1], row.id) end
      if task.next then redis.call("SET", KEYS[2], row.id) end
      record(row.id, "created", task.destination, row.createdAt, ARGV[2])
    end
    return 1
  `, [FOCUS_KEY, NEXT_KEY], [JSON.stringify(tasks), String(Date.now())]);
  return tasks.map(({row, destination, focused, next}) => ({
    ...withState(row, [focused ? row.id : null, next ? row.id : null]), destination,
  }));
}

export async function createTask(source: string, req: Request) {
  const changes = taskChanges(await req.json().catch(() => null));
  if (!changes?.text || changes.completed !== undefined ||
      (changes.destination && !await knownDestination(changes.destination))) {
    return Response.json({ error: "Invalid task fields or destination" }, { status: 400 });
  }
  const [task] = await insertTasks([prepareTask(source, changes)]);
  return Response.json(task, { status: 201 });
}

export type SubtaskEdit = { id: string; done?: boolean; text?: string };
type UpdateOptions = {
  source?: string;
  preview?: boolean;
  subtask?: SubtaskEdit;
};

// Old tasks have no destination field. MCP callers without a source can
// resolve it from the existing day/list indexes, then Lua verifies membership.
export async function locateTask(id: string) {
  const sources = (await Promise.all([redis.keys("day:*"), redis.keys("list:*")])).flat();
  if (!sources.length) return undefined;
  const pipe = redis.pipeline();
  for (const key of sources) pipe.zscore(key, id);
  const scores = await pipe.exec();
  return sources.find((_, i) => scores[i] != null);
}

export async function updateTask(id: string, changes: TaskChanges, options: UpdateOptions = {}) {
  const { set, remove } = detailsWrites(changes);
  let { source } = options;
  const target = changes.destination;
  if (target && !await knownDestination(target)) {
    return Response.json({error:"Unknown destination"}, {status:400});
  }
  if (target && !source) {
    source = await locateTask(id);
    if (!source) return Response.json({error:"Task not found"}, {status:404});
  }
  const now = new Date();
  const patch: Record<string, unknown> = { ...changes, ...set };
  if (changes.priority === null) patch.priority = 0;
  for (const field of remove) patch[field] = "";
  for (const field of ["time", "noteDate"]) {
    if (patch[field] === null) patch[field] = "";
  }
  if (options.subtask) patch.subtask = options.subtask;
  if (options.preview) patch.preview = true;

  const result = await redis.eval<string[], Todo | number>(
    `${activityLua}
    local key, focus, upcoming, source = KEYS[1], KEYS[2], KEYS[3], KEYS[4]
    local id, raw, now, score = unpack(ARGV)
    local old = redis.call("HGET", key, "text")
    if not old then return -1 end
    local patch = cjson.decode(raw)
    if source and not redis.call("ZSCORE", source, id) then return 0 end
    if patch.preview and string.sub(old,1,2) == "# " then return 0 end
    local text = patch.text or old
    local heading = string.sub(text,1,2) == "# "
    local wasDone = redis.call("HGET", key, "completed") == "true"
    local done = patch.completed
    if done == nil then done = wasDone end
    if (patch.focused or patch.next) and (done or heading) then return -2 end
    if heading and ((patch.priority and patch.priority ~= 0)
      or (patch.time and patch.time ~= "")) then return -2 end
    if patch.subtask then
      local items = cjson.decode(redis.call("HGET", key, "checklist") or "[]")
      local found = false
      for _, item in ipairs(items) do
        if item.id == patch.subtask.id then
          found = true
          if patch.subtask.done ~= nil then item.done = patch.subtask.done end
          if patch.subtask.text then item.text = patch.subtask.text end
        end
      end
      if not found then return 0 end
      patch.checklist = cjson.encode(items)
    end
    -- A pin can replace another task, but only its owner can release it.
    local function pin(slot, requested, other)
      if requested then
        redis.call("SET", slot, id)
        return true
      end
      if redis.call("GET", slot) ~= id then return false end
      if done or heading or other or requested == false then
        redis.call("DEL", slot)
        return false
      end
      return true
    end
    local active = pin(focus, patch.focused, patch.next)
    local isNext = pin(upcoming, patch.next, patch.focused)
    local destination = patch.destination or source
    local moved = destination and destination ~= source
    if moved then
      redis.call("ZREM", source, id)
      redis.call("ZADD", destination, score, id)
      record(id, "moved", destination, now, score)
    end
    if heading or patch.priority == 0 then redis.call("HDEL", key, "priority")
    elseif patch.priority then redis.call("HSET", key, "priority", patch.priority) end
    if heading then patch.time = "" end
    for _, field in ipairs({"notes", "checklist", "time", "noteDate"}) do
      if patch[field] == "" then redis.call("HDEL", key, field)
      elseif patch[field] then redis.call("HSET", key, field, patch[field]) end
    end
    redis.call("HSET", key, "text", text, "completed", tostring(done), "updatedAt", now)
    if done and not wasDone then
      redis.call("HSET", key, "completedAt", now)
      record(id, "completed", destination, now, score)
    elseif wasDone and not done then
      redis.call("HDEL", key, "completedAt")
      record(id, "reopened", destination, now, score)
    elseif not moved and patch.completed == nil then
      record(id, "edited", destination, now, score)
    end
    local fields = redis.call("HGETALL", key)
    local row = {focused=active, next=isNext, destination=destination}
    for i=1,#fields,2 do row[fields[i]]=fields[i+1] end
    row.completed = done
    if row.priority ~= "fun" then row.priority = tonumber(row.priority) end
    return cjson.encode(row)
    `,
    [`todo:${id}`, FOCUS_KEY, NEXT_KEY, ...(source ? [source] : [])],
    [id, JSON.stringify(patch), now.toISOString(), String(now.getTime())]
  );
  if (result === -1) return Response.json({ error: "Todo not found" }, { status: 404 });
  if (result === 0) return Response.json({ error: "Task changed elsewhere" }, { status: 409 });
  if (result === -2) return Response.json({ error: "Invalid task state" }, { status: 400 });
  if (typeof result === "number") throw new Error("Unexpected task response");
  return Response.json(readTodo({ ...result, priority: result.priority ?? null }));
}
