import { expect, test } from "@playwright/test";
import { addDays, formatDateKey } from "../src/lib/utils";

test("completing yesterday's task refreshes today's count without a reload", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Keep both days visible together");
  const yesterday = formatDateKey(addDays(new Date(), -1));
  const created = await page.request.post(`/api/todos/day/${yesterday}`, {
    data: { text: `e2e-count-${crypto.randomUUID()}` },
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  try {
    // Measure the existing backlog without moving any of it.
    const initial = page.waitForResponse((r) => r.url().includes("/api/todos/rollover?"));
    await page.goto("/");
    const { todos } = await (await initial).json();
    expect(todos.some((todo: { id: string }) => todo.id === id)).toBe(true);
    const pill = page.getByRole("button", { name: /unfinished from earlier/ });
    await expect(pill).toHaveText(`${todos.length} unfinished from earlier`);
    await page.getByRole("button", { name: "Previous day" }).click();
    const row = page.locator(`[data-todo-id="${id}"]`).filter({ visible: true });
    await row.getByRole("button", { name: "Mark complete" }).click();
    await expect(row).toBeHidden();
    await expect(page.locator(`[data-container-id="day:${yesterday}"]`).getByRole("button", {name:/^\d+ completed$/}).last()).toBeVisible();
    if (todos.length === 1) await expect(pill).toHaveCount(0);
    else await expect(pill).toHaveText(`${todos.length - 1} unfinished from earlier`);
  } finally {
    const deleted = await page.request.delete(`/api/todos/${id}`, {
      data: { source: `day:${yesterday}` },
    });
    expect(deleted.ok()).toBe(true);
  }
});
