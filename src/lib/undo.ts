import { FOCUS_KEY } from "./task-store";
import { redis } from "@/lib/redis";

// Give a six-second toast time to be paused by hover, focus or a slow network.
// Each script saves or consumes its undo record atomically with the change.
const TTL = "120";

export async function deleteWithUndo(source: string, id: string) {
  const token = crypto.randomUUID();
  const deleted = await redis.eval<string[], number>(
    `
    local score = redis.call("ZSCORE", KEYS[1], ARGV[1])
    if not score then return 0 end
    local fields = redis.call("HGETALL", KEYS[2])
    if #fields == 0 then return 0 end
    local record = {source = KEYS[1], id = ARGV[1], score = score, fields = fields}
    record.focused = redis.call("GET", KEYS[4]) == ARGV[1]
    redis.call("SET", KEYS[3], cjson.encode(record), "EX", ARGV[2])
    if record.focused then redis.call("DEL", KEYS[4]) end
    redis.call("ZREM", KEYS[1], ARGV[1])
    redis.call("DEL", KEYS[2])
    return 1
    `,
    [source, `todo:${id}`, `undo:${token}`, FOCUS_KEY],
    [id, TTL]
  );
  return deleted ? token : undefined;
}

export async function rolloverWithUndo(
  toSource: string,
  moves: { todoId: string; fromSource: string }[]
) {
  const token = crypto.randomUUID();
  // A preview may have been open while another client edited these tasks.
  // Save only eligible rows, including each one's original sorted-set score.
  const moved = await redis.eval<string[], number>(
    `
    local target = KEYS[1]
    local tail = redis.call("ZRANGE", target, -1, -1, "WITHSCORES")
    local score = math.max(tonumber(ARGV[1]), tonumber(tail[2] or 0) + 1)
    local rows, seen = {}, {}
    for i = 3, #KEYS do
      local source, id = KEYS[i], ARGV[i]
      local original = redis.call("ZSCORE", source, id)
      local task = redis.call("HMGET", "todo:" .. id, "text", "completed")
      if original and not seen[id] and not redis.call("ZSCORE", target, id)
          and task[1] and string.sub(task[1], 1, 2) ~= "# " and task[2] == "false" then
        seen[id] = true
        table.insert(rows, {id = id, source = source, score = original, placed = score + #rows})
      end
    end
    if #rows == 0 then return 0 end
    redis.call("SET", KEYS[2], cjson.encode({target = target, rows = rows}), "EX", ARGV[2])
    for _, row in ipairs(rows) do
      redis.call("ZREM", row.source, row.id)
      redis.call("ZADD", target, row.placed, row.id)
    end
    return #rows
    `,
    [toSource, `undo:${token}`, ...moves.map((m) => m.fromSource)],
    [String(Date.now()), TTL, ...moves.map((m) => m.todoId)]
  );
  return { moved, undo: moved ? token : undefined };
}

/** Return -1 for expired/used tokens. Never overwrite a newer task or move. */
export function undoChange(token: string) {
  return redis.eval<[], number>(
    `
    local raw = redis.call("GET", KEYS[1])
    if not raw then return -1 end
    local record = cjson.decode(raw)
    local restored = 0
    if record.fields then
      local key = "todo:" .. record.id
      local tab, list = string.match(record.source, "^list:([^:]+):([^:]+)$")
      local allowed = not tab
      if tab then
        local lists = redis.call("GET", "tab:" .. tab .. ":lists")
        for _, item in ipairs(cjson.decode(lists or "[]")) do
          if item.id == list then allowed = true end
        end
      end
      if allowed and redis.call("EXISTS", key) == 0 then
        redis.call("HSET", key, unpack(record.fields))
        redis.call("ZADD", record.source, record.score, record.id)
        if record.focused then redis.call("SET", KEYS[2], record.id, "NX") end
        restored = 1
      end
    else
      -- Only reverse the placement. Keep edits to the task's contents.
      for _, row in ipairs(record.rows) do
        local current = redis.call("ZSCORE", record.target, row.id)
        if current and tonumber(current) == row.placed
            and redis.call("EXISTS", "todo:" .. row.id) == 1
            and not redis.call("ZSCORE", row.source, row.id) then
          redis.call("ZREM", record.target, row.id)
          redis.call("ZADD", row.source, row.score, row.id)
          restored = restored + 1
        end
      end
    end
    redis.call("DEL", KEYS[1])
    return restored
    `,
    [`undo:${token}`, FOCUS_KEY],
    []
  );
}
