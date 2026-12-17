import { FOCUS_KEY, withState } from "@/lib/task-store";
import { displayTodos } from "@/lib/task-state";
import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { isValidDateKey, isValidId } from "@/lib/validation";
import { rolloverWithUndo } from "@/lib/undo";
import type { Todo } from "@/lib/types";

const LOOKBACK_DAYS = 14;

function priorDateKeys(before: string, days: number): string[] {
  const [y, m, d] = before.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d);
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(base - (i + 1) * 86_400_000);
    return date.toISOString().slice(0, 10);
  });
}

/**
 * GET /api/todos/rollover?before=YYYY-MM-DD
 * Incomplete todos from the LOOKBACK_DAYS days before `before`, oldest
 * day first, each tagged with the day source it currently lives in.
 */
export async function GET(req: Request) {
  const before = new URL(req.url).searchParams.get("before") ?? "";
  if (!isValidDateKey(before)) {
    return NextResponse.json({ error: "Invalid before date" }, { status: 400 });
  }

  const dates = priorDateKeys(before, LOOKBACK_DAYS).reverse();

  const idsPipeline = redis.pipeline();
  for (const date of dates) {
    idsPipeline.zrange(`day:${date}`, 0, -1);
  }
  const idsPerDay = (await idsPipeline.exec()) as unknown as string[][];

  const located: { id: string; fromSource: string }[] = [];
  dates.forEach((date, i) => {
    for (const id of idsPerDay[i] ?? []) {
      located.push({ id, fromSource: `day:${date}` });
    }
  });

  if (!located.length) {
    return NextResponse.json({ todos: [] });
  }

  const todosPipeline = redis.pipeline();
  for (const { id } of located) {
    todosPipeline.hgetall(`todo:${id}`);
  }
  const results = (await todosPipeline.exec()) as unknown as (Todo | null)[];

  const focus = await redis.get<string>(FOCUS_KEY);
  let offset = 0;
  const todos = dates.flatMap((date, index) => {
    const start = offset;
    offset += idsPerDay[index]?.length ?? 0;
    const rows = results.slice(start, offset).flatMap(t => t ? [withState(t, focus)] : []);
    return displayTodos(rows)
      .filter(t => !t.completed && !t.text.startsWith("# "))
      .map(t => ({ ...t, fromSource: `day:${date}` }));
  });
  return NextResponse.json({ todos });
}

/**
 * POST /api/todos/rollover
 * Body: { moves: [{ todoId, fromSource }], toSource } — sweeps the given
 * todos into toSource, appended in the order provided.
 */
export async function POST(req: Request) {
  const { moves, toSource } = (await req.json().catch(() => null)) ?? {};
  if (typeof toSource !== "string" || !/^day:\d{4}-\d{2}-\d{2}$/.test(toSource) ||
      !Number.isFinite(Date.parse(toSource.slice(4)))) {
    return NextResponse.json({ error: "Invalid toSource" }, { status: 400 });
  }

  const days = new Set(priorDateKeys(toSource.slice(4), LOOKBACK_DAYS).map((d) => `day:${d}`));
  if (
    !Array.isArray(moves) ||
    !moves.length ||
    !moves.every((m) => isValidId(m?.todoId) && days.has(m.fromSource))
  ) {
    return NextResponse.json({ error: "Invalid moves" }, { status: 400 });
  }

  const result = await rolloverWithUndo(toSource, moves);
  return NextResponse.json({ success: true, ...result });
}
