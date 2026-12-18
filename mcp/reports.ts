import { redis } from "@/lib/redis";
import { FOCUS_KEY, withState } from "@/lib/task-store";
import { displayTodos } from "@/lib/task-state";
import { addDays, formatDateKey } from "@/lib/utils";
import type { Todo } from "@/lib/types";

const limit = 50;
const ms = 86400000;

function page<T>(items: T[], offset: number) {
  return Response.json({
    results: items.slice(offset, offset + limit),
    nextOffset: offset + limit < items.length ? offset + limit : undefined,
  });
}

async function readSources(sources: string[], include: (todo: Todo) => boolean, offset: number) {
  if (!sources.length) return page([], offset);
  const index = redis.pipeline();
  for (const key of sources) index.zrange(key, 0, -1);
  const groups = await index.exec() as string[][];
  const ids = groups.flat();
  if (!ids.length) return page([], offset);
  const pipe = redis.pipeline();
  for (const id of ids) pipe.hgetall("todo:" + id);
  const [raw, focus] = await Promise.all([pipe.exec(), redis.get<string>(FOCUS_KEY)]);
  const rows = raw as (Todo | null)[];
  let position = 0;
  const tasks = groups.flatMap((group, i) => {
    const local = rows.slice(position, position + group.length);
    position += group.length;
    return displayTodos(local.flatMap(t => t ? [withState(t, focus)] : []))
      .filter(include).map(t => ({ ...t, source: sources[i] }));
  });
  return page(tasks, offset);
}

export function linkedTasks(date: string, offset: number) {
  return Promise.all([redis.keys("day:*"), redis.keys("list:*")]).then(keys =>
    readSources(keys.flat().sort(), t => t.noteDate === date, offset)
  );
}

export async function unfinished(from: string, to: string, offset: number) {
  const length = (Date.parse(to) - Date.parse(from)) / ms + 1;
  if (length <= 0 || length > 93) return Response.json({error:"Choose 1–93 consecutive days"}, {status:400});
  const start = new Date(from + "T12:00:00");
  const keys = Array.from({length}, (_, i) => "day:" + formatDateKey(addDays(start,i)));
  return readSources(keys, t => !t.completed && !t.text.startsWith("# "), offset);
}

type Activity = { at: string; id: string; action: string; source?: string };
type History = { from: string; to: string; offset: number; id?: string; action?: string };

export async function history({from,to,offset,id,action}: History, timeZone?: string) {
  if (from > to) return Response.json({error:"Invalid date range"}, {status:400});
  // Fetch one extra day at either end and filter in the caller's time zone,
  // including local midnight on both sides of daylight-saving transitions.
  const events = await redis.zrange<Activity[]>("task-activity", Date.parse(from) - ms,
    Date.parse(to) + 2 * ms, {byScore:true});
  const calendar = new Intl.DateTimeFormat("sv-SE", {timeZone,year:"numeric",month:"2-digit",day:"2-digit"});
  const matches = events.reverse().filter(event => {
    const date = calendar.format(new Date(event.at));
    return (!id || id === event.id) && (!action || action === event.action) && date >= from && date <= to;
  });
  const slice = matches.slice(offset,offset + limit);
  if (!slice.length) return page([],0);
  const pipe = redis.pipeline();
  for (const event of slice) pipe.hget("todo:" + event.id, "text");
  const titles = await pipe.exec();
  return Response.json({
    results: slice.map((event,i) => ({...event, currentTitle: titles[i] ?? null})),
    nextOffset: offset + limit < matches.length ? offset + limit : undefined,
  });
}
