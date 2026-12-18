import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Todo } from "../src/lib/types";

async function notebook(request: APIRequestContext, date: string) {
  const path = `/api/todos/day/${date}`;
  const source = `day:${date}`;
  const prefix = crypto.randomUUID().slice(0, 6);
  async function read(manual = false): Promise<Todo[]> {
    const response = await request.get(manual ? path + "?order=manual" : path);
    return (await response.json()).todos.filter((t: Todo) => t.text.includes(prefix));
  }
  async function add(title: string, extra = {}) {
    const res = await request.post(path, {data: {text: title + " " + prefix, ...extra}});
    expect(res.ok()).toBe(true);
    return await res.json() as Todo;
  }
  async function cleanup() {
    for (const t of await read()) {
      expect((await request.delete(`/api/todos/${t.id}`, {data:{source}})).ok()).toBe(true);
    }
  }
  return {read, add, cleanup, prefix, source};
}

test("outline moves preserve order and completion and reject stale or lossy moves", async ({request}, info) => {
  test.skip(info.project.name !== "desktop", "API check");
  const {add, read, cleanup, source} = await notebook(request, "2096-05-12");
  try {
    const parent = await add("Trip");
    const child = await add("Passport");
    const third = await add("Camera", {notes:"Keep this"});
    await request.patch(`/api/todos/${child.id}`, {data:{completed:true}});
    const move = (data: object) => request.post("/api/todos/outline", {
      data: {source, parentId:parent.id, id:child.id, originalText:child.text, action:"indent", ...data},
    });
    expect((await move({originalText:"stale"})).status()).toBe(409);
    expect((await move({source:"day:2096-05-13"})).status()).toBe(409);
    expect((await move({id:third.id, originalText:third.text})).status()).toBe(409);
    expect((await move({})).ok()).toBe(true);
    expect((await move({})).status()).toBe(409);
    expect(await read()).toMatchObject([
      {id:parent.id,checklist:[{id:child.id,text:child.text,done:true}]}, {id:third.id,notes:"Keep this"},
    ]);
    expect((await move({action:"promote"})).ok()).toBe(true);
    expect((await move({action:"promote"})).status()).toBe(409);
    const result = await read(true);
    expect(await read()).toMatchObject([{id:parent.id},{id:third.id},{text:child.text,completed:true}]);
    expect(result).toMatchObject([{id:parent.id},{text:child.text,completed:true},{id:third.id}]);
    expect(result[0].checklist).toBeUndefined();
  } finally {
    await cleanup();
  }
});

test("Tab opens notes, then the subtask draft, and click-away keeps saved rows", async ({ page }, info) => {
  const date = `2096-05-${info.project.name === "desktop" ? 14 : info.project.name === "mobile" ? 16 : 18}`;
  const {add, read, cleanup} = await notebook(page.request, date);
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  try {
    const parent = await add("Trip");
    const other = await add("Tomorrow");
    await page.goto("/");
    const row = page.locator(`[data-todo-id="${parent.id}"]`);
    const note = row.getByRole("textbox", {name:"Notes"});
    const next = row.getByLabel("Add subtask");
    const first = row.getByLabel("Subtask 1", {exact:true});
    await row.getByText(parent.text, {exact:true}).click();
    const title = row.getByLabel("Edit task");
    await expect(next).toHaveCount(0);
    await title.press("Tab");
    await expect(note).toBeFocused();
    await note.fill("Gate 4");
    await note.press("Tab");
    await expect(next).toBeFocused();
    await next.fill("Passport");
    await next.press("Enter");
    await next.fill("Camera");
    const outside = page.getByText(other.text, {exact:true});
    if (info.project.name === "mobile") await outside.tap();
    else await outside.click();
    await expect(page.getByLabel("Edit task")).toHaveValue(other.text);
    await expect(next).toHaveCount(0);
    await expect(row.getByText("Gate 4")).toHaveCount(0);
    await expect(first).toHaveValue("Passport");
    await expect.poll(async () => (await read())[0]).toMatchObject({notes:"Gate 4",checklist:[{text:"Passport"},{text:"Camera"}]});
    await page.getByLabel("Edit task").press("Escape");
    await row.getByRole("button", {name:"Open notes"}).click();
    await expect(note).toHaveValue("Gate 4");
    await note.press("Tab");
    await expect(next).toBeFocused();
    await next.press("Shift+Tab");
    await expect(note).toBeFocused();
    await note.press("Shift+Tab");
    await expect(title).toBeFocused();
    await title.press("Tab");
    await note.press("Escape");
    await expect(first).toHaveCount(0);
    await expect(row.getByRole("button", {name:/^Details:/})).toBeFocused();
    expect(await read()).toHaveLength(2);
  } finally {
    await cleanup();
  }
});

test("create a note with Tab and drag siblings without moving the parent", async ({page}, info) => {
  const date = `2096-06-${info.project.name === "desktop" ? 14 : info.project.name === "mobile" ? 16 : 18}`;
  const {read, cleanup, prefix} = await notebook(page.request, date);
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  try {
    await page.goto("/");
    const column = page.locator(`[data-container-id="day:${date}"]`);
    await column.locator(".empty-line").first().click();
    const draft = column.getByLabel("New task");
    await draft.fill("Trip " + prefix);
    await draft.press("Tab");
    const note = column.getByRole("textbox", {name:"Notes"});
    await expect(note).toBeFocused();
    await note.fill("Bring ID");
    await note.press("Tab");
    const add = column.getByLabel("Add subtask");
    await expect(add).toBeFocused();
    await add.fill("Passport");
    await add.press("Enter");
    await add.fill("Hat");
    await add.press("Enter");
    await expect.poll(async () => (await read())[0]?.checklist?.length).toBe(2);
    const handle = column.getByRole("button", {name:"Drag subtask 1"});
    const target = column.getByRole("button", {name:"Drag subtask 2"});
    await handle.scrollIntoViewIfNeeded();
    const a = (await handle.boundingBox())!;
    const b = (await target.boundingBox())!;
    await page.mouse.move(a.x+a.width/2, a.y+a.height/2);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width/2, b.y+b.height/2, {steps:12});
    await page.mouse.up();
    await expect.poll(async () => (await read())[0]).toMatchObject({
      notes:"Bring ID", checklist:[{text:"Hat"},{text:"Passport"}],
    });
    await expect(column.locator("[data-todo-id]")).toHaveCount(1);
    await add.press("Shift+Tab");
    await expect(note).toBeFocused();
    await note.press("Escape");
  } finally {
    await cleanup();
  }
});

test("Tab on the next line waits for a newly created parent", async ({page}, info) => {
  const date = `2096-07-${info.project.name === "desktop" ? 14 : info.project.name === "mobile" ? 16 : 18}`;
  const {read, cleanup, prefix} = await notebook(page.request, date);
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  try {
    await page.route(`**/api/todos/day/${date}`, async route => {
      if (route.request().method() === "POST") await new Promise(resolve => setTimeout(resolve, 400));
      await route.continue();
    });
    await page.goto("/");
    const column = page.locator(`[data-container-id="day:${date}"]`);
    await column.locator(".empty-line").first().click();
    const draft = column.getByLabel("New task");
    await draft.fill("Trip " + prefix);
    await draft.press("Enter");
    await draft.press("Tab");
    await page.keyboard.type("Camera " + prefix);
    const add = column.getByLabel("Add subtask");
    await expect(add).toBeFocused();
    await expect(add).toHaveValue("Camera " + prefix);
    await add.press("Enter");
    await expect.poll(read).toMatchObject([{checklist:[{text:"Camera " + prefix}]}]);
  } finally {
    await cleanup();
  }
});

test("two quick Tabs on a new task reach Add subtask during a slow save", async ({page}, info) => {
  const date = `2096-08-${info.project.name === "desktop" ? 14 : info.project.name === "mobile" ? 16 : 18}`;
  const { read, cleanup, prefix } = await notebook(page.request, date);
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  try {
    await page.route(`**/api/todos/day/${date}`, async route => {
      if (route.request().method() === "POST") await new Promise(resolve => setTimeout(resolve, 450));
      await route.continue();
    });
    await page.goto("/");
    const column = page.locator(`[data-container-id="day:${date}"]`);
    await column.locator(".empty-line").first().click();
    await column.getByLabel("New task").fill("Trip " + prefix);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Passport");
    const add = column.getByLabel("Add subtask");
    await expect(add).toBeFocused();
    await expect(add).toHaveValue("Passport");
    await add.press("Enter");
    await expect.poll(read).toMatchObject([{ checklist: [{ text: "Passport" }] }]);
    await expect(add).toBeFocused();
  } finally {
    await cleanup();
  }
});
