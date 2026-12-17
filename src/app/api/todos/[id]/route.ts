import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { deleteWithUndo } from "@/lib/undo";
import { isValidId, isValidSourceKey, isValidText } from "@/lib/validation";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = (await req.json()) as { text?: string; completed?: boolean; fromSource?: string };

  if (body.text === undefined && body.completed === undefined) {
    return NextResponse.json({ error: "At least one of text or completed is required" }, { status: 400 });
  }
  if (body.text !== undefined && !isValidText(body.text)) {
    return NextResponse.json({ error: "Invalid text" }, { status: 400 });
  }
  if (body.completed !== undefined && typeof body.completed !== "boolean") {
    return NextResponse.json({ error: "completed must be a boolean" }, { status: 400 });
  }

  const { fromSource } = body;
  if (fromSource !== undefined && (
    typeof fromSource !== "string" || !isValidSourceKey(fromSource) ||
    body.completed === undefined || body.text !== undefined
  )) {
    return NextResponse.json({ error: "Invalid completion request" }, { status: 400 });
  }

  const existing = await redis.hgetall<Record<string, string>>(`todo:${id}`);
  if (!existing) {
    return NextResponse.json({ error: "Todo not found" }, { status: 404 });
  }

  const updates: Record<string, string | boolean> = {
    updatedAt: new Date().toISOString(),
  };
  if (body.text !== undefined) updates.text = body.text;
  if (body.completed !== undefined) updates.completed = body.completed;

  if (fromSource) {
    // A check in the rollover preview applies only to the row shown there.
    const applied = await redis.eval<string[], number>(
      `
      local text = redis.call("HGET", KEYS[2], "text")
      if not text or string.sub(text, 1, 2) == "# " or not redis.call("ZSCORE", KEYS[1], ARGV[1]) then
        return 0
      end
      redis.call("HSET", KEYS[2], "completed", ARGV[2], "updatedAt", ARGV[3])
      return 1
      `,
      [fromSource, `todo:${id}`],
      [id, String(body.completed), String(updates.updatedAt)]
    );
    if (!applied) {
      return NextResponse.json({ error: "Task changed elsewhere" }, { status: 409 });
    }
  } else {
    await redis.hset(`todo:${id}`, updates);
  }

  const updated = { ...existing, ...updates };
  return NextResponse.json(updated);
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { source } = (await req.json().catch(() => null)) ?? {};
  if (!isValidId(id) || typeof source !== "string" || !isValidSourceKey(source)) {
    return NextResponse.json({ error: "Invalid task or source key" }, { status: 400 });
  }

  const undo = await deleteWithUndo(source, id);
  return NextResponse.json({ success: true, undo });
}
