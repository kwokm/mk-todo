import { NextResponse } from "next/server";
import { taskChanges, updateTask } from "@/lib/task-store";
import { deleteWithUndo } from "@/lib/undo";
import { isValidId, isValidSourceKey } from "@/lib/validation";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const changes = taskChanges(body);
  if (!isValidId(id) || !changes) {
    return NextResponse.json({ error: "Invalid task or changes" }, { status: 400 });
  }
  const from = body.fromSource;
  if (from !== undefined && (
    typeof from !== "string" || !isValidSourceKey(from) ||
    changes.completed === undefined || Object.keys(changes).length !== 1
  )) {
    return NextResponse.json({ error: "Invalid completion request" }, { status: 400 });
  }
  const source = from ?? body.source;
  if (source !== undefined && (typeof source !== "string" || !isValidSourceKey(source))) {
    return NextResponse.json({error:"Invalid source"}, {status:400});
  }
  return updateTask(id, changes, {source, preview: from !== undefined});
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
