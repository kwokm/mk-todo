import { localMcp } from "./localMcp";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { revealActions } from "./revealActions";

async function clean(request: APIRequestContext, date: string, marker: string) {
  const path = `/api/todos/day/${date}`;
  const { todos } = await (await request.get(path)).json();
  for (const task of todos) {
    if (!task.text.includes(marker)) continue;
    const deleted = await request.delete(`/api/todos/${task.id}`, { data: { source: `day:${date}` } });
    expect(deleted.ok()).toBe(true);
  }
}

test("inline shortcuts, priority choices, clean title editing and clearing", async ({ page }, info) => {
  const date = {desktop:"2094-02-11", tablet:"2094-03-11", mobile:"2094-04-11"}[info.project.name]!;
  const marker = crypto.randomUUID().slice(0, 8);
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  const path = `/api/todos/day/${date}`;
  const column = page.locator(`[data-container-id="day:${date}"]`);
  const rows = column.locator("[data-todo-id]").filter({hasText:marker});
  try {
    expect((await page.request.post(path, {data:{text:`Later ${marker}`}})).ok()).toBe(true);
    await page.goto("/");
    await column.locator(".empty-line").first().click();
    const input = page.getByLabel("New task");
    await input.fill(`First ${marker} !`);
    const high = page.getByRole("option", {name:/Urgent/});
    await expect(high).toBeVisible();
    if (info.project.name === "mobile") await high.tap();
    else await high.click();
    await expect(input).toHaveValue(`First ${marker} !1 `);
    const created = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(path));
    await input.press("Enter");
    const task = await (await created).json();
    await expect(rows.first()).toHaveAttribute("data-todo-id", task.id);
    await expect(rows.first()).toHaveAttribute("data-priority", "1");
    const savedRow = column.locator(`[data-todo-id="${task.id}"]`);
    const rule = () => savedRow.locator(".task-line").evaluate(line => getComputedStyle(line, "::after").backgroundImage);
    const urgentRule = await rule();
    expect(urgentRule).toContain("linear-gradient");
    await input.press("Escape");
    await rows.first().getByText(`First ${marker}`).click();
    const edit = page.getByLabel("Edit task");
    await expect(edit).toHaveValue(`First ${marker}`);
    await edit.fill(`First !2 ${marker}`);
    const changed = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(task.id));
    await edit.blur();
    expect((await (await changed).json()).priority).toBe(2);
    await expect.poll(rule).not.toBe(urgentRule);
    expect(await rule()).toContain("linear-gradient");
    await rows.first().getByRole("button", {name:/Priority and focus/}).click();
    const cleared = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(task.id));
    await page.getByRole("button",{name:"No priority"}).click();
    expect((await (await cleared).json()).priority).toBeNull();
    await expect.poll(rule).toBe("none");
    const trigger = savedRow.getByRole("button", { name: /Priority and focus/ });
    for (const checked of [false, true]) {
      if (!checked && info.project.name === "mobile") {
        await savedRow.getByText(`First ${marker}`).tap();
        await page.getByRole("toolbar").getByRole("button", { name: /Priority and focus/ }).tap();
      } else {
        if (!checked) await revealActions(savedRow.locator(".task-line"));
        await trigger.click();
      }
      const medium = page.getByRole("button", { name: /Medium/, pressed: checked });
      const updated = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(task.id));
      if (info.project.name === "mobile") await medium.tap();
      else if (info.project.name === "desktop") await medium.press("Enter");
      else await medium.click();
      expect((await (await updated).json()).priority).toBe(checked ? null : 3);
      if (info.project.name === "desktop") await expect(trigger).toBeFocused();
    }
    await page.reload();
    await expect(rows.first()).toContainText(`Later ${marker}`);
    if (info.project.name === "mobile") await expect(trigger).toHaveCount(0);
    else await expect(trigger).toHaveAccessibleName("Priority and focus");
  } finally {
    await clean(page.request,date,marker);
  }
});

test("reselecting a checked shortcut clears only that choice and survives reload", async ({ page, baseURL }, info) => {
  const call = localMcp(page.request, baseURL);
  const initial = await call("list_destinations");
  test.skip(!!initial.currentFocus || !!initial.currentNext, "Preserve existing pins");
  const date = "2094-10-11";
  const marker = crypto.randomUUID().slice(0, 8);
  const mobile = info.project.name === "mobile";
  await page.clock.setFixedTime(new Date(date + "T12:00:00"));
  const row = (id: string) => page.locator(`[data-todo-id="${id}"]`);
  async function select(id: string, shortcut: string, pressed = true) {
    await row(id).getByRole("button", { name: /Priority and focus/ }).click();
    const choice = page.locator('[role="dialog"][data-state="open"]').getByRole("button", {
      name: new RegExp(shortcut + "$"), pressed,
    });
    await expect(choice).toBeVisible();
    const saved = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(id));
    if (mobile) await choice.tap();
    else await choice.click();
    return (await saved).json();
  }
  try {
    const levels = [1, 2, "fun", 3, 4, 5];
    const { tasks } = await call("add_tasks", { tasks: [
      { text: `Focus ${marker}`, destination: date, focused: true, priority: 2 },
      { text: `Next ${marker}`, destination: date, next: true, priority: "fun" },
      ...levels.map(priority => ({ text: `Task ${priority} ${marker}`, destination: date, priority })),
    ] });
    await page.goto("/");
    const [focus, next, ...ranked] = tasks;
    expect(await select(focus.id, "!now")).toMatchObject({ focused: false, priority: 2 });
    expect(await select(next.id, "!next")).toMatchObject({ next: false, priority: "fun" });
    expect(await select(ranked[0].id, "!now", false)).toMatchObject({ focused: true, priority: 1 });
    for (const task of ranked) {
      expect(await select(task.id, "!" + task.priority)).toMatchObject({ priority: null });
    }
    await page.reload();
    await expect(row(focus.id)).toHaveAttribute("data-priority", "2");
    await expect(row(focus.id)).not.toHaveAttribute("data-focused");
    await expect(row(next.id)).toHaveAttribute("data-priority", "fun");
    await expect(row(next.id)).not.toHaveAttribute("data-next");
    await expect(row(ranked[0].id)).toHaveAttribute("data-focused", "true");
    for (const task of ranked) {
      await expect(row(task.id)).toBeVisible();
      await expect(row(task.id)).not.toHaveAttribute("data-priority");
    }
  } finally {
    await clean(page.request, date, marker);
  }
});

test("focus fades from the right without covering the priority rule or the editor", async ({ page }) => {
  // Exercise both treatments without changing the user's global focus.
  const date = "2094-08-15";
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await page.route(`**/api/todos/day/${date}*`, route => route.fulfill({
    json: { date, todos: [
      { id: "focus-preview", text: "Book train tickets", completed: false, focused: true, priority: 1 },
      { id: "plain-preview", text: "Pack a bag", completed: false, priority: 2 },
    ] },
  }));
  await page.goto("/");
  const task = page.locator('[data-todo-id="focus-preview"]');
  const line = task.locator(":scope > .group");
  const fade = /^linear-gradient\(270deg,/;
  await expect(line).toHaveCSS("background-image", fade);
  expect(await line.evaluate(el => getComputedStyle(el, "::after").backgroundImage)).toContain("linear-gradient");
  await expect(page.locator('[data-todo-id="plain-preview"] > .group')).toHaveCSS("background-image", "none");
  await task.getByText("Book train tickets").click();
  await expect(line).toHaveCSS("background-image", "none");
  await task.getByLabel("Edit task").press("Escape");
  await expect(line).toHaveCSS("background-image", fade);
});

test("notes, subtask progress and priority share the title rule without moving the actions", async ({page}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const date = "2094-08-18";
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await page.route(`**/api/todos/day/${date}*`, route => route.fulfill({
    json: {date, todos: [
      {id:"trip", text:"Plan weekend trip", priority:3, notes:"Leave Friday", completed:false, checklist:[
        {id:"tickets", text:"Book tickets", done:true}, {id:"hotel", text:"Reserve room", done:false},
      ]},
      {id:"film", text:"Pick up film", notes:"Before six", completed:false},
      {id:"plain", text:"Buy groceries", completed:false},
    ]},
  }));
  await page.goto("/");
  const task = (id: string) => page.locator(`[data-todo-id="${id}"]`);
  const trip = task("trip");
  const line = trip.locator(".task-line");
  const details = trip.getByRole("button", {name:/^Details:/});
  const note = trip.getByRole("button", {name:"Open notes"});
  const priority = trip.getByRole("button", {name:/Priority and focus/});
  await expect(details).toHaveText("1/2");
  const rule = trip.locator(".task-indicators");
  await expect(rule).toBeVisible();
  await expect(task("film").locator(".task-indicators").getByRole("button", { name:"Open notes" })).toBeVisible();
  await expect(task("plain").locator(".task-indicators")).toHaveCount(0);
  const click = async (control: typeof details) => {
    if (info.project.name === "mobile") await control.tap();
    else await control.click();
  };
  const checkLayout = async () => {
    const row = (await line.boundingBox())!;
    let last = row.x;
    for (const control of [details, note, priority]) {
      const box = (await control.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(last);
      last = box.x + box.width;
      expect(Math.abs(box.y + box.height / 2 - row.y - row.height)).toBeLessThan(1);
      if (info.project.name === "mobile") {
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
    }
    for (const id of ["trip", "film", "plain"]) {
      const remove = task(id).getByRole("button", {name:"Delete todo"});
      if (info.project.name === "mobile") {
        await expect(remove).toHaveCount(0);
        continue;
      }
      const box = (await remove.boundingBox())!;
      expect(row.x + row.width - box.x - box.width).toBeCloseTo(4, 0);
    }
  };
  await page.evaluate(() => document.fonts.ready);
  if (info.project.name === "desktop") await trip.hover();
  await checkLayout();
  await click(details);
  await expect(trip.getByText("Leave Friday")).toBeVisible();
  await expect(trip.getByRole("checkbox", {name:"Book tickets"})).toBeChecked();
  await checkLayout();
  await click(note);
  const editor = trip.getByRole("textbox", {name:"Notes", exact:true});
  await expect(editor).toBeFocused();
  await editor.press("Escape");
  await expect(details).toBeFocused();
  await click(priority);
  await expect(page.getByRole("button", {name:/Medium/, pressed:true})).toBeVisible();
  await page.keyboard.press("Escape");
});

test("MCP and browser share the same global focus and priority", async ({ page, baseURL }, info) => {
  const call = localMcp(page.request, baseURL);
  const date = "2094-08-11";
  const marker = crypto.randomUUID().slice(0, 8);
  const options = await call("list_destinations");
  test.skip(!!options.currentFocus, "Preserve current focus");
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  const column = page.locator(`[data-container-id="day:${date}"]`);
  try {
    const first = await call("add_task",{text:`First ${marker}`,destination:date,priority:1});
    const second = await call("add_task",{text:`Second ${marker}`,destination:date,priority:3,focused:true,notes:"42",checklist:[{text:"Hat"}]});
    expect(second).toMatchObject({notes:"42",checklist:[{text:"Hat",done:false}]});
    const checklist = [{...second.checklist[0], done:true}];
    expect(await call("edit_task",{id:second.id,checklist})).toMatchObject({notes:"42",checklist,focused:true});
    await page.goto("/");
    const row = (id:string) => column.locator(`[data-todo-id="${id}"]`);
    await expect(column.locator("[data-todo-id]").first()).toHaveAttribute("data-todo-id",second.id);
    await expect(row(second.id)).toHaveAttribute("data-focused","true");
    await expect(row(second.id).getByRole("button", {name:/^Details:/})).toHaveText("1/1");
    await row(first.id).getByRole("button",{name:/Priority and focus/}).click();
    const changed = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(first.id));
    const choose = page.getByRole("button",{name:/Focus now/});
    if (info.project.name === "mobile") await choose.tap();
    else await choose.click();
    expect((await (await changed).json()).focused).toBe(true);
    await expect(row(second.id)).not.toHaveAttribute("data-focused","true");
    expect((await call("list_destinations")).currentFocus.id).toBe(first.id);
    const updated = await call("edit_task",{id:first.id,text:`Revised ${marker}`});
    expect(updated).toMatchObject({focused:true, priority:1});
    const hits = await call("search_tasks",{query:marker});
    expect(hits.results.find((t:{id:string}) => t.id === first.id)).toMatchObject({focused:true,priority:1});
    const checked = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(first.id));
    await row(first.id).getByRole("button", { name: "Mark complete", exact: true }).click();
    const finished = await (await checked).json();
    expect(finished).toMatchObject({completed:true, focused:false, priority:1, completedAt:expect.any(String)});
    expect((await call("list_destinations")).currentFocus).toBeNull();
    await column.getByRole("button", {name:/^\d+ completed$/}).last().click();
    await expect(column.locator("[data-todo-id]").filter({hasText:marker}).last()).toHaveAttribute("data-todo-id", first.id);
    await expect(row(first.id)).not.toHaveAttribute("data-priority");
    await expect(row(first.id)).not.toHaveAttribute("data-focused");
    const line = row(first.id).locator(".task-line");
    expect(await line.evaluate(el => getComputedStyle(el, "::after").backgroundImage)).toBe("none");
    if (info.project.name === "desktop") {
      const priority = row(first.id).getByRole("button", {name:/Priority and focus/});
      await page.mouse.move(0, 0);
      await expect(priority).toHaveCSS("opacity", "0");
      await revealActions(line);
      await expect(priority).toHaveCSS("opacity", "1");
      await expect(priority).toHaveText("1");
    }
    const other = await call("edit_task",{id:second.id,completed:true});
    expect(other.completedAt > finished.completedAt).toBe(true);
    const revised = await call("edit_task",{id:first.id,text:`Finished ${marker}`});
    expect(revised.completedAt).toBe(finished.completedAt);
    const checkedDay = await call("list_tasks",{destination:date});
    const ours = checkedDay.todos.filter((t:{text:string}) => t.text.includes(marker));
    expect(ours.map((t:{id:string}) => t.id)).toEqual([second.id,first.id]);
    const reopened = await call("edit_task",{id:first.id,completed:false});
    expect(reopened).toMatchObject({priority:1, focused:false, completed:false});
    expect(reopened.completedAt).toBeUndefined();
    await page.reload();
    await expect(row(first.id)).toHaveAttribute("data-priority","1");
    await expect(row(first.id)).not.toHaveAttribute("data-focused");
    await call("edit_task",{id:first.id,completed:true});
    await call("edit_task",{id:second.id,completed:false});
    expect((await call("edit_task",{id:second.id,priority:null})).priority).toBeNull();
    await page.reload();
    await expect(row(second.id)).not.toHaveAttribute("data-priority");
    await expect(row(first.id).getByRole("button",{name:"Mark incomplete"})).toBeVisible();

    // Lift a task by typing, then transfer focus to a different destination.
    await row(second.id).getByText(`Second ${marker}`).click();
    const input = page.getByLabel("Edit task");
    await input.fill(`Second ${marker} !`);
    await input.press("ArrowDown");
    await input.press("Enter");
    await expect(input).toHaveValue(`Second ${marker} !now `);
    const typed = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(second.id));
    await input.press("Enter");
    expect((await (await typed).json()).focused).toBe(true);
    const next = await call("add_task",{text:`Other ${marker}`,destination:"2094-08-12",focused:true});
    expect((await call("list_destinations")).currentFocus.id).toBe(next.id);
    const day = await call("list_tasks",{destination:date});
    expect(day.todos.find((t:{id:string}) => t.id === second.id).focused).toBe(false);
  } finally {
    await clean(page.request,"2094-08-12",marker);
    await clean(page.request,date,marker);
  }
});

test("named list checks move below open tasks in both the browser and MCP", async ({page, baseURL}, info) => {
  const call = localMcp(page.request, baseURL);
  await page.goto("/");
  if (info.project.name === "mobile") await page.locator(".rounded-t-xl .cursor-grab").tap();
  const column = page.locator('[data-container-id^="list:"]').first();
  await expect(column).toBeVisible();
  const destination = await column.getAttribute("data-container-id");
  const marker = crypto.randomUUID().slice(0, 8);
  const ids: string[] = [];
  async function add(text: string, priority?: number) {
    const task = await call("add_task", {destination, text: text + " " + marker, priority});
    ids.push(task.id);
    return task.id;
  }
  try {
    const urgent = await add("Urgent", 1);
    const plain = await add("Plain");
    const older = await add("Older", 2);
    await call("edit_task", {id:older, completed:true});
    await page.reload();
    if (info.project.name === "mobile") await page.locator(".rounded-t-xl .cursor-grab").tap();
    const rows = column.locator("[data-todo-id]").filter({hasText:marker});
    const row = column.locator(`[data-todo-id="${urgent}"]`);
    async function checkOrder(expected: string[]) {
      await expect.poll(() => rows.evaluateAll(nodes => nodes.map(n => n.getAttribute("data-todo-id")))).toEqual(expected);
      const {todos} = await call("list_tasks", {destination});
      expect(todos.map((t:{id:string}) => t.id).filter((id:string) => ids.includes(id))).toEqual(expected);
    }
    await column.getByRole("button", {name:/^\d+ completed$/}).last().click();
    await checkOrder([urgent, plain, older]);
    for (const completed of [true, false]) {
      const saved = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(urgent));
      await row.getByRole("button", {name:completed ? "Mark complete" : "Mark incomplete", exact:true}).click();
      expect(await (await saved).json()).toMatchObject({completed, priority:1, focused:false});
      if (completed) await expect(row).not.toHaveAttribute("data-priority");
      else await expect(row).toHaveAttribute("data-priority", "1");
      await checkOrder(completed ? [plain, urgent, older] : [urgent, plain, older]);
    }
  } finally {
    for (const id of ids) {
      const deleted = await page.request.delete(`/api/todos/${id}`, {data:{source:destination}});
      expect(deleted.ok()).toBe(true);
    }
  }
});

test("Sunset ranks between 2 and 3 and survives edits and reopening", async ({page, baseURL}, info) => {
  const call = localMcp(page.request, baseURL);
  const date = {desktop:"2094-06-09", tablet:"2094-07-09", mobile:"2094-08-09"}[info.project.name]!;
  const marker = crypto.randomUUID().slice(0, 8);
  await page.clock.setFixedTime(new Date(date + "T12:00:00"));
  const column = page.locator(`[data-container-id="day:${date}"]`);
  const tasks = column.locator("[data-todo-id]").filter({hasText:marker});
  try {
    await call("add_tasks", {tasks:[
      {text:"Order ink " + marker, destination:date, priority:3},
      {text:"Send draft " + marker, destination:date, priority:2},
    ]});
    await page.goto("/");
    await column.locator(".empty-line").first().click();
    const input = page.getByLabel("New task");
    const text = "Make fresh pasta " + marker;
    await input.fill(text + " !");
    const option = page.getByRole("option", {name:/Personal enrichment/});
    if (info.project.name === "mobile") await option.tap();
    else await option.click();
    await expect(input).toHaveValue(text + " !fun ");
    const created = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(date));
    await input.press("Enter");
    const saved = await (await created).json();
    expect(saved).toMatchObject({text,priority:"fun"});
    await input.press("Escape");
    const row = column.locator(`[data-todo-id="${saved.id}"]`);
    await expect(tasks.nth(1)).toHaveAttribute("data-todo-id",saved.id);
    const star = row.getByRole("button", {name:/personal enrichment/i});
    await expect(star.locator("svg")).toBeVisible();
    const rule = await row.locator(".task-line").evaluate(el => getComputedStyle(el,"::after").backgroundImage);
    expect(rule).toContain("203, 130, 255");
    expect(rule).toContain("255, 206, 96");
    await star.click();
    await expect(page.getByRole("button", {name:/Personal enrichment/, pressed:true})).toBeVisible();
    await page.keyboard.press("Escape");
    const {todos} = await call("list_tasks", {destination:date});
    expect(todos.filter((t:{text:string}) => t.text.includes(marker)).map((t:{priority:unknown}) => t.priority)).toEqual([2,"fun",3]);
    for (const patch of [{text:"Cook " + marker},{completed:true},{completed:false}]) {
      expect(await call("edit_task", {id:saved.id,...patch})).toMatchObject({...patch,priority:"fun"});
    }
    await page.reload();
    await expect(star).toBeVisible();
    expect(await call("edit_task", {id:saved.id,priority:2})).toMatchObject({priority:2});
    expect(await call("edit_task", {id:saved.id,priority:"fun"})).toMatchObject({priority:"fun"});
  } finally {
    await clean(page.request,date,marker);
  }
});

test("Coral follows the single next task without promoting it when focus finishes", async ({ page, baseURL }, info) => {
  const call = localMcp(page.request, baseURL);
  const initial = await call("list_destinations");
  test.skip(!!initial.currentFocus || !!initial.currentNext, "Preserve existing pins");
  const date = "2094-09-18";
  const marker = crypto.randomUUID().slice(0, 8);
  await page.clock.setFixedTime(new Date(date + "T12:00:00"));
  const column = page.locator(`[data-container-id="day:${date}"]`);
  const row = (id: string) => column.locator(`[data-todo-id="${id}"]`);
  const edit = (id: string, fields: object) => call("edit_task", { id, ...fields });
  let listTask: { id: string; destination: string } | undefined;
  try {
    const { tasks: [urgent, upcoming, active] } = await call("add_tasks", {tasks:[
      { text:"Book studio " + marker, destination:date, priority:1 },
      { text:"Send proofs " + marker + " !next", destination:date, priority:"fun" },
      { text:"Edit photos " + marker, destination:date, focused:true },
    ]});
    await page.goto("/");
    const rows = column.locator("[data-todo-id]").filter({hasText:marker});
    await expect(rows.nth(0)).toHaveAttribute("data-todo-id", active.id);
    await expect(rows.nth(1)).toHaveAttribute("data-next", "true");
    const coral = row(upcoming.id);
    await expect(coral).toHaveAttribute("data-priority", "fun");
    const wash = await coral.locator(".task-line").evaluate(el => getComputedStyle(el).backgroundImage);
    expect(wash).toContain("255, 83, 85, 0.28");
    await expect(coral.locator(".rule-priority svg")).toBeVisible();
    expect(await edit(active.id, {completed:true})).toMatchObject({focused:false});
    expect(await call("list_destinations")).toMatchObject({currentFocus:null, currentNext:{id:upcoming.id}});
    await page.reload();
    await expect(rows.first()).toHaveAttribute("data-todo-id", upcoming.id);
    await expect(coral).not.toHaveAttribute("data-focused");
    await row(urgent.id).getByRole("button",{name:/Priority and focus/}).click();
    const patch = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(urgent.id));
    const choice = page.getByRole("button",{name:/Up next/});
    if (info.project.name === "mobile") await choice.tap();
    else await choice.click();
    expect(await (await patch).json()).toMatchObject({next:true,priority:1});
    await expect(coral).not.toHaveAttribute("data-next");
    await expect(row(urgent.id)).toHaveAttribute("data-next", "true");
    const { results } = await call("search_tasks",{query:marker});
    expect(results.find((t:{id:string}) => t.id === urgent.id)).toMatchObject({next:true});

    const { tabs } = await call("list_destinations");
    const destination = tabs.flatMap((tab: {lists: {destination:string}[]}) => tab.lists)[0].destination;
    const created = await call("add_task", {text:"Print " + marker, destination, next:true, priority:4});
    listTask = {id:created.id, destination};
    expect((await call("list_tasks",{destination})).todos[0]).toMatchObject({id:created.id,next:true});
    expect((await call("list_tasks",{destination:date})).todos[0]).toMatchObject({id:urgent.id,next:false});
    expect(await edit(created.id,{focused:true})).toMatchObject({focused:true,next:false,priority:4});
    expect(await edit(created.id,{next:true})).toMatchObject({focused:false,next:true,priority:4});
    expect(await edit(created.id,{completed:true})).toMatchObject({next:false,priority:4});
    expect(await edit(created.id,{completed:false})).toMatchObject({focused:false,next:false,priority:4});

    for (const replace of [false,true]) {
      await edit(upcoming.id,{next:true});
      const deleted = await page.request.delete("/api/todos/"+upcoming.id, {data:{source:"day:"+date}});
      const { undo } = await deleted.json();
      expect((await call("list_destinations")).currentNext).toBeNull();
      if (replace) await edit(urgent.id,{next:true});
      const restored = await page.request.post("/api/todos/undo",{data:{token:undo}});
      expect(await restored.json()).toMatchObject({restored:1});
      expect((await call("list_destinations")).currentNext.id).toBe(replace ? urgent.id : upcoming.id);
    }
  } finally {
    await clean(page.request,date,marker);
    if (listTask) {
      const deleted = await page.request.delete("/api/todos/"+listTask.id, {data:{source:listTask.destination}});
      expect(deleted.ok()).toBe(true);
    }
  }
});
