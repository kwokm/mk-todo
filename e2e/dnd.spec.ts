import { test, expect, type Page } from "@playwright/test";

/**
 * Drag-and-drop against real columns. Test todos are seeded via the API on
 * future days (today+1 / today+2, empty in normal use), tagged with a
 * unique marker, and deleted afterwards — the suite never touches other
 * todos.
 */

function dateKey(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Each test gets its own day(s): fullyParallel workers sharing a day would
// contaminate each other via full-list reorder writes.
const DAY_A = dateKey(1);
const DAY_B = dateKey(2);
const DAY_C = dateKey(3);

async function seedTodo(page: Page, day: string, text: string): Promise<string> {
  const res = await page.request.post(`/api/todos/day/${day}`, {
    data: { text },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as string;
}

async function dayTodoIds(page: Page, day: string): Promise<string[]> {
  const res = await page.request.get(`/api/todos/day/${day}`);
  const body = (await res.json()) as { todos: { id: string }[] };
  return body.todos.map((t) => t.id);
}

async function deleteTodo(page: Page, id: string, days: string[]) {
  // zrem from every possible day so no ghost zset member survives a
  // failed drag; the todo hash itself is deleted on the first call.
  for (const day of days) {
    await page.request.delete(`/api/todos/${id}`, {
      data: { source: `day:${day}` },
    });
  }
}

async function dragRowTo(page: Page, todoId: string, containerId: string) {
  const row = page
    .locator(`[data-todo-id="${todoId}"]`)
    .filter({ visible: true })
    .first();
  const target = page
    .locator(`[data-container-id="${containerId}"]`)
    .filter({ visible: true })
    .first();

  const from = await row.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("drag endpoints not visible");

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // dnd-kit's MouseSensor activates after 5px of travel; interpolate.
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 20 });
  await page.mouse.move(to.x + to.width / 2, to.y + 64, { steps: 5 });
  await page.mouse.up();
}

test.describe("Todo drag and drop", () => {
  test.beforeEach(async ({ page: _page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Mouse-drag flows are desktop-only");
  });

  test("dragging a todo to another day moves it", async ({ page }) => {
    const marker = `e2e-drag-${Date.now()}`;
    const id = await seedTodo(page, DAY_A, marker);

    try {
      await page.goto("/");
      await page.locator(`[data-todo-id="${id}"]`).filter({ visible: true }).first().waitFor();

      await dragRowTo(page, id, `day:${DAY_B}`);

      await expect
        .poll(async () => dayTodoIds(page, DAY_B), { timeout: 5000 })
        .toContain(id);
      expect(await dayTodoIds(page, DAY_A)).not.toContain(id);
    } finally {
      await deleteTodo(page, id, [DAY_A, DAY_B]);
    }
  });

  test("dragging within a day reorders", async ({ page }) => {
    const marker = `e2e-reorder-${Date.now()}`;
    const first = await seedTodo(page, DAY_C, `${marker}-1`);
    const second = await seedTodo(page, DAY_C, `${marker}-2`);

    try {
      await page.goto("/");
      const firstRow = page
        .locator(`[data-todo-id="${first}"]`)
        .filter({ visible: true })
        .first();
      await firstRow.waitFor();

      const secondRow = page
        .locator(`[data-todo-id="${second}"]`)
        .filter({ visible: true })
        .first();
      const from = await firstRow.boundingBox();
      const to = await secondRow.boundingBox();
      if (!from || !to) throw new Error("rows not visible");

      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height - 2, { steps: 15 });
      await page.mouse.up();

      await expect
        .poll(async () => {
          const ids = await dayTodoIds(page, DAY_C);
          return ids.indexOf(second) < ids.indexOf(first);
        }, { timeout: 5000 })
        .toBe(true);
    } finally {
      await deleteTodo(page, first, [DAY_C]);
      await deleteTodo(page, second, [DAY_C]);
    }
  });
});
