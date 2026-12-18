// Keep a bounded timeline without retaining task titles after deletion.
// Call inside the mutation, so a retried completion cannot double-log.
export const activityLua = `
  local function record(id, action, source, at, score)
    local event = { id=id, action=action, source=source, at=at }
    redis.call("ZADD", "task-activity", score, cjson.encode(event))
    redis.call("ZREMRANGEBYRANK", "task-activity", 0, -10001)
  end
`;
