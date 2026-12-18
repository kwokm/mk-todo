import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "mobile");
  await page.clock.setFixedTime(new Date("2097-05-06T12:00:00"));
});

test("a long title gets the full row and its editing tools share one dock", async ({ page }) => {
  const title = "Email the photographer about the film scans and pickup time";
  const date = "2097-05-06";
  await page.route(`**/api/todos/day/${date}*`, route => route.fulfill({
    json: {date, todos: [
      {id:"short",text:"Gym",completed:false,priority:1},
      {id:"long",text:title,completed:false},
    ]},
  }));
  await page.goto("/");
  const row = page.locator('[data-todo-id="long"]');
  const short = page.locator('[data-todo-id="short"]');
  const text = row.getByText(title);
  await expect(text).toBeVisible();
  const check = short.getByRole("button", { name: "Mark complete", exact: true });
  await expect(check).toHaveCSS("color", "rgb(101, 101, 101)");
  await expect(check).toHaveCSS("width", "44px");
  const bar = page.getByRole("toolbar", {name:"Task actions"});
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({width,height:740});
    await expect(bar).toHaveCount(0);
    await expect(row.getByRole("button",{name:"Delete todo"})).toHaveCount(0);
    expect((await text.boundingBox())!.width).toBeGreaterThan(width - 78);
    expect((await short.boundingBox())!.height).toBeLessThanOrEqual(52);
    const before = (await row.boundingBox())!.height;
    await text.tap();
    const field = row.getByLabel("Edit task");
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS("font-size","16px");
    expect(await field.evaluate(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    expect(Math.abs((await row.boundingBox())!.height - before)).toBeLessThanOrEqual(2);
    await expect(bar).toBeInViewport();
    const buttons = bar.locator("button");
    await expect(buttons).toHaveCount(7);
    expect(await buttons.evaluateAll(nodes => nodes.every(b => {
      const r = b.getBoundingClientRect();
      return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth;
    }))).toBe(true);
    await field.press("Alt+ArrowDown");
    const first = bar.getByRole("button", { name: "Add details" });
    await expect(first).toBeFocused();
    await first.press("Escape");
    await expect(field).toBeFocused();
    await bar.getByRole("button",{name:"Done",exact:true}).tap();
    await expect(bar).toHaveCount(0);
  }
});

test("set a draft time, then rename and prioritize with one save", async ({ page }) => {
  const day = "2097-05-06";
  const path = "/api/todos/day/" + day;
  const title = "Book film scans " + crypto.randomUUID().slice(0, 8);
  const bar = page.getByRole("toolbar", { name: "Task actions" });
  const column = page.locator(`[data-container-id="day:${day}"]`);
  const writes: string[] = [];
  page.on("request", request => {
    if (["POST", "PATCH"].includes(request.method()) && request.url().includes("/api/todos/")) {
      writes.push(request.method());
    }
  });
  try {
    await page.goto("/");
    await column.locator(".empty-line").first().tap();
    await page.getByLabel("New task").fill(title);
    await bar.getByRole("button", { name: "Schedule time" }).tap();
    await page.getByLabel("Time", { exact: true }).fill("16:30");
    const created = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(path));
    await page.getByRole("button", { name: "Set", exact: true }).tap();
    const task = await (await created).json();
    expect(task).toMatchObject({ text: title, time: "16:30" });
    await expect(bar).toHaveCount(0);
    const row = column.locator(`[data-todo-id="${task.id}"]`);
    await row.getByText(title).tap();
    await row.getByLabel("Edit task").fill(title + " today");
    await bar.getByRole("button", { name: /Priority and focus/ }).tap();
    const updated = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(task.id));
    await page.getByRole("button", { name: /Medium/ }).tap();
    expect(await (await updated).json()).toMatchObject({ text: title + " today", time: "16:30", priority: 3 });
    await expect(bar).toHaveCount(0);
    expect(writes).toEqual(["POST", "PATCH"]);
  } finally {
    const { todos } = await (await page.request.get(path)).json();
    for (const task of todos) {
      if (task.text.includes(title)) await page.request.delete("/api/todos/" + task.id, { data: { source: "day:" + day } });
    }
  }
});

test("move a renamed task from the bottom sheet without losing its title", async ({ page, baseURL }) => {
  const title = "Confirm venue " + crypto.randomUUID().slice(0, 8);
  const date = "2097-05-07";
  const sheet = page.locator("[data-list-sheet]");
  const column = sheet.locator('[data-container-id^="list:"]').first();
  await page.goto("/");
  await expect(column).toBeVisible();
  const source = (await column.getAttribute("data-container-id"))!;
  const path = "/api/todos/" + source.replaceAll(":", "/");
  const created = await page.request.post(path, { data: { text: title } });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  const taskUrl = new URL("/api/todos/" + id, baseURL).href;
  try {
    await page.reload();
    await column.getByText(title).tap();
    const field = column.getByLabel("Edit task");
    await field.fill(title + " tomorrow");
    const bar = page.getByRole("toolbar", { name: "Task actions" });
    await expect(bar).toBeInViewport();
    const box = (await sheet.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual((await bar.boundingBox())!.y + 1);
    await bar.getByRole("button", { name: /Move to/ }).tap();
    const day = page.locator('[data-day="5/7/2097"]');
    await expect(day).toBeVisible();
    const moved = page.waitForResponse(r => r.request().method() === "PATCH" && r.url() === taskUrl);
    await day.tap();
    expect(await (await moved).json()).toMatchObject({ id, text: title + " tomorrow", destination: "day:" + date });
    await expect(bar).toHaveCount(0);
    await expect(column.locator(`[data-todo-id="${id}"]`)).toHaveCount(0);
  } finally {
    for (const location of [source, "day:" + date]) {
      await page.request.delete(taskUrl, { data: { source: location } });
    }
  }
});

test("the toolbar follows a panned keyboard and hands a draft to Add subtask", async ({ page }) => {
  const path = "/api/todos/day/2097-05-06";
  const title = "Order prints " + crypto.randomUUID().slice(0, 8);
  const column = page.locator('[data-container-id="day:2097-05-06"]');
  await page.goto("/");
  await column.locator(".empty-line").first().tap();
  const bar = page.getByRole("toolbar");
  await expect(bar.getByRole("button", {name:"Add details"})).toBeDisabled();
  await page.getByLabel("New task").fill(title);
  // WebKit emulation doesn't bring up the hardware device's software keyboard.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, { height: { value: 410 }, offsetTop: { value: 35 } });
    viewport.dispatchEvent(new Event("resize"));
  });
  const dock = (await bar.boundingBox())!;
  expect(dock.y + dock.height).toBeCloseTo(445, 0);
  const created = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(path));
  await bar.getByRole("button", {name:"Add details"}).tap();
  const { id } = await (await created).json();
  try {
    await expect(bar).toHaveCount(0);
    const row = column.locator(`[data-todo-id="${id}"]`);
    await expect(row.getByLabel("Add subtask")).toBeFocused();
    expect(await page.evaluate(() => document.body.style.getPropertyValue("--task-keyboard"))).toBe("");
  } finally {
    await page.request.delete("/api/todos/" + id, { data: { source: "day:2097-05-06" } });
  }
});

test("a lower task stays above the toolbar when Safari pans partway up", async ({ page }) => {
  const date = "2097-05-06";
  await page.setViewportSize({ width: 390, height: 699 });
  await page.route(`**/api/todos/day/${date}*`, route => route.fulfill({
    json: { date, todos: Array.from({ length: 22 }, (_, i) => ({
      id: String(i), text: `Review film scans for session ${i + 1}`, completed: false,
    })) },
  }));
  await page.goto("/");
  const column = page.locator(`[data-container-id="day:${date}"]`);
  const task = column.getByText("Review film scans for session 15", { exact: true });
  await expect(task).toBeVisible();
  await column.evaluate(el => { el.scrollTop = 480; });
  const target = (await task.boundingBox())!;
  await page.touchscreen.tap(target.x + 80, target.y + target.height / 2);
  const bar = page.getByRole("toolbar");
  await expect(column.getByLabel("Edit task")).toBeFocused();

  // iPhone Safari reports a shorter innerHeight as it pans, even though
  // the layout viewport used for fixed positioning is still 699px tall.
  // The window can scroll before visualViewport.offsetTop catches up.
  // A resize alone must not scroll the task list while Safari is centering it.
  const scroll = await column.evaluate(el => {
    const before = el.scrollTop;
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: 396 },
      offsetTop: { configurable: true, value: 0 },
    });
    viewport.dispatchEvent(new Event("resize"));
    return { before, after: el.scrollTop };
  });
  expect(scroll.after).toBe(scroll.before);
  for (const pan of [137, 303, 0]) {
    await page.evaluate(offset => {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 699 - offset });
      window.dispatchEvent(new Event("scroll"));
    }, pan);
    if (pan > 0) {
      const during = (await bar.boundingBox())!;
      expect(during.y + during.height - pan).toBeCloseTo(396, 0);
    }
    await page.evaluate(offset => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, "offsetTop", { configurable: true, value: offset });
      viewport.dispatchEvent(new Event("scroll"));
    }, pan);
    const dock = (await bar.boundingBox())!;
    expect(dock.y + dock.height - pan).toBeCloseTo(396, 0);
  }
  await expect.poll(async () => {
    const dock = (await bar.boundingBox())!;
    const field = (await column.getByLabel("Edit task").boundingBox())!;
    return field.y + field.height <= dock.y;
  }).toBe(true);
});
