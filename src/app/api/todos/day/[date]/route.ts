import { NextResponse } from "next/server";
import { createTask, readTasks } from "@/lib/task-store";
import { isValidDateKey } from "@/lib/validation";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ date: string }> }
) {
  const { date } = await params;

  if (!isValidDateKey(date)) {
    return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
  }

  const todos = await readTasks(`day:${date}`, req);
  return NextResponse.json({ date, todos });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ date: string }> }
) {
  const { date } = await params;

  if (!isValidDateKey(date)) {
    return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
  }
  return createTask(`day:${date}`, req);
}
