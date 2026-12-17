import { FOCUS_KEY, withState } from "@/lib/task-store";
import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import type { Tab, Todo, TodoList } from "@/lib/types";

const MAX_RESULTS = 20;

export type SearchResult = Todo & {
  source: string;
  /** Human label for list sources ("Tab / List"); empty for days. */
  location: string;
};

/**
 * GET /api/search?q= — case-insensitive substring match over every todo,
 * across all days and lists. Personal-scale: enumerates day/list keys.
 */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toLowerCase();
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const [dayKeys, listKeys] = await Promise.all([
    redis.keys("day:*"),
    redis.keys("list:*"),
  ]);
  const sources = [...dayKeys, ...listKeys];
  if (!sources.length) {
    return NextResponse.json({ results: [] });
  }

  const idsPipeline = redis.pipeline();
  for (const source of sources) {
    idsPipeline.zrange(source, 0, -1);
  }
  const idsPerSource = (await idsPipeline.exec()) as unknown as string[][];

  const located: { id: string; source: string }[] = [];
  sources.forEach((source, i) => {
    for (const id of idsPerSource[i] ?? []) {
      located.push({ id, source });
    }
  });
  if (!located.length) {
    return NextResponse.json({ results: [] });
  }

  const todosPipeline = redis.pipeline();
  for (const { id } of located) {
    todosPipeline.hgetall(`todo:${id}`);
  }
  const [raw, focus] = await Promise.all([todosPipeline.exec(), redis.get<string>(FOCUS_KEY)]);
  const hashes = (raw as unknown as (Todo | null)[]).map(t => t && withState(t, focus));

  const matches = located
    .map(({ source }, i) => (hashes[i] ? { ...hashes[i]!, source } : null))
    .filter((t): t is Todo & { source: string } =>
      Boolean(t && t.text.toLowerCase().includes(q))
    )
    // Prefix matches first, then unfinished before completed.
    .sort((a, b) => {
      const aPrefix = a.text.toLowerCase().startsWith(q) ? 0 : 1;
      const bPrefix = b.text.toLowerCase().startsWith(q) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      return Number(a.completed) - Number(b.completed);
    })
    .slice(0, MAX_RESULTS);

  // Resolve "Tab / List" labels for list sources.
  const tabIds = new Set(
    matches
      .filter((m) => m.source.startsWith("list:"))
      .map((m) => m.source.split(":")[1])
  );
  const tabs = tabIds.size ? ((await redis.get<Tab[]>("tabs")) ?? []) : [];
  const listsByTab = new Map<string, TodoList[]>();
  for (const tabId of tabIds) {
    listsByTab.set(tabId, (await redis.get<TodoList[]>(`tab:${tabId}:lists`)) ?? []);
  }

  const results: SearchResult[] = matches.map((m) => {
    let location = "";
    if (m.source.startsWith("list:")) {
      const [, tabId, listId] = m.source.split(":");
      const tabName = tabs.find((t) => t.id === tabId)?.name ?? tabId;
      const listName =
        listsByTab.get(tabId)?.find((l) => l.id === listId)?.name ?? listId;
      location = `${tabName} / ${listName}`;
    }
    return { ...m, location };
  });

  return NextResponse.json({ results });
}
