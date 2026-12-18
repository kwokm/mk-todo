"use client";

import { useMutation, useQueryClient, type QueryClient, type MutationOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  addChecklistItem,
  applyDetails,
  isValidNotes,
  moveChecklistItem,
  removeChecklistItem,
  renameChecklistItem,
  toggleChecklistItem,
  type DetailsPatch,
  type TodoDetails,
} from "@/lib/details";
import { invalidateTodos, sourceToQueryKey } from "@/hooks/useTodos";
import type { ChecklistItem, DayTodosResponse, ListTodosResponse, Todo } from "@/lib/types";

/**
 * One edit to a todo's details. Each names its outcome rather than a
 * direction (`toggle` carries `done`), so replaying it gives the same result.
 * A new subtask's id comes from the caller: `generateId()`.
 */
export type DetailsOp =
  | { type: "notes"; notes: string }
  | { type: "add"; itemId: string; text: string; after?: string }
  | { type: "toggle"; itemId: string; done: boolean }
  | { type: "rename"; itemId: string; text: string }
  | { type: "remove"; itemId: string }
  | { type: "move"; itemId: string; toIndex: number };

export type UpdateDetailsArgs = {
  /** Where the todo lives, for the refetch once its edits land. */
  source: string;
  op: DetailsOp;
};

function editChecklist(items: readonly ChecklistItem[], op: DetailsOp): readonly ChecklistItem[] {
  switch (op.type) {
    case "add": {
      const next = addChecklistItem(items, op.itemId, op.text);
      const after = items.findIndex(item => item.id === op.after);
      return next === items || after < 0 ? next : moveChecklistItem(next, op.itemId, after + 1);
    }
    case "toggle":
      return toggleChecklistItem(items, op.itemId, op.done);
    case "rename":
      return renameChecklistItem(items, op.itemId, op.text);
    case "remove":
      return removeChecklistItem(items, op.itemId);
    case "move":
      return moveChecklistItem(items, op.itemId, op.toIndex);
    default:
      return items;
  }
}

/**
 * What `op` changes on `details`, naming only the field it touches, or null
 * when it changes nothing: an edit to a missing subtask, blank or overlong
 * text, notes as they already are.
 */
export function detailsPatch(details: TodoDetails, op: DetailsOp): DetailsPatch | null {
  if (op.type === "notes") {
    if (!isValidNotes(op.notes)) return null;
    const wanted = op.notes.trim() ? op.notes : "";
    return (details.notes ?? "") === wanted ? null : { notes: op.notes };
  }
  const items = details.checklist ?? [];
  const next = editChecklist(items, op);
  return next === items ? null : { checklist: next };
}

const pickDetails = ({ notes, checklist }: TodoDetails): TodoDetails => ({
  ...(notes !== undefined && { notes }),
  ...(checklist !== undefined && { checklist }),
});

function applyOp(details: TodoDetails, op: DetailsOp): TodoDetails {
  const patch = detailsPatch(details, op);
  return patch ? pickDetails(applyDetails(details, patch)) : details;
}

/**
 * A todo's details edits in flight. `confirmed` is what the server holds as
 * of the last answer; the todo shows it with every pending op replayed on
 * top, so a failed op drops out without taking later ones with it, and a
 * refetch can't lose an op that hasn't landed.
 */
type Ledger = {
  confirmed: TodoDetails;
  pending: { args: UpdateDetailsArgs }[];
};

const ledgers = new WeakMap<QueryClient, Map<string, Ledger>>();

function ledgersOf(queryClient: QueryClient): Map<string, Ledger> {
  let map = ledgers.get(queryClient);
  if (!map) ledgers.set(queryClient, (map = new Map()));
  return map;
}

const project = ({ confirmed, pending }: Ledger): TodoDetails =>
  pending.reduce((details, { args }) => applyOp(details, args.op), confirmed);

type TodosCache = DayTodosResponse | ListTodosResponse;
const TODO_CACHES = new Set(["dayTodos", "listTodos", "rollover"]);

/** Show `details` on todo `id` wherever it is cached, leaving its other fields alone. */
function showDetails(queryClient: QueryClient, id: string, details: TodoDetails) {
  const patch = { notes: details.notes ?? "", checklist: details.checklist ?? [] };
  queryClient.setQueriesData<TodosCache>(
    { predicate: ({ queryKey: [kind] }) => TODO_CACHES.has(kind as string) },
    (old) =>
      // Undefined skips the write, so caches without the todo hear nothing.
      old?.todos.some((t) => t.id === id)
        ? { ...old, todos: old.todos.map((t) => (t.id === id ? applyDetails(t, patch) : t)) }
        : undefined
  );
}

/** Take a settled op off the ledger and show what remains. */
function settle(queryClient: QueryClient, id: string, ledger: Ledger, args: UpdateDetailsArgs) {
  ledger.pending = ledger.pending.filter((entry) => entry.args !== args);
  showDetails(queryClient, id, project(ledger));
}

/**
 * Edit todo `id`'s notes and checklist. Each edit shows at once; edits to
 * one todo reach the server one at a time, in order, each sending only the
 * field it touches, computed from what the server last answered. So a
 * failed edit rolls back alone, an edit depending on it (ticking a subtask
 * whose add failed) is dropped, and overlapping edits never overwrite one
 * another. The todo's caches are refetched once its last edit settles.
 *
 * A todo still holding its `temp-` id, or not cached under its source,
 * has nothing to edit yet: the edit is ignored, with no request. So is an
 * edit that changes nothing while none are saving.
 */
export function useUpdateDetails(id: string) {
  return useMutation(detailsMutation(useQueryClient(), id));
}

// Use the same per-task queue for edits made before the POST returns.
// The editor can close while the task is being created.
export function editWhileCreating(client: QueryClient, tempId: string, saved: Promise<Todo>, args: UpdateDetailsArgs) {
  const current = client.getQueryData<TodosCache>(sourceToQueryKey(args.source))?.todos.find(t => t.id === tempId);
  if (current) showDetails(client, tempId, applyOp(current, args.op));
  void saved.then(task => client.getMutationCache().build(client, detailsMutation(client, task.id)).execute(args))
    .catch(() => { /* The create and edit mutations already report failures. */ });
}

function detailsMutation(queryClient: QueryClient, id: string): MutationOptions<Todo | null, Error, UpdateDetailsArgs, Ledger | undefined> {
  const map = ledgersOf(queryClient);
  return {
    scope: { id: `details:${id}` },
    mutationFn: async (args) => {
      const ledger = map.get(id);
      if (!ledger?.pending.some((entry) => entry.args === args)) return null;
      const patch = detailsPatch(ledger.confirmed, args.op);
      if (!patch) return null;
      const res = await fetch(`/api/todos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("Failed to save details");
      const todo: Todo = await res.json();
      // Set before the next edit in the scope starts, which computes from it.
      ledger.confirmed = pickDetails(todo);
      return todo;
    },
    onMutate: async (args) => {
      if (id.startsWith("temp-")) return undefined;
      const queryKey = sourceToQueryKey(args.source);
      // Claim before awaiting, so an edit made meanwhile joins this ledger.
      let ledger = map.get(id);
      if (!ledger) {
        const todo = queryClient.getQueryData<TodosCache>(queryKey)?.todos.find((t) => t.id === id);
        if (!todo) return undefined;
        const confirmed = pickDetails(todo);
        // Nothing saving and nothing to change, as when a field blurs unedited:
        // leave the caches and any refetch alone.
        if (!detailsPatch(confirmed, args.op)) return undefined;
        ledger = { confirmed, pending: [] };
        map.set(id, ledger);
      }
      ledger.pending.push({ args });
      await queryClient.cancelQueries({ queryKey });
      showDetails(queryClient, id, project(ledger));
      return ledger;
    },
    onSuccess: (_todo, args, ledger) => {
      if (ledger) settle(queryClient, id, ledger, args);
    },
    onError: (_err, args, ledger) => {
      if (!ledger) return;
      const newer = ledger.pending.slice(ledger.pending.findIndex((entry) => entry.args === args) + 1);
      settle(queryClient, id, ledger, args);
      if (args.op.type !== "notes") toast.error("Failed to update checklist");
      // Newer notes replace these whole, so their own outcome is the one to report,
      // unless they're too long to send and will be dropped unsaved.
      else if (!newer.some(({ args: { op } }) => op.type === "notes" && isValidNotes(op.notes)))
        toast.error("Failed to save notes");
    },
    onSettled: (_todo, _err, args, ledger) => {
      if (!ledger || ledger.pending.length) return;
      if (map.get(id) === ledger) map.delete(id);
      invalidateTodos(queryClient, sourceToQueryKey(args.source));
    },
  };
}
