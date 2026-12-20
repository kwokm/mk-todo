import { test, expect, type APIRequestContext } from "@playwright/test";
import { localMcp } from "./localMcp";
import type { Todo } from "../src/lib/types";

async function cleanup(request: APIRequestContext, marker: string, days: string[]) {
  for (const day of days) {
    const { todos } = await (await request.get("/api/todos/day/" + day)).json();
    for (const todo of todos as Todo[]) {
      if (todo.text.includes(marker)) {
        const deleted = await request.delete("/api/todos/" + todo.id, {data:{source:"day:" + day}});
        expect(deleted.ok()).toBe(true);
      }
    }
  }
}

test("schedule from the title, edit cleanly, complete, and fold", async ({ page }, info) => {
  const month = info.project.name === "desktop" ? "01" : info.project.name === "tablet" ? "02" : "03";
  const [today, tomorrow, later] = ["12","13","14"].map(d => `2098-${month}-${d}`);
  const marker = crypto.randomUUID().slice(0,6);
  await page.clock.setFixedTime(new Date(today + "T12:00:00"));
  const column = (date: string) => page.locator(`[data-container-id="day:${date}"]`);
  try {
    await page.goto("/");
    await column(today).locator(".empty-line").first().click();
    const input = page.getByLabel("New task");
    await input.fill(`Meet ${marker} @`);
    await page.getByRole("option", { name:/Tomorrow/ }).click();
    await input.pressSequentially("@16 !2");
    const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(today));
    await input.press("Enter");
    const saved = await (await response).json();
    expect(saved).toMatchObject({text:`Meet ${marker}`, priority:2, time:"16:00",destination:"day:"+tomorrow});
    await input.press("Escape");
    await page.getByRole("button",{name:"Next day"}).click();
    const row = column(tomorrow).locator(`[data-todo-id="${saved.id}"]`);
    await expect(row.getByRole("button",{name:"4 PM"})).toBeVisible();
    await row.getByText(saved.text).click();
    const edit = row.getByLabel("Edit task");
    await expect(edit).toHaveValue(saved.text);
    await edit.fill(saved.text + " @1630");
    await edit.press("Enter");
    await expect(row.getByRole("button",{name:"4:30 PM"})).toBeVisible();
    const completion = page.waitForResponse(async r => r.request().method() === "PATCH" &&
      r.url().endsWith(saved.id) && r.request().postDataJSON().completed);
    await row.getByRole("button",{name:"Mark complete",exact:true}).click();
    expect(await (await completion).json()).toMatchObject({completed:true, time:"16:30", priority:2});
    const fold = column(tomorrow).getByRole("button",{name:/1 completed/});
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await expect(row).toBeHidden();
    await fold.click();
    await expect(row).toBeVisible();
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await fold.click();
    await expect(row).toBeHidden();
    const { todos } = await (await page.request.get("/api/todos/day/" + later)).json();
    expect(todos.filter((t: Todo) => t.text === saved.text)).toHaveLength(0);
  } finally {
    await cleanup(page.request,marker,[today,tomorrow,later]);
  }
});

test("agent changes refresh an open page and concurrent completion is logged once", async ({page,baseURL}, info) => {
  test.skip(info.project.name !== "desktop", "Local HTTP integration");
  const call = localMcp(page.request,baseURL);
  const date = "2098-06-21", tomorrow = "2098-06-22", later = "2098-06-23";
  const marker = crypto.randomUUID().slice(0,8);
  await page.clock.install({time:new Date(date+"T12:00:00")});
  try {
    const baseline = page.waitForResponse(r => r.url().endsWith("/api/changes"));
    await page.goto("/");
    await baseline;
    await page.locator(`[data-container-id="day:${date}"] .empty-line`).first().click();
    await expect(page.getByLabel("New task")).toBeFocused();
    const {today} = await call("list_destinations");
    const {tasks:[first,second]} = await call("add_tasks",{tasks:[
      {text:"Bring " + marker,destination:date,noteDate:date,checklist:[{text:"Pass"},{text:"Keys"}]},
      {text:"Other " + marker,destination:date},
    ]});
    const changed = await call("edit_subtask",{id:first.id,subtaskId:first.checklist[0].id,done:true});
    expect(changed.checklist).toMatchObject([{done:true},{done:false}]);
    await call("move_task",{id:second.id,from:date,destination:tomorrow,time:"19:00"});
    await page.clock.fastForward(11000);
    const row = page.locator(`[data-todo-id="${second.id}"]`);
    await expect(row.getByText("7 PM")).toBeVisible();
    await page.locator(`[data-todo-id="${first.id}"]`).getByRole("button",{name:/Open daily note/}).click();
    await expect(page.getByRole("complementary",{name:"Daily notes"})).toBeVisible();
    const completed = await Promise.all([1,2].map(()=>call("edit_task",{id:first.id,completed:true})));
    expect(completed[0]).toMatchObject({completed:true, checklist:[{done:true},{done:false}]});
    expect(completed[1].completedAt).toBe(completed[0].completedAt);
    const {results} = await call("list_unfinished",{from:date,to:later});
    expect(results.filter((t: Todo) => t.text.includes(marker))).toMatchObject([
      {id:second.id, source:"day:"+tomorrow, time:"19:00"},
    ]);
    const activity = await call("task_history",{from:today,to:today,id:first.id,action:"completed"});
    expect(activity.results).toHaveLength(1);
    const linked = await call("list_note_tasks",{date});
    expect(linked.results.some((t:Todo)=>t.id === first.id)).toBe(true);
  } finally {
    await cleanup(page.request,marker,[date,tomorrow,later]);
  }
});

test("date shortcuts save on Enter or blur without picking a suggestion", async ({ page }, info) => {
  const year = { desktop: "2094", tablet: "2095", mobile: "2096" }[info.project.name]!;
  const today = year + "-12-15";
  const marker = crypto.randomUUID().slice(0, 8);
  const dates = [
    ["@tom", year + "-12-16"], ["@ToMo", year + "-12-16"],
    ["@yday", year + "-12-14"], ["@Dec19", year + "-12-19"],
  ];
  await page.clock.setFixedTime(new Date(today + "T12:00:00"));
  try {
    await page.goto("/");
    const column = page.locator(`[data-container-id="day:${today}"]`);
    await column.locator(".empty-line").first().click();
    const input = page.getByLabel("New task");
    await input.fill("Plan @");
    await expect(page.getByRole("option", {name:/Yesterday/})).toBeVisible();
    for (const [shortcut, date] of dates) {
      const title = "Plan " + marker;
      await input.fill(title + " ");
      await input.pressSequentially(shortcut);
      const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(today));
      if (shortcut === "@Dec19") await input.blur();
      else await input.press("Enter");
      expect(await (await response).json()).toMatchObject({text:title, destination:"day:" + date});
    }
  } finally {
    await cleanup(page.request, marker, [...new Set([today, ...dates.map(([, date]) => date)])]);
  }
});
