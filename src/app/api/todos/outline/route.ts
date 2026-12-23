import { CHECKLIST_MAX_ITEMS, isValidChecklistText } from "@/lib/details";
import { redis } from "@/lib/redis";
import { FOCUS_KEY, NEXT_KEY } from "@/lib/task-store";
import { generateId } from "@/lib/utils";
import { isValidId, isValidSourceKey } from "@/lib/validation";

// A task is a sorted-set member plus a hash, while a subtask lives inside
// that hash. Check both sides before writing either, even on a retried move.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const { source, parentId, id, originalText, text = originalText, action } = body ?? {};
  if (
    typeof source !== "string" || !isValidSourceKey(source) ||
    !isValidId(parentId) || !isValidId(id) ||
    (action !== "indent" && action !== "promote") ||
    (action === "indent" && parentId === id) ||
    !isValidChecklistText(originalText) || !isValidChecklistText(text) ||
    text.trim().startsWith("# ")
  ) {
    return Response.json({ error: "Invalid task or subtask" }, { status: 400 });
  }

  const taskId = action === "indent" ? id : generateId();
  const result = await redis.eval<string[], number>(
    `
    local source, parent, task, focus = KEYS[1], KEYS[2], KEYS[3], KEYS[4]
    local action, parentId, id, taskId, original, text, now = unpack(ARGV)
    local rank = redis.call("ZRANK", source, parentId)
    local title = redis.call("HGET", parent, "text")
    if not rank or not title or string.sub(title, 1, 2) == "# " then return 0 end
    local list = cjson.decode(redis.call("HGET", parent, "checklist") or "[]")
    local index
    for i, item in ipairs(list) do
      if item.id == id then index = i end
    end
    if action == "indent" then
      if index or not redis.call("ZSCORE", source, id) or
         redis.call("HGET", task, "text") ~= original or string.sub(original, 1, 2) == "# " then return 0 end
      if redis.call("GET", focus) == id or redis.call("GET", KEYS[5]) == id or
         redis.call("HGET", task, "priority") or
         redis.call("HGET", task, "time") or
         redis.call("HGET", task, "noteDate") or redis.call("HGET", task, "notes") or redis.call("HGET", task, "checklist") then return -1 end
      if #list >= tonumber(ARGV[8]) then return -2 end
      table.insert(list, {id=id, text=text, done=redis.call("HGET", task, "completed") == "true"})
      redis.call("HSET", parent, "checklist", cjson.encode(list), "updatedAt", now)
      redis.call("ZREM", source, id)
      redis.call("DEL", task)
    else
      if not index or list[index].text ~= original or redis.call("EXISTS", task) == 1 then return 0 end
      local item = table.remove(list, index)
      local remaining = cjson.encode(list)
      -- Insert after the parent in manual order, including tied timestamps.
      local rows = redis.call("ZRANGE", source, 0, -1)
      table.insert(rows, rank + 2, taskId)
      redis.call("HSET", task, "id", taskId, "text", text, "completed", tostring(item.done),
        "createdAt", now, "updatedAt", now)
      for i, member in ipairs(rows) do redis.call("ZADD", source, i - 1, member) end
      if #list == 0 then redis.call("HDEL", parent, "checklist")
      else redis.call("HSET", parent, "checklist", remaining) end
      redis.call("HSET", parent, "updatedAt", now)
    end
    return 1
    `,
    [source, `todo:${parentId}`, `todo:${taskId}`, FOCUS_KEY, NEXT_KEY],
    [action, parentId, id, taskId, originalText, text.trim(), new Date().toISOString(), String(CHECKLIST_MAX_ITEMS)]
  );
  if (result !== 1) {
    const error = result === -1 ? "Only plain tasks can be indented"
      : result === -2 ? "This task already has 50 subtasks"
      : "The task changed. Check the list before trying again.";
    return Response.json({ error }, { status: 409 });
  }
  return Response.json({ taskId, parentId });
}
