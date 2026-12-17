import { NextResponse } from "next/server";
import { undoChange } from "@/lib/undo";
import { isValidId } from "@/lib/validation";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!isValidId(body?.token)) {
    return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  }

  const restored = await undoChange(body.token);
  if (restored < 0) {
    return NextResponse.json({ error: "Nothing to undo" }, { status: 410 });
  }
  return NextResponse.json({ success: true, restored });
}
