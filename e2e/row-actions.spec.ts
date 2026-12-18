import { expect, test, type Locator, type Page } from "@playwright/test";

const date = "2097-12-06";
const title = "standardize slide-creator";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await page.route(`**/api/todos/day/${date}*`, (route) =>
    route.fulfill({
      json: {
        date,
        todos: [
          { id: "sample", text: title, completed: false },
          {
            id: "parent",
            text: "A long task that wraps across several lines even with the full width available",
            priority: 3,
            notes: "Reference",
            completed: false,
            checklist: [
              { id: "a", text: title, done: false },
              { id: "b", text: "Review", done: false },
            ],
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator(".task-row")
    .evaluateAll((rows) =>
      Promise.allSettled(rows.flatMap((row) => row.getAnimations().map((a) => a.finished))),
    );
});

async function point(page: Page, line: Locator, inset: number) {
  const box = (await line.boundingBox())!;
  await page.mouse.move(box.x + box.width - inset, box.y + 15);
}

test("the right edge reveals actions without taking space from task titles", async ({ page }, info) => {
  const line = page.locator('[data-todo-id="sample"] .task-line');
  const remove = line.getByRole("button", { name: "Delete todo" });
  if (info.project.name === "mobile") {
    await expect(remove).toHaveCount(0);
    await expect(line.locator(".action-edge")).toBeHidden();
    await line.getByText(title).tap();
    const dock = page.getByRole("toolbar");
    await expect(dock.getByRole("button", { name: "Delete todo" })).toBeVisible();
    return;
  }
  const text = line.getByText(title);
  const row = (await line.boundingBox())!;
  const before = (await text.boundingBox())!;
  expect(row.x + row.width - before.x - before.width).toBeLessThanOrEqual(8);
  expect(row.height).toBe(32);
  const dots = line.locator(".action-edge");
  await point(page, line, 78);
  await expect(dots).toHaveCSS("opacity", "1");
  await expect(remove).toHaveCSS("opacity", "0");
  await expect(line.getByRole("button", { name: "Mark complete", exact: true })).toHaveCSS("opacity", "1");
  await point(page, line, 12);
  await expect(remove).toHaveCSS("opacity", "1");
  await expect(dots).toHaveCSS("opacity", "0");
  await point(page, line, 94);
  const details = line.getByRole("button", { name: "Add details" });
  await expect(details).toHaveCSS("opacity", "1");
  expect(await text.boundingBox()).toEqual(before);
  await details.click();
  await expect(details).toHaveAttribute("aria-expanded", "true");
  await point(page, line, 128);
  await expect(remove).toHaveCSS("opacity", "0");
  await text.click({ position: { x: before.width - 65, y: 15 } });
  const input = line.getByLabel("Edit task");
  await expect(input).toBeFocused();
  await point(page, line, 12);
  await expect(dots).toHaveCSS("opacity", "0");
  await expect(remove).toHaveCSS("opacity", "0");
  expect((await input.boundingBox())!.width).toBeGreaterThanOrEqual(before.width);
  await input.press("Escape");
});

test("keyboard focus, menus and delete confirmation keep actions reachable", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  const line = page.locator('[data-todo-id="sample"] .task-line');
  const priority = line.getByRole("button", { name: /Priority and focus/ });
  await line.getByRole("button", { name: "Mark complete", exact: true }).focus();
  await page.keyboard.press("Tab");
  const details = line.getByRole("button", { name: "Add details" });
  await expect(details).toBeFocused();
  await expect(priority).toHaveCSS("opacity", "1");
  await priority.press("Enter");
  await page.mouse.move(0, 0);
  await expect(page.getByRole("button", { name: /Focus now/ })).toBeVisible();
  await expect(details).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(priority).toBeFocused();
  await point(page, line, 10);
  await line.getByRole("button", { name: "Delete todo" }).click();
  await page.mouse.move(0, 0);
  await line.getByRole("button", { name: "Cancel delete" }).click();
  await page.mouse.move(0, 0);
  const remove = line.getByRole("button", { name: "Delete todo" });
  await expect(remove).toHaveCSS("opacity", "0");
  await point(page, line, 12);
  await remove.click();
  await line.getByText(title).click();
  await expect(line.getByLabel("Edit task")).toBeFocused();
  await expect(line.getByRole("button", { name: "Confirm delete" })).toHaveCount(0, { timeout: 700 });
});

test("wrapped titles keep their indicators on the rule and subtasks have their own right edge", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop");
  await page.getByRole("button", { name: "5 days" }).click();
  const parent = page.locator('[data-todo-id="parent"]');
  const line = parent.locator(".task-line");
  const rule = parent.locator(".task-indicators");
  const before = (await rule.boundingBox())!;
  const row = (await line.boundingBox())!;
  expect(row.height).toBeGreaterThan(32);
  expect(before.y + before.height / 2).toBeCloseTo(row.y + row.height);
  await point(page, line, 10);
  await expect(line.getByRole("button", { name: "Delete todo" })).toHaveCSS("opacity", "1");
  expect(await rule.boundingBox()).toEqual(before);
  await rule.getByRole("button", { name: /Details:/ }).click();
  const sub = parent.locator("[data-subtask]").first();
  const down = sub.getByRole("button", { name: "Move subtask 1 down" });
  await point(page, sub, 96);
  await expect(sub.locator(".action-edge")).toHaveCSS("opacity", "1");
  await expect(down).toHaveCSS("opacity", "0");
  await point(page, sub, 10);
  await expect(down).toHaveCSS("opacity", "1");
  await expect(line.getByRole("button", { name: "Delete todo" })).toHaveCSS("opacity", "0");
  const field = sub.getByRole("textbox");
  await field.click();
  await point(page, sub, 12);
  await expect(down).toHaveCSS("opacity", "0");
  await field.press("Tab");
  await expect(down).toBeFocused();
  await expect(down).toHaveCSS("opacity", "1");
});
