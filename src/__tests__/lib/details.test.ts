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
  hasDetails,
  isValidChecklist,
  isValidChecklistText,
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

/** What Upstash's reader does to each hash value: JSON-parse it if it can. */
function upstashRead(stored: string): unknown {
  try {
    return JSON.parse(stored);
  } catch {
    return stored;
  }
}

/** What Upstash's writer does to each hash value: strings and scalars as text, the rest as JSON. */
function upstashWrite(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

describe("isValidNotes", () => {
  it("accepts any string up to the cap, empty included, since empty clears", () => {
    expect(isValidNotes("")).toBe(true);
    expect(isValidNotes("**bold** and a [link](https://x.y)\n- line")).toBe(true);
    expect(isValidNotes("a".repeat(NOTES_MAX_LENGTH))).toBe(true);
  });

  it("rejects non-strings and notes over the cap", () => {
    expect(isValidNotes("a".repeat(NOTES_MAX_LENGTH + 1))).toBe(false);
    expect(isValidNotes(null)).toBe(false);
    expect(isValidNotes(undefined)).toBe(false);
    expect(isValidNotes(42)).toBe(false);
  });
});

describe("isValidChecklistText", () => {
  it("accepts text up to the cap", () => {
    expect(isValidChecklistText("Buy milk")).toBe(true);
    expect(isValidChecklistText("a".repeat(CHECKLIST_ITEM_MAX_LENGTH))).toBe(true);
  });

  it("rejects blank, over-long, or non-string text", () => {
    expect(isValidChecklistText("")).toBe(false);
    expect(isValidChecklistText("   ")).toBe(false);
    expect(isValidChecklistText("a".repeat(CHECKLIST_ITEM_MAX_LENGTH + 1))).toBe(false);
    expect(isValidChecklistText(7)).toBe(false);
  });
});

describe("isValidChecklist", () => {
  it("accepts an empty list, which clears it", () => {
    expect(isValidChecklist([])).toBe(true);
  });

  it("accepts well-formed items up to the cap", () => {
    expect(isValidChecklist([item("a"), item("b", "Two", true)])).toBe(true);
    const full = Array.from({ length: CHECKLIST_MAX_ITEMS }, (_, i) => item(`i${i}`));
    expect(isValidChecklist(full)).toBe(true);
  });

  it("rejects more items than the cap", () => {
    const over = Array.from({ length: CHECKLIST_MAX_ITEMS + 1 }, (_, i) => item(`i${i}`));
    expect(isValidChecklist(over)).toBe(false);
  });

  it("rejects repeated ids", () => {
    expect(isValidChecklist([item("a"), item("a", "again")])).toBe(false);
  });

  it("rejects malformed items", () => {
    expect(isValidChecklist([{ id: "a", text: "x" }])).toBe(false);
    expect(isValidChecklist([{ id: "a", text: "x", done: "yes" }])).toBe(false);
    expect(isValidChecklist([{ id: "has space", text: "x", done: false }])).toBe(false);
    expect(isValidChecklist([{ id: "a", text: " ", done: false }])).toBe(false);
    expect(isValidChecklist([null])).toBe(false);
    expect(isValidChecklist(["a"])).toBe(false);
  });

  it("rejects non-arrays", () => {
    expect(isValidChecklist(null)).toBe(false);
    expect(isValidChecklist("[]")).toBe(false);
    expect(isValidChecklist({ 0: item("a"), length: 1 })).toBe(false);
  });
});

describe("notes storage", () => {
  const tricky = [
    "42",
    "true",
    "null",
    '{"a":1}',
    '{"v":"inner"}',
    "[1,2]",
    '"quoted"',
    "plain\nlines",
    "  padded  ",
  ];

  it("round-trips through Upstash's JSON-parsing reader as the same text", () => {
    for (const notes of tricky) {
      expect(decodeNotes(upstashRead(encodeNotes(notes)))).toBe(notes);
    }
  });

  it("round-trips through a raw reader that parses nothing", () => {
    for (const notes of tricky) expect(decodeNotes(encodeNotes(notes))).toBe(notes);
  });

  it("survives an hgetall → hset → hgetall copy, as undo does", () => {
    for (const notes of tricky) {
      const copied = upstashRead(upstashWrite(upstashRead(encodeNotes(notes))));
      expect(decodeNotes(copied)).toBe(notes);
      expect(decodeNotes(upstashWrite(upstashRead(encodeNotes(notes))))).toBe(notes);
    }
  });

  it("reads plain text stored without an envelope as itself", () => {
    expect(decodeNotes("Buy **milk**")).toBe("Buy **milk**");
    expect(decodeNotes('{"a":1}')).toBe('{"a":1}');
    expect(decodeNotes("[1,2]")).toBe("[1,2]");
    expect(decodeNotes('"quoted"')).toBe('"quoted"');
    expect(decodeNotes("42")).toBe("42");
  });

  it("reads missing, blank, or malformed values as no notes", () => {
    expect(decodeNotes(undefined)).toBeUndefined();
    expect(decodeNotes(null)).toBeUndefined();
    expect(decodeNotes("")).toBeUndefined();
    expect(decodeNotes("  \n ")).toBeUndefined();
    expect(decodeNotes(42)).toBeUndefined();
    expect(decodeNotes(encodeNotes("  \n "))).toBeUndefined();
    expect(decodeNotes({ v: " " })).toBeUndefined();
    expect(decodeNotes({ v: 42 })).toBeUndefined();
    expect(decodeNotes({ notes: "x" })).toBeUndefined();
    expect(decodeNotes(["x"])).toBeUndefined();
  });
});

describe("checklist storage", () => {
  const list = [item("a", "One"), item("b", "Two", true)];

  it("round-trips whether or not the reader has parsed it", () => {
    const stored = encodeChecklist(list);
    expect(decodeChecklist(stored)).toEqual(list);
    expect(decodeChecklist(upstashRead(stored))).toEqual(list);
  });

  it("stores only the item fields", () => {
    const extra: ChecklistItem[] = [Object.assign(item("a"), { stray: 1 })];
    expect(JSON.parse(encodeChecklist(extra))).toEqual([item("a")]);
  });

  it("drops malformed items and repeated ids, keeping the rest in order", () => {
    const raw = [item("a"), { id: "b" }, item("a", "dup"), item("c", "Three", true), 5];
    expect(decodeChecklist(raw)).toEqual([item("a"), item("c", "Three", true)]);
  });

  it("strips unknown fields on read", () => {
    expect(decodeChecklist([{ ...item("a"), stray: 1 }])).toEqual([item("a")]);
  });

  it("reads nothing usable as no checklist", () => {
    expect(decodeChecklist(undefined)).toBeUndefined();
    expect(decodeChecklist(null)).toBeUndefined();
    expect(decodeChecklist([])).toBeUndefined();
    expect(decodeChecklist("[]")).toBeUndefined();
    expect(decodeChecklist("not json")).toBeUndefined();
    expect(decodeChecklist('{"id":"a"}')).toBeUndefined();
    expect(decodeChecklist([{ id: "a" }])).toBeUndefined();
  });
});

describe("hasDetails", () => {
  it("is false for a plain todo", () => {
    expect(hasDetails({})).toBe(false);
    expect(hasDetails({ notes: "  ", checklist: [] })).toBe(false);
  });

  it("is true with notes or a checklist", () => {
    expect(hasDetails({ notes: "x" })).toBe(true);
    expect(hasDetails({ checklist: [item("a")] })).toBe(true);
  });
});

describe("applyDetails", () => {
  const todo = { id: "t", text: "Todo", notes: "Old", checklist: [item("a")] };

  it("replaces only the fields given", () => {
    expect(applyDetails(todo, { notes: "New" })).toEqual({ ...todo, notes: "New" });
    expect(applyDetails(todo, { checklist: [item("b")] })).toEqual({
      ...todo,
      checklist: [item("b")],
    });
    expect(applyDetails(todo, {})).toEqual(todo);
  });

  it("removes blank notes and an empty checklist rather than storing them", () => {
    const cleared = applyDetails(todo, { notes: " \n", checklist: [] });
    expect(cleared).toEqual({ id: "t", text: "Todo" });
    expect("notes" in cleared).toBe(false);
    expect("checklist" in cleared).toBe(false);
  });

  it("takes a checklist edit's output directly", () => {
    const edited = toggleChecklistItem(addChecklistItem(todo.checklist, "b", "Two"), "a");
    expect(applyDetails(todo, { checklist: edited }).checklist).toEqual([
      item("a", "a", true),
      item("b", "Two"),
    ]);
  });

  it("never mutates the todo it was given", () => {
    const before = structuredClone(todo);
    applyDetails(todo, { notes: "", checklist: [] });
    expect(todo).toEqual(before);
  });
});

describe("addChecklistItem", () => {
  it("appends an unchecked, trimmed item", () => {
    expect(addChecklistItem([item("a")], "b", "  Two  ")).toEqual([item("a"), item("b", "Two")]);
  });

  it("returns the same array when it can't add", () => {
    const items = [item("a")];
    expect(addChecklistItem(items, "b", "   ")).toBe(items);
    expect(addChecklistItem(items, "b", "a".repeat(CHECKLIST_ITEM_MAX_LENGTH + 1))).toBe(items);
    expect(addChecklistItem(items, "a", "Dup")).toBe(items);
    expect(addChecklistItem(items, "bad id", "Two")).toBe(items);
    const full = Array.from({ length: CHECKLIST_MAX_ITEMS }, (_, i) => item(`i${i}`));
    expect(addChecklistItem(full, "z", "One more")).toBe(full);
  });

  it("measures length after trimming", () => {
    const padded = ` ${"a".repeat(CHECKLIST_ITEM_MAX_LENGTH)} `;
    expect(addChecklistItem([], "a", padded)).toHaveLength(1);
  });
});

describe("toggleChecklistItem", () => {
  const items = [item("a"), item("b", "b", true)];

  it("flips an item without touching the rest", () => {
    const next = toggleChecklistItem(items, "a");
    expect(next).toEqual([item("a", "a", true), item("b", "b", true)]);
    expect(next[1]).toBe(items[1]);
    expect(toggleChecklistItem(items, "b")[1].done).toBe(false);
  });

  it("sets an explicit state", () => {
    expect(toggleChecklistItem(items, "a", true)[0].done).toBe(true);
  });

  it("returns the same array when nothing changes", () => {
    expect(toggleChecklistItem(items, "a", false)).toBe(items);
    expect(toggleChecklistItem(items, "missing")).toBe(items);
  });
});

describe("renameChecklistItem", () => {
  const items = [item("a", "One"), item("b", "Two")];

  it("retexts an item, trimmed", () => {
    expect(renameChecklistItem(items, "b", " Deux ")).toEqual([item("a", "One"), item("b", "Deux")]);
  });

  it("keeps its done state", () => {
    expect(renameChecklistItem([item("a", "One", true)], "a", "Uno")).toEqual([
      item("a", "Uno", true),
    ]);
  });

  it("returns the same array for blank, over-long, unchanged, or missing", () => {
    expect(renameChecklistItem(items, "a", "  ")).toBe(items);
    expect(renameChecklistItem(items, "a", "a".repeat(CHECKLIST_ITEM_MAX_LENGTH + 1))).toBe(items);
    expect(renameChecklistItem(items, "a", " One ")).toBe(items);
    expect(renameChecklistItem(items, "missing", "Three")).toBe(items);
  });
});

describe("removeChecklistItem", () => {
  it("removes the item", () => {
    expect(removeChecklistItem([item("a"), item("b")], "a")).toEqual([item("b")]);
  });

  it("returns the same array when the item is missing", () => {
    const items = [item("a")];
    expect(removeChecklistItem(items, "missing")).toBe(items);
  });
});

describe("moveChecklistItem", () => {
  const items = [item("a"), item("b"), item("c"), item("d")];

  it("moves an item down or up", () => {
    expect(ids(moveChecklistItem(items, "a", 2))).toEqual(["b", "c", "a", "d"]);
    expect(ids(moveChecklistItem(items, "d", 0))).toEqual(["d", "a", "b", "c"]);
    expect(ids(moveChecklistItem(items, "b", 3))).toEqual(["a", "c", "d", "b"]);
  });

  it("clamps the target into the list", () => {
    expect(ids(moveChecklistItem(items, "b", 99))).toEqual(["a", "c", "d", "b"]);
    expect(ids(moveChecklistItem(items, "c", -5))).toEqual(["c", "a", "b", "d"]);
    expect(ids(moveChecklistItem(items, "d", -1))).toEqual(["d", "a", "b", "c"]);
  });

  it("returns the same array for a missing item, its own place, or no index", () => {
    expect(moveChecklistItem(items, "missing", 0)).toBe(items);
    expect(moveChecklistItem(items, "b", 1)).toBe(items);
    expect(moveChecklistItem(items, "b", NaN)).toBe(items);
  });

  it("leaves the original alone", () => {
    moveChecklistItem(items, "a", 3);
    expect(ids(items)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("checklist progress", () => {
  it("is null without a checklist, so plain rows show nothing", () => {
    expect(checklistProgress(undefined)).toBeNull();
    expect(checklistProgress([])).toBeNull();
  });

  it("counts done items against the total", () => {
    const progress = checklistProgress([item("a", "a", true), item("b"), item("c", "c", true)]);
    expect(progress).toEqual({ done: 2, total: 3 });
    expect(formatProgress(progress!)).toBe("2/3");
    expect(describeProgress(progress!)).toBe("2 of 3 subtasks done");
  });

  it("speaks a single subtask in the singular", () => {
    expect(describeProgress({ done: 0, total: 1 })).toBe("0 of 1 subtask done");
  });
});

describe("readTodo", () => {
  const base = { id: "t1", text: "Trip", completed: false, createdAt: "x", updatedAt: "x" };

  it("decodes details whether the reader parsed them or not", () => {
    const checklist = [item("a", "42")];
    const raw = readTodo({ ...base, notes: encodeNotes("42"), checklist: encodeChecklist(checklist) });
    const parsed = readTodo({ ...base, notes: { v: "42" }, checklist });

    expect(raw).toEqual({ ...base, notes: "42", checklist });
    expect(parsed).toEqual(raw);
  });

  it("keeps the time but omits obsolete fields on older records", () => {
    const task = { ...base, time: "19:00" };
    expect(readTodo({ ...task, repeat: "daily", nextTaskId: "t2", repeatAnchor: 5 })).toEqual(task);
  });

  it("leaves details off when there are none worth showing", () => {
    expect(readTodo(base)).toEqual(base);
    expect(readTodo({ ...base, notes: { v: " " }, checklist: [] })).toEqual(base);
    expect(readTodo({ ...base, notes: null, checklist: "not json" })).toEqual(base);
  });
});

describe("detailsWrites", () => {
  it("encodes the fields it is given, leaving the rest unwritten", () => {
    expect(detailsWrites({ notes: "42" })).toEqual({ set: { notes: '{"v":"42"}' }, remove: [] });
    expect(detailsWrites({ checklist: [item("a")] })).toEqual({
      set: { checklist: encodeChecklist([item("a")]) },
      remove: [],
    });
    expect(detailsWrites({})).toEqual({ set: {}, remove: [] });
  });

  it("removes blank notes and an empty checklist", () => {
    expect(detailsWrites({ notes: " \n", checklist: [] })).toEqual({ set: {}, remove: ["notes", "checklist"] });
  });
});
