import { activityLua } from "@/lib/task-events";
import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { isValidId, isValidSourceKey } from "@/lib/validation";

export async function POST(req: Request) {
  const { todoId, fromSource, toSource, toIds } = (await req.json()) as {
    todoId: string;
    fromSource: string;
    toSource: string;
    toIds?: string[];
  };

  if (!isValidId(todoId)) {
    return NextResponse.json({ error: "Invalid todoId" }, { status: 400 });
  }
  if (!isValidSourceKey(fromSource)) {
    return NextResponse.json({ error: "Invalid fromSource" }, { status: 400 });
  }
  if (!isValidSourceKey(toSource)) {
    return NextResponse.json({ error: "Invalid toSource" }, { status: 400 });
  }
  // toIds, when given, is the destination's full order after the move —
  // it must contain the moved todo or the todo would vanish from both sets.
  if (
    toIds !== undefined &&
    (!Array.isArray(toIds) || !toIds.every(isValidId) || !toIds.includes(todoId))
  ) {
    return NextResponse.json({ error: "Invalid toIds" }, { status: 400 });
  }

  // Validate both memberships before applying the drag order. A stale
  // browser must not put back tasks already moved by an agent.
  const moved = await redis.eval(`${activityLua}
    local id, at, score, raw = unpack(ARGV)
    if not redis.call("ZSCORE", KEYS[1], id) or redis.call("EXISTS", KEYS[3]) == 0 then return 0 end
    local order = cjson.decode(raw)
    for _, other in ipairs(order) do
      if other ~= id and not redis.call("ZSCORE", KEYS[2], other) then return 0 end
    end
    redis.call("ZREM", KEYS[1], id)
    if #order == 0 then redis.call("ZADD", KEYS[2], score, id)
    else
      for i, member in ipairs(order) do redis.call("ZADD", KEYS[2], i-1, member) end
    end
    redis.call("HSET", KEYS[3], "updatedAt", at)
    record(id, "moved", KEYS[2], at, score)
    return 1
  `, [fromSource, toSource, "todo:" + todoId],
    [todoId, new Date().toISOString(), String(Date.now()), JSON.stringify(toIds ?? [])]);
  if (moved !== 1) return NextResponse.json({error:"Task changed elsewhere"}, {status:409});
  return NextResponse.json({ success: true });
}
