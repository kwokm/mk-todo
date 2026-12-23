import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "mobile");
  await page.clock.setFixedTime(new Date("2097-05-06T12:00:00"));
});

test("set a draft time, then rename and prioritize with one save", async ({ page }) => {
  const day = "2097-05-06";
  const path = "/api/todos/day/" + day;
  const title = "Book film scans " + crypto.randomUUID().slice(0, 8);
  const bar = page.getByRole("toolbar", { name: "Task actions" });
  const column = page.locator(`[data-container-id="day:${day}"]`);
  const writes: string[] = [];
  page.on("request", (request) => {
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
    const created = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(path));
    await page.getByRole("button", { name: "Set", exact: true }).tap();
    const task = await (await created).json();
    expect(task).toMatchObject({ text: title, time: "16:30" });
    await expect(bar).toHaveCount(0);
    const row = column.locator(`[data-todo-id="${task.id}"]`);
    await row.getByText(title).tap();
    await row.getByLabel("Edit task").fill(title + " today");
    await bar.getByRole("button", { name: /Priority and focus/ }).tap();
    const updated = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith(task.id));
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
    const moved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url() === taskUrl);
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

test("a lower task stays above the toolbar when Safari pans partway up", async ({ page }) => {
  const date = "2097-05-06";
  await page.setViewportSize({ width: 390, height: 699 });
  await page.route(`**/api/todos/day/${date}*`, (route) =>
    route.fulfill({
      json: {
        date,
        todos: Array.from({ length: 22 }, (_, i) => ({
          id: String(i),
          text: `Review film scans for session ${i + 1}`,
          completed: false,
        })),
      },
    })
  );
  await page.goto("/");
  const column = page.locator(`[data-container-id="day:${date}"]`);
  const task = column.getByText("Review film scans for session 15", { exact: true });
  await expect(task).toBeVisible();
  await column.evaluate((el) => {
    el.scrollTop = 480;
  });
  const target = (await task.boundingBox())!;
  await page.touchscreen.tap(target.x + 80, target.y + target.height / 2);
  const bar = page.getByRole("toolbar");
  await expect(column.getByLabel("Edit task")).toBeFocused();

  const scroll = await column.evaluate((el) => {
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
    await page.evaluate((offset) => {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 699 - offset });
      window.dispatchEvent(new Event("scroll"));
    }, pan);
    if (pan > 0) {
      const during = (await bar.boundingBox())!;
      expect(during.y + during.height - pan).toBeCloseTo(396, 0);
    }
    await page.evaluate((offset) => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, "offsetTop", { configurable: true, value: offset });
      viewport.dispatchEvent(new Event("scroll"));
    }, pan);
    const dock = (await bar.boundingBox())!;
    expect(dock.y + dock.height - pan).toBeCloseTo(396, 0);
  }
  await expect
    .poll(async () => {
      const dock = (await bar.boundingBox())!;
      const field = (await column.getByLabel("Edit task").boundingBox())!;
      return field.y + field.height <= dock.y;
    })
    .toBe(true);
});

test("mobile header keeps balanced optical margins and 44px touch targets", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 740 });
    const header = page.locator("header").first();
    const { left, right, targets, fits } = await header.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector("button")!);
      const icons = [...el.querySelectorAll("button")].filter((b) => b.offsetWidth);
      return {
        left: range.getBoundingClientRect().left,
        right: innerWidth - el.querySelector("#toggle-notes svg")!.getBoundingClientRect().right,
        targets: icons.every(
          (b, i) =>
            b.offsetHeight >= 44 &&
            b.offsetWidth >= 44 &&
            (!i || b.getBoundingClientRect().left >= icons[i - 1].getBoundingClientRect().right - 1)
        ),
        fits: el.scrollWidth <= el.clientWidth,
      };
    });
    expect(fits && targets).toBe(true);
    expect(left).toBeGreaterThanOrEqual(width >= 360 ? 18 : 10);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(5);
  }
});
