import { expect, test, type Locator, type Page } from "@playwright/test";

const date = "2097-12-06";
const title = "standardize slide-creator";

async function point(page: Page, line: Locator, inset: number) {
  const box = (await line.boundingBox())!;
  await page.mouse.move(box.x + box.width - inset, box.y + 15);
}

test("hover-edge actions reveal without shrinking titles, hide while editing, and stay keyboard-reachable", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Hover edge is desktop-only");
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await page.route(`**/api/todos/day/${date}*`, (route) =>
    route.fulfill({ json: { date, todos: [{ id: "sample", text: title, completed: false }] } })
  );
  await page.goto("/");
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator(".task-row")
    .evaluateAll((rows) => Promise.allSettled(rows.flatMap((row) => row.getAnimations().map((a) => a.finished))));

  const line = page.locator('[data-todo-id="sample"] .task-line');
  const text = line.getByText(title);
  const dots = line.locator(".action-edge");
  const remove = line.getByRole("button", { name: "Delete todo" });
  const row = (await line.boundingBox())!;
  const before = (await text.boundingBox())!;

  // Title spans the full row without reserving space for hidden actions.
  expect(row.x + row.width - before.x - before.width).toBeLessThanOrEqual(8);
  await point(page, line, 78);
  await expect(dots).toHaveCSS("opacity", "1");
  await expect(remove).toHaveCSS("opacity", "0");

  // Moving to the right edge reveals actions without shifting the title.
  await point(page, line, 12);
  await expect(remove).toHaveCSS("opacity", "1");
  await expect(dots).toHaveCSS("opacity", "0");
  expect(await text.boundingBox()).toEqual(before);

  // Editing hides actions so they never cover typed text.
  await text.click();
  const input = line.getByLabel("Edit task");
  await expect(input).toBeFocused();
  await point(page, line, 12);
  await expect(remove).toHaveCSS("opacity", "0");
  await input.press("Escape");

  // Keyboard focus still reveals row actions.
  await line.getByRole("button", { name: "Mark complete", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(line.getByRole("button", { name: "Add details" })).toBeFocused();
  await expect(line.getByRole("button", { name: /Priority and focus/ })).toHaveCSS("opacity", "1");
});
