import { reorderTabs } from "@/lib/reorder-tabs";
import { notifyClients } from "@/lib/notify";
import { registerNotes } from "./notes";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as day from "@/app/api/todos/day/[date]/route";
import * as list from "@/app/api/todos/list/[tabId]/[listId]/route";
import { calendarToday, clockTime, scheduleDate } from "@/lib/schedule";
import { noteDate } from "@/lib/note-store";
import { history, linkedTasks, unfinished } from "./reports";
import { GET as search } from "@/app/api/search/route";
import { redis } from "@/lib/redis";
import { readPins, withState, prepareTask, insertTasks, knownDestination, taskChanges, updateTask } from "@/lib/task-store";
import { priorities } from "@/lib/task-state";
import type { Tab, Todo, TodoList, TaskChanges } from "@/lib/types";
import { CHECKLIST_ITEM_MAX_LENGTH, CHECKLIST_MAX_ITEMS, NOTES_MAX_LENGTH } from "@/lib/details";
import { formatDateKey, generateId } from "@/lib/utils";
import { isValidId, isValidText } from "@/lib/validation";

const destination = z.string().trim().min(1).optional().describe(
  "Defaults to today in the time zone returned by list_destinations. Use YYYY-MM-DD, day:YYYY-MM-DD, or an exact list:tabId:listId from list_destinations. Date shortcuts accept an optional @, including tomorrow (tom, tomo), yesterday (yday) and dec19 (next occurrence including today)."
);
const text = z.string().max(500).refine(isValidText, "Provide nonblank task text.");
const state = {
  time: z.string().refine(t => clockTime(t) === t, "Use HH:MM").nullable().optional()
    .describe("Local 24-hour time, e.g. 19:00. Visual only, no alert. Null clears."),
  noteDate: noteDate.nullable().optional().describe("Link to the daily note on YYYY-MM-DD. Null unlinks. Does not edit the note."),
  notes: z.string().max(NOTES_MAX_LENGTH).optional()
    .describe("Markdown notes. Empty string clears notes. Omit to preserve."),
  checklist: z.array(z.object({
    id: z.string().refine(isValidId).optional(),
    text: z.string().trim().min(1).max(CHECKLIST_ITEM_MAX_LENGTH),
    done: z.boolean().optional(),
  }).strict()).max(CHECKLIST_MAX_ITEMS).optional()
    .describe("Replaces all subtasks in order. Read first and keep existing IDs and done values. Omit id for new items. [] clears all. Omit checklist to preserve."),
  priority: z.union([z.literal(1), z.literal(2), z.literal("fun"), z.literal(3), z.literal(4), z.literal(5)]).nullable().optional()
    .describe("In order: 1 urgent, 2 high, fun for personal enrichment (!fun), 3 medium, 4 low, 5 lowest. Use null to clear. Omit to preserve."),
  focused: z.boolean().optional()
    .describe("True sets !now, replaces global focus and removes !next from this task. False releases this task. Omit to preserve."),
  next: z.boolean().optional()
    .describe("True marks this unfinished task !next below !now and replaces the previous next task globally. Removes focus from this task. False clears next on this task. No automatic promotion."),
};
type TaskInput = Omit<TaskChanges, "checklist"> & { checklist?: z.infer<typeof state.checklist> };

function taskFields(values: TaskInput): TaskChanges {
  const { checklist, ...fields } = values;
  return {
    ...fields,
    ...(checklist && { checklist: checklist.map(({ id = generateId(), text, done = false }) => ({ id, text, done })) }),
  };
}

const read = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

// Invoke the same handlers in-process. No network listener or running Next server.
const request = () => new Request("http://localhost/api/todos");

async function listsFor(tabId: string) {
  return (await redis.get<TodoList[]>(`tab:${tabId}:lists`)) ?? [];
}

function resolveTarget(today: Date, target = "today") {
  if (target.startsWith("list:")) return target;
  const date = scheduleDate(target.replace(/^(?:day:|@)/, ""), today);
  return date ? "day:" + formatDateKey(date) : null;
}

function invalid(error = "Invalid fields or destination. Check list_destinations.") {
  return Response.json({error}, {status:400});
}

async function tasks(today: Date, target?: string): Promise<Response> {
  const key = resolveTarget(today, target);
  if (!key || !await knownDestination(key)) return invalid();
  if (key.startsWith("list:")) {
    const [, tabId, listId] = key.split(":");
    return list.GET(request(), {params:Promise.resolve({tabId,listId})});
  }
  return day.GET(request(), {params:Promise.resolve({date:key.slice(4)})});
}

const addSchema = z.object({ text, destination, ...state }).strict();
const taskId = z.string().refine(isValidId, "Invalid task ID.");
const offset = z.number().int().nonnegative().default(0);
const range = { from:noteDate, to:noteDate, offset };

async function addTasks(today: Date, entries: z.infer<typeof addSchema>[], batch: boolean) {
  const prepared = [];
  for (const {destination,...values} of entries) {
    const key = resolveTarget(today, destination);
    const changes = taskChanges(taskFields(values), today);
    if (!key || !changes?.text) return invalid();
    // An explicit destination takes precedence over an inline shortcut.
    if (destination) changes.destination = key;
    prepared.push(prepareTask(key, changes));
  }
  if (prepared.filter(t => t.focused).length > 1) return invalid("Only one task may be focused");
  if (prepared.filter(t => t.next).length > 1) return invalid("Only one task may be next");
  const keys = [...new Set(prepared.map(t => t.destination))];
  if (!(await Promise.all(keys.map(knownDestination))).every(Boolean)) return invalid();
  const added = await insertTasks(prepared);
  return Response.json(batch ? {tasks:added} : added[0], {status:201});
}

async function result(run: () => Promise<Response>, changed = false) {
  try {
    const response = await run();
    if (changed && response.ok) await notifyClients();
    if (response.status >= 500) throw new Error();
    return { isError: !response.ok, content: [{ type: "text" as const, text: await response.text() }] };
  } catch {
    // Transport errors may include credentials. A timed-out write may have succeeded.
    return { isError: true, content: [{ type: "text" as const, text: "Task store unavailable. Check the task before retrying a write." }] };
  }
}

export function createServer(timeZone?: string) {
  const server = new McpServer({ name: "mk-todo", version: "1.5.0" });
  server.registerTool("list_destinations", {
    description: "Get today's date, tab IDs in left-to-right order and list keys (including empty lists), task options and the global !now and !next tasks.",
    inputSchema: z.object({}).strict(), annotations: read,
  }, () => result(async () => {
    const tabs = (await redis.get<Tab[]>("tabs")) ?? [];
    const pins = await readPins();
    const [currentFocus, currentNext] = await Promise.all(pins.map(async id => {
      if (!id) return null;
      const task = await redis.hgetall<Todo & Record<string, unknown>>(`todo:${id}`);
      return task && !task.completed ? withState(task, pins) : null;
    }));
    return Response.json({
      taskOptions: {
        priorities,
        notesMaxLength: NOTES_MAX_LENGTH,
        checklistMaxItems: CHECKLIST_MAX_ITEMS,
        checklistItemMaxLength: CHECKLIST_ITEM_MAX_LENGTH,
        clearPriority: null,
        time: "HH:MM local, no alert. Null clears.",
        noteDate: "Link a daily note by date. Null unlinks.",
        focused: "One unfinished task globally. !now sets focus. Completion clears it.",
        next: "One unfinished task globally. !next pins below !now without changing priority. Completion clears it. Promote explicitly with focused=true.",
      },
      currentFocus, currentNext,
      today: formatDateKey(calendarToday(timeZone)),
      timeZone: timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      tabs: await Promise.all(tabs.map(async tab => ({
        id: tab.id, name: tab.name,
        lists: (await listsFor(tab.id)).map(l => ({ name: l.name, destination: `list:${tab.id}:${l.id}` })),
      }))),
    });
  }));

  server.registerTool("reorder_tabs", {
    description: "Reorder the bottom panel categories from left to right. Read list_destinations first. Keeps the selected category, lists and tasks intact.",
    inputSchema: z.object({
      tabIds: z.array(z.string().refine(isValidId)).min(1).describe("Every tab ID exactly once, in the new order."),
    }).strict(),
    annotations: { ...write, idempotentHint: true },
  }, ({ tabIds }) => result(() => reorderTabs(tabIds), true));

  server.registerTool("list_tasks", {
    description: "Read a day or list in display order with IDs, completion, priority, focus, notes and subtasks. Focus first, then !next, then priorities within each heading. Timed reminders follow untimed tasks chronologically. Each section ends with completed tasks, most recently checked first.",
    inputSchema: z.object({ destination }).strict(), annotations: read,
  }, ({ destination }) => result(() => tasks(calendarToday(timeZone), destination)));

  server.registerTool("search_tasks", {
    description: "Find up to 20 tasks by case-insensitive text across all days and lists. Includes priority, focus and next. Use the returned ID to edit.",
    inputSchema: z.object({ query: z.string().trim().min(2).max(500) }).strict(), annotations: read,
  }, ({ query }) => result(() => search(new Request(`http://localhost/api/search?q=${encodeURIComponent(query)}`))));

  server.registerTool("add_task", {
    description: "Add one task to a day or list with optional priority, focus, next, Markdown notes and subtasks. Returns the new task with its ID. Do not repeat a successful call.",
    inputSchema: addSchema, annotations: { ...write, idempotentHint: false },
  }, entry => result(() => addTasks(calendarToday(timeZone), [entry], false), true));

  server.registerTool("add_tasks", {
    description:"Create up to 25 tasks in order with individual destinations, schedules, checklists and note links. Validate all before writing. Do not repeat a successful batch.",
    inputSchema:z.object({tasks:z.array(addSchema).min(1).max(25)}).strict(),
    annotations:{...write,idempotentHint:false},
  }, args => result(() => addTasks(calendarToday(timeZone), args.tasks, true),true));

  server.registerTool("edit_task", {
    description: "Edit text, priority, focus, next, time, noteDate, completion, notes or the full checklist by ID. Use edit_subtask for one item. Supply only changed fields. Completing clears that task’s focus or next and keeps priority. Reopen with completed=false.",
    inputSchema: z.object({
      id: z.string().refine(isValidId, "Invalid task ID."),
      text: text.optional(),
      completed: z.boolean().optional(),
      ...state,
    }).strict(),
    annotations: write,
  }, ({id, ...values}) => result(async () => {
    const today = calendarToday(timeZone);
    const changes = taskChanges(taskFields(values), today);
    return changes ? updateTask(id, changes) : invalid();
  }, true));

  server.registerTool("move_task", {
    description:"Move or reschedule an existing task. Supply its current day or list as from and the new destination. A stale source fails safely.",
    inputSchema:z.object({id:taskId, from:destination.unwrap(), destination:destination.unwrap(), time:state.time}).strict(),
    annotations:write,
  }, ({id,from,destination,time}) => result(async () => {
    const today = calendarToday(timeZone);
    const source = resolveTarget(today,from);
    const target = resolveTarget(today,destination);
    if (!source || !target || !await knownDestination(source)) return invalid();
    return updateTask(id, {destination:target,time}, {source});
  },true));

  server.registerTool("edit_subtask", {
    description:"Update one checklist item by parent task ID and subtask ID. Preserve siblings, order and parent completion.",
    inputSchema:z.object({id:taskId,subtaskId:taskId,done:z.boolean().optional(),
      text:z.string().trim().min(1).max(CHECKLIST_ITEM_MAX_LENGTH).optional()}).strict(),
    annotations:write,
  }, ({id,subtaskId,done,text}) => result(async () => {
    if (done === undefined && text === undefined) return invalid("Provide done or text");
    return updateTask(id, {}, {subtask:{id:subtaskId,done,text}});
  },true));

  server.registerTool("list_unfinished", {
    description:"Find unfinished tasks across 1–93 inclusive calendar days. Excludes headings. Pass nextOffset as offset to continue.",
    inputSchema:z.object(range).strict(), annotations:read,
  }, ({from,to,offset}) => result(() => unfinished(from,to,offset)));

  server.registerTool("task_history", {
    description:"Review task activity by inclusive local dates, newest first. Use action=completed for a recap. Tracks the latest 10,000 events since tracking began. Titles reflect current tasks. Pass nextOffset as offset to continue.",
    inputSchema:z.object({...range,id:taskId.optional(),action:z.enum(["created","edited","completed","reopened","moved","deleted","restored"]).optional()}).strict(),
    annotations:read,
  }, args => result(() => history(args,timeZone)));

  if (process.env.MK_TODO_NOTES_MCP !== "off") {
    server.registerTool("list_note_tasks", {
      description:"Find tasks linked to a daily note via noteDate across days and lists. Pass nextOffset as offset to continue.",
      inputSchema:z.object({date:noteDate,offset}).strict(), annotations:read,
    }, ({date,offset}) => result(() => linkedTasks(date,offset)));
    registerNotes(server, () => formatDateKey(calendarToday(timeZone)));
  }
  return server;
}
