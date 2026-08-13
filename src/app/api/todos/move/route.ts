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

  const pipeline = redis.pipeline();
  pipeline.zrem(fromSource, todoId);
  if (toIds) {
    for (let i = 0; i < toIds.length; i++) {
      pipeline.zadd(toSource, { score: i, member: toIds[i] });
    }
  } else {
    pipeline.zadd(toSource, { score: Date.now(), member: todoId });
  }
  await pipeline.exec();

  return NextResponse.json({ success: true });
}
