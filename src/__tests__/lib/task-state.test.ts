import { describe, expect, it } from "vitest";
import { applyOptions, displayTodos, parseTitle, titleChanges } from "@/lib/task-state";
import type { Todo } from "@/lib/types";

const task = (text: string, extra: Partial<Todo> = {}): Todo => ({
  id: text, text, completed: false, createdAt: "", updatedAt: "", ...extra,
});

describe("task title shortcuts", () => {
  it("consumes commands once and preserves state on ordinary edits", () => {
    const parsed = parseTitle("Email !2 the team !now !1");
    expect(parsed).toEqual({ text: "Email the team", focused: true, priority: 1 });
    const row = task(parsed.text, parsed);
    expect(row.text).toBe("Email the team");
    expect(titleChanges(row, "Email !2 the team")).toEqual({ priority: 2 });
    expect(titleChanges(row, "Email the team !0")).toEqual({ priority: null });
    expect(titleChanges(row, "Updated")).toEqual({ text: "Updated" });
  });

  it.each(["# Project !1", "Some!1", "x !10", "https://site/!1", "`code !2 sample`", "Plan !nowhere", "[test !1 here](url)"])("keeps %s literal", (text) => {
    expect(parseTitle(text)).toEqual({ text });
  });

  it("keeps unrelated spacing and inline Markdown", () => {
    expect(parseTitle(" !3 Plan  **this** !now ")).toEqual({ text: "Plan  **this**", focused: true, priority: 3 });
  });
});

it("lifts focus across headings and preserves manual order within priorities", () => {
  const rows = [task("A"), task("B", { priority: 2 }), task("# Home"), task("C", { priority: 3, focused: true }),
    task("D"), task("E", { priority: 1 }), task("F", { priority: 1 })];
  expect(displayTodos(rows).map(t => t.id)).toEqual(["C", "B", "A", "# Home", "E", "F", "D"]);
  rows[3].focused = false;
  expect(displayTodos(rows).map(t => t.id)).toEqual(["B", "A", "# Home", "E", "F", "C", "D"]);
  expect(rows.map(t => t.id)).toEqual(["A", "B", "# Home", "C", "D", "E", "F"]);
});

it("leaves legacy titles containing shortcuts alone until the title changes", () => {
  const legacy = task("Ticket !1");
  expect(titleChanges(legacy, legacy.text)).toEqual({});
});

it("orders all priorities ahead of unmarked tasks and leaves !6 literal", () => {
  const rows = ["Plain", "Five !5", "!3 Three", "Make pasta !fun", "Four !4", "Two !2", "One !1"]
    .map(title => task(title, parseTitle(title)));
  expect(displayTodos(rows).map(t => t.text)).toEqual([
    "One", "Two", "Make pasta", "Three", "Four", "Five", "Plain",
  ]);
  expect(parseTitle("Title !6")).toEqual({text: "Title !6"});
});

it("keeps completed tasks below open tasks in their own section, newest check first", () => {
  const rows = [
    task("Old", { completed: true, priority: 1, completedAt: "2026-12-17T10:00:00Z", updatedAt: "2026-12-17T14:00:00Z" }),
    task("Open"), task("Legacy", { completed: true }),
    task("Recent", { completed: true, completedAt: "2026-12-17T11:00:00Z" }),
    task("Urgent", { priority: 2 }), task("# Home"),
    task("Done", { completed: true, priority: 1 }), task("Later"),
  ];
  const order = () => displayTodos(rows).map(t => t.id);
  expect(order()).toEqual(["Urgent", "Open", "Recent", "Old", "Legacy", "# Home", "Later", "Done"]);
  expect(rows.map(t => t.id)).toEqual(["Old", "Open", "Legacy", "Recent", "Urgent", "# Home", "Done", "Later"]);
  rows[0].completed = false;
  expect(order().slice(0, 3)).toEqual(["Old", "Urgent", "Open"]);
});

it("treats !fun as a replaceable priority independent of focus", () => {
  const parsed = parseTitle("!2 Make !FUN pasta !now");
  expect(parsed).toEqual({ text: "Make pasta", priority: "fun", focused: true });
  const row = task(parsed.text, parsed);
  expect(titleChanges(row, "Make ravioli")).toEqual({ text: "Make ravioli" });
  expect(titleChanges(row, "Make pasta !fun !4")).toEqual({ priority: 4 });
  expect(titleChanges(row, "Make pasta !0")).toEqual({ priority: null });
  for (const text of ["# Ideas !fun", "So!fun", "Try !funny", "`!fun`", "[try !fun](url)", "![try !fun here](url)"]) {
    expect(parseTitle(text)).toEqual({ text });
  }
});

it("takes the last now or next marker without changing priority", () => {
  expect(parseTitle("Send !now the draft !NEXT !fun")).toEqual({text:"Send the draft", next:true, priority:"fun"});
  expect(parseTitle("Send !next the draft !now")).toEqual({text:"Send the draft", focused:true});
  for (const text of ["# Ideas !next", "Try !nextdoor", "`!next`", "[read !next](url)"]) {
    expect(parseTitle(text)).toEqual({text});
  }
});

it("lets the mobile picker override a typed pin while keeping priority", () => {
  expect(applyOptions(parseTitle("Cook !fun !now"), {next:true})).toEqual({
    text:"Cook", priority:"fun", focused:false, next:true,
  });
  expect(applyOptions(parseTitle("Cook !next"), {focused:true})).toEqual({
    text:"Cook", focused:true, next:false,
  });
});

it("pins next below now across sections, including timed tasks, in either saved order", () => {
  const now = task("Now", {focused:true});
  const upcoming = task("Next", {next:true, priority:5, time:"22:00"});
  const urgent = task("Urgent", {priority:1});
  const heading = task("# Home");
  for (const pins of [[now, upcoming], [upcoming, now]]) {
    expect(displayTodos([urgent, heading, ...pins])).toEqual([now, upcoming, urgent, heading]);
  }
  now.completed = true;
  expect(displayTodos([urgent, heading, upcoming, now])).toEqual([upcoming, urgent, heading, now]);
  expect(upcoming.focused).toBeFalsy();
  upcoming.completed = true;
  expect(displayTodos([urgent, heading, upcoming, now])).toEqual([urgent, heading, upcoming, now]);
});
