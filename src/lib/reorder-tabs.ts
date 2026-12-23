import { redis } from "./redis";
import { isValidId } from "./validation";

export async function reorderTabs(tabIds: unknown) {
  if (!Array.isArray(tabIds) || !tabIds.length || new Set(tabIds).size !== tabIds.length ||
      !tabIds.every(id => typeof id === "string" && isValidId(id))) {
    return Response.json({ error: "Provide each tab ID exactly once." }, { status: 400 });
  }

  // Read, verify and write together so a stale drag cannot erase a new tab
  // or undo a rename. Lists and tasks are keyed by ID and never move.
  const saved = await redis.eval(`
    local tabs = cjson.decode(redis.call("GET", KEYS[1]) or "[]")
    if #tabs ~= #ARGV then return 0 end
    local byId, ordered = {}, {}
    for _, tab in ipairs(tabs) do byId[tab.id] = tab end
    for i, id in ipairs(ARGV) do
      local tab = byId[id]
      if not tab then return 0 end
      tab.sortOrder = i - 1
      ordered[i] = tab
    end
    redis.call("SET", KEYS[1], cjson.encode(ordered))
    return 1
  `, ["tabs"], tabIds);

  if (!saved) return Response.json({ error: "Tabs changed. Read the current tabs and retry." }, { status: 409 });
  return Response.json({ tabIds });
}
