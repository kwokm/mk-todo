import { expect, test } from "@playwright/test";
import { addDays, formatDateKey } from "../src/lib/utils";

test("preview, complete in place, move one and move the remaining tasks", async ({ page }) => {
  const today = formatDateKey(new Date());
  const seeded = new Map<string, string>();
  const dialog = page.getByRole("dialog", { name: "Unfinished from earlier" });
  const row = (id: string) => dialog.locator(`[data-rollover-id="${id}"]`);
  const inToday = (id: string) => page.locator(`[data-todo-source="day:${today}"][data-todo-id="${id}"]`);

  // Keep real and parallel tasks out of the preview. Independently gate all
  // bulk writes, so even a broken preview can't sweep the user's backlog.
  await page.route(/\/api\/todos\/rollover\?/, async (route) => {
    const response = await route.fetch();
    const { todos } = await response.json();
    await route.fulfill({ response, json: { todos: todos.filter((t: { id: string }) => seeded.has(t.id)) } });
  });
  await page.route("**/api/todos/rollover", async (route) => {
    const { moves, toSource } = route.request().postDataJSON();
    if (toSource !== `day:${today}` || moves.some((m: { todoId: string }) => !seeded.has(m.todoId))) {
      return route.abort();
    }
    await route.continue();
  });

  try {
    for (const offset of [-2, -1, -1]) {
      const date = formatDateKey(addDays(new Date(), offset));
      const created = await page.request.post(`/api/todos/day/${date}`, {
        data: { text: `e2e-rollover-${crypto.randomUUID()}` },
      });
      expect(created.ok()).toBe(true);
      seeded.set((await created.json()).id, date);
    }
    const [first, second, third] = seeded.keys();
    await page.goto("/");
    await page.getByRole("button", { name: "3 unfinished from earlier" }).click();
    await expect(dialog.getByRole("heading", { name: "Yesterday" })).toBeVisible();
    const check = page.waitForResponse((r) => r.url().endsWith(`/api/todos/${first}`) && r.request().method() === "PATCH");
    await row(first).getByRole("checkbox").click();
    expect((await check).ok()).toBe(true);
    await expect(row(first).getByRole("checkbox")).toBeChecked();
    await row(second).getByRole("button", { name: "Move to today" }).click();
    await expect(page.getByText("Moved 1 unfinished todo to today").first()).toBeVisible();
    await expect(inToday(second)).toBeAttached();
    await expect(dialog).toBeVisible();
    const undo = async (count: number) => {
      const response = page.waitForResponse((r) => r.url().endsWith("/api/todos/undo"));
      await page.getByRole("button", { name: "Undo", exact: true }).first().click();
      expect((await (await response).json()).restored).toBe(count);
    };
    await undo(1);
    await expect(row(second)).toBeVisible();
    await expect(inToday(second)).toHaveCount(0);
    await expect(dialog).toBeVisible();
    const moved = page.waitForResponse((r) => r.url().endsWith("/api/todos/rollover"));
    await dialog.getByRole("button", { name: "Move all to today" }).click();
    expect((await (await moved).json()).moved).toBe(2);
    await expect(dialog).toBeHidden();
    await expect(inToday(third)).toBeAttached();
    await expect(inToday(second)).toBeAttached();
    await expect(inToday(first)).toHaveCount(0);
    await expect(page.getByText("Moved 2 unfinished todos to today")).toBeVisible();
    await undo(2);
    await page.reload();
    await page.getByRole("button", { name: "2 unfinished from earlier" }).click();
    await expect(row(second)).toBeVisible();
    await expect(row(third)).toBeVisible();
    await expect(inToday(second)).toHaveCount(0);
    await expect(inToday(third)).toHaveCount(0);
  } finally {
    for (const [id, date] of seeded) {
      for (const day of [date, today]) {
        const res = await page.request.delete(`/api/todos/${id}`, { data: { source: `day:${day}` } });
        expect(res.ok()).toBe(true);
      }
    }
  }
});
