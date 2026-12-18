import { describe, expect, it } from "vitest";
import { displayTodos, editTitle, parseTitle, titleChanges } from "@/lib/task-state";
import type { Todo } from "@/lib/types";

const task = (text: string, extra: Partial<Todo> = {}): Todo => ({
  id: text, text, completed: false, createdAt: "", updatedAt: "", ...extra,
});

describe("task title shortcuts", () => {
  it("uses the last priority, puts it first when editing and supports removing either marker", () => {
    const parsed = parseTitle("Email !2 the team !now !1");
    expect(parsed).toEqual({ text: "Email the team", focused: true, priority: 1 });
    const row = task(parsed.text, parsed);
    expect(editTitle(row)).toBe("!1 !now Email the team");
    expect(titleChanges(row, "!1 Email the team")).toEqual({ focused: false });
    expect(titleChanges(row, "Email the team !now")).toEqual({ priority: null });
    expect(titleChanges(row, "!1 !now Updated")).toEqual({ text: "Updated" });
  });

  it.each(["# Project !1", "Some!1", "x !10", "https://site/!1", "`code !2 sample`", "Plan !nowhere", "[test !1 here](url)"])("keeps %s literal", (text) => {
    expect(parseTitle(text)).toEqual({ text });
  });

  it("keeps unrelated spacing and inline Markdown", () => {
    expect(parseTitle(" !3 Plan  **this** !now ")).toEqual({ text: "Plan  **this**", focused: true, priority: 3 });
  });
});

it("lifts only focus across headings and preserves manual order within priorities", () => {
  const rows = [task("A"), task("B", { priority: 2 }), task("# Home"), task("C", { priority: 3, focused: true }),
    task("D"), task("E", { priority: 1 }), task("F", { priority: 1 })];
  expect(displayTodos(rows).map(t => t.id)).toEqual(["C", "B", "A", "# Home", "E", "F", "D"]);
  rows[3].focused = false;
  expect(displayTodos(rows).map(t => t.id)).toEqual(["B", "A", "# Home", "E", "F", "C", "D"]);
  expect(rows.map(t => t.id)).toEqual(["A", "B", "# Home", "C", "D", "E", "F"]);
});

it("leaves legacy titles containing shortcuts alone until the title changes", () => {
  const legacy = task("Ticket !1");
  expect(titleChanges(legacy, editTitle(legacy))).toEqual({});
});

it("orders all five priorities ahead of unmarked tasks and leaves !6 literal", () => {
  const rows = ["Plain", "Five !5", "!3 Three", "Four !4", "Two !2", "One !1"]
    .map(title => task(title, parseTitle(title)));
  expect(displayTodos(rows).map(editTitle)).toEqual([
    "!1 One", "!2 Two", "!3 Three", "!4 Four", "!5 Five", "Plain",
  ]);
  expect(parseTitle("Title !6")).toEqual({text: "Title !6"});
});

it("keeps completed day tasks below open tasks in their own section, newest check first", () => {
  const rows = [
    task("Old", { completed: true, priority: 1, completedAt: "2026-12-17T10:00:00Z", updatedAt: "2026-12-17T14:00:00Z" }),
    task("Open"), task("Legacy", { completed: true }),
    task("Recent", { completed: true, completedAt: "2026-12-17T11:00:00Z" }),
    task("Urgent", { priority: 2 }), task("# Home"),
    task("Done", { completed: true, priority: 1 }), task("Later"),
  ];
  const order = (source: string) => displayTodos(rows, source).map(t => t.id);
  expect(order("day:2026-12-17")).toEqual(["Urgent", "Open", "Recent", "Old", "Legacy", "# Home", "Later", "Done"]);
  expect(order("list:tab:list")).toEqual(["Old", "Urgent", "Open", "Legacy", "Recent", "# Home", "Done", "Later"]);
  rows[0].completed = false;
  expect(order("day:2026-12-17").slice(0, 3)).toEqual(["Old", "Urgent", "Open"]);
});
