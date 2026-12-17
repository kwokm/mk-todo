import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { isValidDateKey, isValidId } from "@/lib/validation";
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

  const todos = located
    .map(({ fromSource }, i) =>
      results[i] ? { ...results[i], fromSource } : null
    )
    .filter(
      (t): t is Todo & { fromSource: string } =>
        !!t && !t.completed && !t.text.startsWith("# ")
    );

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

  // Check membership and eligibility in the same operation that moves the
  // tasks. A preview may have been open while another client edited them.
  const moved = await redis.eval<string[], number>(
    `
    local target = KEYS[1]
    local tail = redis.call("ZRANGE", target, -1, -1, "WITHSCORES")
    local score = math.max(tonumber(ARGV[1]), tonumber(tail[2] or 0) + 1)
    local moved = 0
    for i = 2, #KEYS do
      local source, id = KEYS[i], ARGV[i]
      local task = redis.call("HMGET", "todo:" .. id, "text", "completed")
      if task[1] and string.sub(task[1], 1, 2) ~= "# " and task[2] == "false"
          and not redis.call("ZSCORE", target, id)
          and redis.call("ZREM", source, id) == 1 then
        redis.call("ZADD", target, score + moved, id)
        moved = moved + 1
      end
    end
    return moved
    `,
    [toSource, ...moves.map((m) => m.fromSource)],
    [String(Date.now()), ...moves.map((m) => m.todoId)]
  );
  return NextResponse.json({ success: true, moved });
}
