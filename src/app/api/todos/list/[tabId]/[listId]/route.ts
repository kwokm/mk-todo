import { NextResponse } from "next/server";
import { createTask, readTasks } from "@/lib/task-store";
import { isValidId } from "@/lib/validation";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ tabId: string; listId: string }> }
) {
  const { tabId, listId } = await params;

  if (!isValidId(tabId) || !isValidId(listId)) {
    return NextResponse.json({ error: "Invalid tabId or listId" }, { status: 400 });
  }

  const todos = await readTasks(`list:${tabId}:${listId}`, req);
  return NextResponse.json({ tabId, listId, todos });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ tabId: string; listId: string }> }
) {
  const { tabId, listId } = await params;

  if (!isValidId(tabId) || !isValidId(listId)) {
    return NextResponse.json({ error: "Invalid tabId or listId" }, { status: 400 });
  }
  return createTask(`list:${tabId}:${listId}`, req);
}
