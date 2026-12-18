import { isValidId, isValidSourceKey } from "@/lib/validation";
import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";

export async function POST(req: Request) {
  const { source, todoIds } = (await req.json()) as {
    source: string;
    todoIds: string[];
  };

  if (
    typeof source !== "string" || !isValidSourceKey(source)
  ) {
    return NextResponse.json({ error: "Invalid source" }, { status: 400 });
  }

  if (!Array.isArray(todoIds) || !todoIds.length || !todoIds.every(isValidId) || new Set(todoIds).size !== todoIds.length) {
    return NextResponse.json({ error: "Invalid todoIds" }, { status: 400 });
  }

  const reordered = await redis.eval(`
    if redis.call("ZCARD", KEYS[1]) ~= #ARGV then return 0 end
    for _, id in ipairs(ARGV) do
      if not redis.call("ZSCORE", KEYS[1], id) then return 0 end
    end
    for i, id in ipairs(ARGV) do redis.call("ZADD", KEYS[1], i-1, id) end
    return 1
  `, [source], todoIds);
  if (reordered !== 1) return NextResponse.json({error:"Task order changed elsewhere"}, {status:409});
  return NextResponse.json({ success: true });
}
