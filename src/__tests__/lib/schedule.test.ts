import { displayTodos, parseTitle, titleChanges } from "@/lib/task-state";
import type { Todo } from "@/lib/types";

const now = new Date(2026, 11, 17, 16);
const lists = [{ name: "Books", destination: "list:a:b" }];
it("consumes independent scheduling commands and protects literal text", () => {
  expect(parseTitle("Call @7PM Sam @tomorrow !2", now)).toEqual({
    text: "Call Sam", time: "19:00", destination: "day:2026-12-18", priority: 2,
  });
  for (const [token, date] of [["@dec16","2027-12-16"],["@fri","2026-12-18"],["@+3","2026-12-20"],["@9/16","2027-09-16"]]) {
    expect(parseTitle("Plan " + token, now)).toEqual({text:"Plan", destination:"day:" + date});
  }
  expect(parseTitle("@books Read", now, lists)).toEqual({ text:"Read", destination:"list:a:b" });
  for (const text of ["Email me@books", "Call @25:00", "Cost ~3", "Meet @someone", "`at @7pm`", "# Do @fri", "[x @fri](url)", "Try ~weekly"]) {
    expect(parseTitle(text, now, lists)).toEqual({ text });
  }
  expect(parseTitle("Visit @12am @16:00",now).time).toBe("16:00");
  expect(parseTitle("Visit @12am",now).time).toBe("00:00");
  expect(parseTitle("Visit @12:35pm",now).time).toBe("12:35");
  const row = {text:"Call", time:"14:00"} as Todo;
  expect(titleChanges(row,"Call office")).toEqual({text:"Call office"});
  expect(titleChanges(row,"Call @off")).toEqual({time:null});
});
it.each([
  ["@16", "16:00"], ["@1630", "16:30"], ["@00", "00:00"], ["@0005", "00:05"],
  ["@9", "09:00"], ["@930", "09:30"], ["@0930", "09:30"], ["@2359", "23:59"],
])("consumes %s as a compact local time", (token, time) => {
  expect(parseTitle(`Call ${token} Sam @fri !2`, now)).toEqual({
    text: "Call Sam", time, destination: "day:2026-12-18", priority: 2,
  });
});

it("preserves malformed compact times and unrelated numeric text", () => {
  for (const text of ["Call @24", "Meet @2400", "Start @1660", "Try @12345", "user@1630", "Cost `@16`"]) {
    expect(parseTitle(text, now)).toEqual({ text });
  }
});

it("places reminders after undated tasks in time order, preserving focus and sections", () => {
  const rows = [{time:"20:00",priority:1},{completed:true},{},{time:"09:00"},{time:"23:00",focused:true},{priority:4}];
  const tasks = rows.map((r,i) => ({ ...r, text: String(i) })) as Todo[];
  expect(displayTodos(tasks).map(t => t.text)).toEqual(["4","5","2","3","0","1"]);
});

it.each(["@tom", "@tomo", "@TOM", "@ToMo", "@tomorrow"])("resolves %s across New Year with time and priority", token => {
  expect(parseTitle(`Call ${token} Sam @9am !2`, new Date(2026, 11, 31, 23, 59))).toEqual({
    text: "Call Sam", destination: "day:2027-01-01", time: "09:00", priority: 2,
  });
});

it.each([
  ["@dec19", "2026-12-19"], ["@DECEMBER19", "2026-12-19"],
  ["@jan5", "2027-01-05"], ["@Jan05", "2027-01-05"],
])("resolves %s to the next matching date", (token, date) => {
  expect(parseTitle("Plan " + token, now)).toEqual({text: "Plan", destination: "day:" + date});
});

it("only consumes complete date shortcuts outside literal text", () => {
  for (const text of ["Ask Tom", "me@tom", "Call @tommy", "Try @tomor", "Try @feb30", "`@tomo`", "# @tom"]) {
    expect(parseTitle(text, now)).toEqual({text});
  }
});

it.each(["@yday", "@YDay", "@yesterday"])("resolves %s across New Year", token => {
  expect(parseTitle("Review " + token, new Date(2027, 0, 1, 0, 1))).toEqual({
    text: "Review", destination: "day:2026-12-31",
  });
});
