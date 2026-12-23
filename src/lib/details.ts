import type { ChecklistItem, Todo } from "@/lib/types";
import { isValidId } from "@/lib/validation";

/**
 * A todo's details: optional markdown notes and a checklist of subtasks.
 * Both are absent on a plain todo, so the notebook line stays clean; empty
 * notes or an empty checklist mean "none", never a stored blank.
 */
export type TodoDetails = Pick<Todo, "notes" | "checklist">;

export const NOTES_MAX_LENGTH = 5000;
export const CHECKLIST_MAX_ITEMS = 50;
export const CHECKLIST_ITEM_MAX_LENGTH = 200;

/** Notes as a client sends them. Empty is allowed: it clears them. */
export function isValidNotes(value: unknown): value is string {
  return typeof value === "string" && value.length <= NOTES_MAX_LENGTH;
}

/** A subtask's text: not blank, within the cap. */
export function isValidChecklistText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= CHECKLIST_ITEM_MAX_LENGTH
  );
}

function isChecklistItem(value: unknown): value is ChecklistItem {
  if (typeof value !== "object" || value === null) return false;
  const { id, text, done } = value as Record<string, unknown>;
  return (
    typeof id === "string" &&
    isValidId(id) &&
    isValidChecklistText(text) &&
    typeof done === "boolean"
  );
}

/** A whole checklist as a client sends it: valid items with unique ids, up to the cap. Empty clears it. */
export function isValidChecklist(value: unknown): value is ChecklistItem[] {
  if (!Array.isArray(value) || value.length > CHECKLIST_MAX_ITEMS) return false;
  if (!value.every(isChecklistItem)) return false;
  return new Set(value.map((item: ChecklistItem) => item.id)).size === value.length;
}

const pick = ({ id, text, done }: ChecklistItem): ChecklistItem => ({ id, text, done });

/**
 * Notes are stored in a JSON object envelope, `{"v":notes}`. Upstash
 * JSON-parses each hash value it reads and JSON-stringifies each object it
 * writes, so the envelope comes back as the same text whether read raw,
 * read parsed, or copied hash to hash (`hgetall` → `hset`, as undo does):
 * notes reading `42` or `{"a":1}` stay text throughout.
 */
export function encodeNotes(notes: string): string {
  return JSON.stringify({ v: notes });
}

function unwrapNotes(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return (value as Record<string, unknown>).v;
}

/**
 * Notes from a todo hash, whether Upstash has parsed the envelope or not;
 * a string that isn't an envelope reads as plain text. Undefined when there
 * are none worth showing.
 */
export function decodeNotes(raw: unknown): string | undefined {
  let notes = unwrapNotes(raw);
  if (typeof raw === "string") {
    notes = raw;
    try {
      notes = unwrapNotes(JSON.parse(raw)) ?? raw;
    } catch {}
  }
  return typeof notes === "string" && notes.trim() ? notes : undefined;
}

/** A checklist as stored on a todo hash: only the item fields, in order. */
export function encodeChecklist(items: readonly ChecklistItem[]): string {
  return JSON.stringify(items.map(pick));
}

/**
 * A checklist from a todo hash, whether Upstash has already parsed it or not.
 * Reads tolerantly: malformed items and repeated ids are dropped rather than
 * failing the whole todo. Undefined when nothing usable remains.
 */
export function decodeChecklist(raw: unknown): ChecklistItem[] | undefined {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const items = value.filter((item): item is ChecklistItem => {
    if (!isChecklistItem(item) || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return items.length ? items.map(pick) : undefined;
}

/**
 * A todo as read from its hash, with its details decoded. Notes and a
 * checklist appear only when there is something to show, so a client never
 * sees the stored envelope, a blank, or a malformed value.
 */
export function readTodo(raw: Record<string, unknown>): Todo {
  // Older hashes may contain fields that are no longer part of the task API.
  const fields: Record<string, unknown> = {};
  for (const key of ["id", "text", "completed", "completedAt", "createdAt", "updatedAt",
    "time", "noteDate", "priority", "focused", "next", "destination"]) {
    if (key in raw) fields[key] = raw[key];
  }
  const notes = decodeNotes(raw.notes);
  const checklist = decodeChecklist(raw.checklist);
  return {
    ...(fields as unknown as Todo),
    ...(notes && { notes }),
    ...(checklist && { checklist }),
  };
}

/** The hash writes a details change makes: fields to set, encoded, and fields to remove. */
export interface DetailsWrites {
  set: Partial<Record<"notes" | "checklist", string>>;
  remove: ("notes" | "checklist")[];
}

/** What storing `patch` on a todo hash writes. Blank notes or an empty checklist remove the field. */
export function detailsWrites(patch: DetailsPatch): DetailsWrites {
  const writes: DetailsWrites = { set: {}, remove: [] };
  if (patch.notes !== undefined) {
    if (patch.notes.trim()) writes.set.notes = encodeNotes(patch.notes);
    else writes.remove.push("notes");
  }
  if (patch.checklist !== undefined) {
    if (patch.checklist.length) writes.set.checklist = encodeChecklist(patch.checklist);
    else writes.remove.push("checklist");
  }
  return writes;
}

/** Whether a todo has anything to expand. */
export function hasDetails(todo: TodoDetails): boolean {
  return Boolean(todo.notes?.trim()) || Boolean(todo.checklist?.length);
}

/** A details change: each field given replaces the todo's; blank notes or an empty checklist remove it. */
export interface DetailsPatch {
  notes?: string;
  checklist?: readonly ChecklistItem[];
}

/** Apply a details change to a todo, leaving the fields it doesn't name alone. */
export function applyDetails<T extends TodoDetails>(todo: T, patch: DetailsPatch): T {
  const next = { ...todo };
  if (patch.notes !== undefined) {
    if (patch.notes.trim()) next.notes = patch.notes;
    else delete next.notes;
  }
  if (patch.checklist !== undefined) {
    if (patch.checklist.length) next.checklist = patch.checklist.map(pick);
    else delete next.checklist;
  }
  return next;
}

/*
 * Checklist edits. Each returns a new array, or the very same one when the
 * edit changes nothing, so callers can skip no-op writes by identity.
 */

/** Append a subtask. Unchanged if the text is blank or too long, the id is taken, or the list is full. */
export function addChecklistItem(
  items: readonly ChecklistItem[],
  id: string,
  text: string
): readonly ChecklistItem[] {
  const trimmed = text.trim();
  if (!isValidId(id) || !isValidChecklistText(trimmed)) return items;
  if (items.length >= CHECKLIST_MAX_ITEMS || items.some((item) => item.id === id)) return items;
  return [...items, { id, text: trimmed, done: false }];
}

/** Check or uncheck a subtask; flips it when `done` isn't given. */
export function toggleChecklistItem(
  items: readonly ChecklistItem[],
  id: string,
  done?: boolean
): readonly ChecklistItem[] {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return items;
  const next = done ?? !items[index].done;
  if (next === items[index].done) return items;
  return items.map((item, i) => (i === index ? { ...item, done: next } : item));
}

/** Retext a subtask. Unchanged if the text is blank, too long, or the same. */
export function renameChecklistItem(
  items: readonly ChecklistItem[],
  id: string,
  text: string
): readonly ChecklistItem[] {
  const trimmed = text.trim();
  const index = items.findIndex((item) => item.id === id);
  if (index === -1 || !isValidChecklistText(trimmed) || items[index].text === trimmed) {
    return items;
  }
  return items.map((item, i) => (i === index ? { ...item, text: trimmed } : item));
}

export function removeChecklistItem(
  items: readonly ChecklistItem[],
  id: string
): readonly ChecklistItem[] {
  return items.some((item) => item.id === id) ? items.filter((item) => item.id !== id) : items;
}

/** Move a subtask to `toIndex`, clamped to the list. */
export function moveChecklistItem(
  items: readonly ChecklistItem[],
  id: string,
  toIndex: number
): readonly ChecklistItem[] {
  const from = items.findIndex((item) => item.id === id);
  if (from === -1 || Number.isNaN(toIndex)) return items;
  const to = Math.min(Math.max(Math.trunc(toIndex), 0), items.length - 1);
  if (to === from) return items;
  const next = items.filter((_, i) => i !== from);
  next.splice(to, 0, items[from]);
  return next;
}

export interface ChecklistProgress {
  done: number;
  total: number;
}

/** How far through its checklist a todo is, or null when it has none. */
export function checklistProgress(
  items: readonly ChecklistItem[] | undefined
): ChecklistProgress | null {
  if (!items?.length) return null;
  return { done: items.filter((item) => item.done).length, total: items.length };
}

/** The quiet count shown on a row: `2/5`. */
export function formatProgress({ done, total }: ChecklistProgress): string {
  return `${done}/${total}`;
}

/** The same count, spoken: "2 of 5 subtasks done". */
export function describeProgress({ done, total }: ChecklistProgress): string {
  return `${done} of ${total} ${total === 1 ? "subtask" : "subtasks"} done`;
}
