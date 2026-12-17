import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as day from "@/app/api/todos/day/[date]/route";
import * as list from "@/app/api/todos/list/[tabId]/[listId]/route";
import { PATCH } from "@/app/api/todos/[id]/route";
import { GET as search } from "@/app/api/search/route";
import { redis } from "@/lib/redis";
import { searchDate } from "@/lib/search-date";
import type { Tab, TodoList } from "@/lib/types";
import { formatDateKey } from "@/lib/utils";
import { isValidId, isValidText } from "@/lib/validation";

const destination = z.string().trim().min(1).optional().describe(
  "Defaults to today in the time zone returned by list_destinations. Use YYYY-MM-DD, tomorrow, a day:YYYY-MM-DD key, or an exact list:tabId:listId from list_destinations."
);
const text = z.string().max(500).refine(isValidText, "Provide nonblank task text.");
const read = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

// Invoke the same handlers in-process. No network listener or running Next server.
function request(method: string, body?: object) {
  return new Request("http://localhost/api/todos", { method, body: JSON.stringify(body) });
}

async function listsFor(tabId: string) {
  return (await redis.get<TodoList[]>(`tab:${tabId}:lists`)) ?? [];
}

// Convert the user's calendar day to local date parts before relative date math.
function calendarToday(timeZone?: string) {
  const now = new Date();
  if (!timeZone) return now;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(now);
  const part = (name: string) => Number(parts.find(p => p.type === name)?.value);
  return new Date(part("year"), part("month") - 1, part("day"));
}

async function tasks(today: Date, target = "today", value?: string): Promise<Response> {
  const req = value === undefined ? request("GET") : request("POST", { text: value });
  if (target.startsWith("list:")) {
    const parts = target.split(":");
    const [, tabId, listId] = parts;
    if (parts.length === 3 && isValidId(tabId) && isValidId(listId)) {
      const tabs = await redis.get<Tab[]>("tabs");
      if (tabs?.some(t => t.id === tabId) && (await listsFor(tabId)).some(l => l.id === listId)) {
        const context = { params: Promise.resolve({ tabId, listId }) };
        return value === undefined ? list.GET(req, context) : list.POST(req, context);
      }
    }
    return Response.json({ error: "Unknown list. Use list_destinations to find its key." }, { status: 400 });
  }

  const date = searchDate(target.replace(/^day:/, ""), today);
  if (!date) return Response.json({ error: "Invalid date. Use YYYY-MM-DD." }, { status: 400 });
  const context = { params: Promise.resolve({ date: formatDateKey(date) }) };
  return value === undefined ? day.GET(req, context) : day.POST(req, context);
}

async function result(run: () => Promise<Response>) {
  try {
    const response = await run();
    if (response.status >= 500) throw new Error();
    return { isError: !response.ok, content: [{ type: "text" as const, text: await response.text() }] };
  } catch {
    // Transport errors may include credentials. A timed-out write may have succeeded.
    return { isError: true, content: [{ type: "text" as const, text: "Task store unavailable. Check the task before retrying a write." }] };
  }
}

export function createServer(timeZone?: string) {
  const server = new McpServer({ name: "mk-todo", version: "1.0.0" });
  server.registerTool("list_destinations", {
    description: "Get today's date and tabs with their list names and destination keys, including empty lists.",
    inputSchema: z.object({}).strict(), annotations: read,
  }, () => result(async () => {
    const tabs = (await redis.get<Tab[]>("tabs")) ?? [];
    return Response.json({
      today: formatDateKey(calendarToday(timeZone)),
      timeZone: timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      tabs: await Promise.all(tabs.map(async tab => ({
        name: tab.name,
        lists: (await listsFor(tab.id)).map(l => ({ name: l.name, destination: `list:${tab.id}:${l.id}` })),
      }))),
    });
  }));

  server.registerTool("list_tasks", {
    description: "Read a day or list in display order with task IDs and completion status.",
    inputSchema: z.object({ destination }).strict(), annotations: read,
  }, ({ destination }) => result(() => tasks(calendarToday(timeZone), destination)));

  server.registerTool("search_tasks", {
    description: "Find up to 20 tasks by case-insensitive text across all days and lists. Use the returned ID to edit.",
    inputSchema: z.object({ query: z.string().trim().min(2).max(500) }).strict(), annotations: read,
  }, ({ query }) => result(() => search(new Request(`http://localhost/api/search?q=${encodeURIComponent(query)}`))));

  server.registerTool("add_task", {
    description: "Append one task to a day or list. Returns the new task with its ID. Do not repeat a successful call.",
    inputSchema: z.object({ text, destination }).strict(), annotations: { ...write, idempotentHint: false },
  }, ({ text, destination }) => result(() => tasks(calendarToday(timeZone), destination, text)));

  server.registerTool("edit_task", {
    description: "Change text, mark complete, or reopen one task by ID. Supply only the fields to change.",
    inputSchema: z.object({
      id: z.string().refine(isValidId, "Invalid task ID."),
      text: text.optional(),
      completed: z.boolean().optional(),
    }).strict(),
    annotations: write,
  }, ({ id, ...changes }) => result(() => PATCH(request("PATCH", changes), { params: Promise.resolve({ id }) })));

  return server;
}
