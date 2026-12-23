import {
  addChecklistItem,
  applyDetails,
  CHECKLIST_ITEM_MAX_LENGTH,
  CHECKLIST_MAX_ITEMS,
  checklistProgress,
  decodeChecklist,
  decodeNotes,
  describeProgress,
  detailsWrites,
  encodeChecklist,
  encodeNotes,
  formatProgress,
  isValidChecklist,
  isValidNotes,
  moveChecklistItem,
  NOTES_MAX_LENGTH,
  readTodo,
  removeChecklistItem,
  renameChecklistItem,
  toggleChecklistItem,
} from "@/lib/details";
import type { ChecklistItem } from "@/lib/types";

const item = (id: string, text = id, done = false): ChecklistItem => ({ id, text, done });
const ids = (items: readonly ChecklistItem[]) => items.map((i) => i.id);

function upstashRead(stored: string): unknown {
  try {
    return JSON.parse(stored);
  } catch {
    return stored;
  }
}

function upstashWrite(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

describe("details validation", () => {
  it("validates notes and checklist caps, ids, and shapes", () => {
    expect(isValidNotes("")).toBe(true);
    expect(isValidNotes("a".repeat(NOTES_MAX_LENGTH + 1))).toBe(false);
    expect(isValidNotes(42)).toBe(false);

    expect(isValidChecklist([])).toBe(true);
    expect(isValidChecklist([item("a"), item("b", "Two", true)])).toBe(true);
    expect(isValidChecklist(Array.from({ length: CHECKLIST_MAX_ITEMS + 1 }, (_, i) => item(`i${i}`)))).toBe(false);
    expect(isValidChecklist([item("a"), item("a", "dup")])).toBe(false);
    expect(isValidChecklist([{ id: "has space", text: "x", done: false }])).toBe(false);
    expect(isValidChecklist("[]")).toBe(false);
  });
});

describe("Upstash storage encoding", () => {
  const tricky = ["42", "true", "null", '{"a":1}', '{"v":"inner"}', "[1,2]", '"quoted"', "plain\nlines", "  padded  "];

  it("round-trips notes through JSON-parsing, raw, and undo copy paths", () => {
    for (const notes of tricky) {
      expect(decodeNotes(encodeNotes(notes))).toBe(notes);
      expect(decodeNotes(upstashRead(encodeNotes(notes)))).toBe(notes);
      expect(decodeNotes(upstashRead(upstashWrite(upstashRead(encodeNotes(notes)))))).toBe(notes);
    }
    expect(decodeNotes("Buy **milk**")).toBe("Buy **milk**");
    expect(decodeNotes("  \n ")).toBeUndefined();
    expect(decodeNotes({ v: 42 })).toBeUndefined();
  });

  it("round-trips checklists and drops malformed or duplicate entries", () => {
    const list = [item("a", "One"), item("b", "Two", true)];
    const stored = encodeChecklist(list);
    expect(decodeChecklist(stored)).toEqual(list);
    expect(decodeChecklist(upstashRead(stored))).toEqual(list);
    expect(decodeChecklist([item("a"), { id: "b" }, item("a", "dup"), item("c", "Three", true)])).toEqual([
      item("a"),
      item("c", "Three", true),
    ]);
    expect(decodeChecklist("not json")).toBeUndefined();
  });

  it("decodes todos in readTodo and encodes/clears fields in detailsWrites", () => {
    const base = { id: "t1", text: "Trip", completed: false, createdAt: "x", updatedAt: "x" };
    const checklist = [item("a", "42")];
    expect(readTodo({ ...base, notes: encodeNotes("42"), checklist: encodeChecklist(checklist) })).toEqual({
      ...base,
      notes: "42",
      checklist,
    });
    expect(readTodo({ ...base, time: "19:00", repeat: "daily", nextTaskId: "t2" })).toEqual({
      ...base,
      time: "19:00",
    });
    expect(detailsWrites({ notes: "42" })).toEqual({ set: { notes: '{"v":"42"}' }, remove: [] });
    expect(detailsWrites({ notes: " \n", checklist: [] })).toEqual({ set: {}, remove: ["notes", "checklist"] });
  });
});

describe("details mutations & progress", () => {
  it("applies partial patches and strips blank notes or empty checklists", () => {
    const todo = { id: "t", text: "Todo", notes: "Old", checklist: [item("a")] };
    expect(applyDetails(todo, { notes: "New" })).toEqual({ ...todo, notes: "New" });
    const cleared = applyDetails(todo, { notes: " \n", checklist: [] });
    expect(cleared).toEqual({ id: "t", text: "Todo" });
    expect("notes" in cleared).toBe(false);
    expect("checklist" in cleared).toBe(false);
  });

  it("supports add, toggle, rename, remove, and clamped move without mutating", () => {
    const base = [item("a", "One"), item("b", "Two")];
    const added = addChecklistItem(base, "c", "  Three  ");
    expect(added).toEqual([...base, item("c", "Three")]);
    expect(addChecklistItem(base, "a", "Dup")).toBe(base);
    expect(addChecklistItem(base, "z", "a".repeat(CHECKLIST_ITEM_MAX_LENGTH + 1))).toBe(base);

    expect(toggleChecklistItem(added, "a")[0].done).toBe(true);
    expect(renameChecklistItem(added, "b", " Deux ")[1].text).toBe("Deux");
    expect(ids(removeChecklistItem(added, "b"))).toEqual(["a", "c"]);
    expect(ids(moveChecklistItem(added, "c", 0))).toEqual(["c", "a", "b"]);
    expect(ids(moveChecklistItem(added, "a", 99))).toEqual(["b", "c", "a"]);
    expect(moveChecklistItem(added, "b", NaN)).toBe(added);
  });

  it("formats checklist progress", () => {
    expect(checklistProgress([])).toBeNull();
    const p = checklistProgress([item("a", "a", true), item("b")])!;
    expect(formatProgress(p)).toBe("1/2");
    expect(describeProgress(p)).toBe("1 of 2 subtasks done");
    expect(describeProgress({ done: 0, total: 1 })).toBe("0 of 1 subtask done");
  });
});
