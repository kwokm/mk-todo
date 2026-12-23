import { expect, test } from "@playwright/test";

test("first click puts the caret after get, including with hidden markers", async ({ page }, info) => {
  const day = "2094-07-11";
  await page.clock.setFixedTime(new Date(`${day}T12:00:00`));
  const ids: string[] = [];
  try {
    for (const [text, offset] of [
      ["get 5k out of block stock", 3],
      ["!5 **get** the tickets", 5],
      ["# get supplies", 5],
    ] as const) {
      const res = await page.request.post(`/api/todos/day/${day}`, { data: { text } });
      expect(res.ok()).toBe(true);
      const { id } = await res.json();
      ids.push(id);
      await page.goto("/");
      const row = page.locator(`[data-todo-id="${id}"]`);
      const title = row.locator("span.cursor-text");
      const column = page.locator(`[data-container-id="day:${day}"]`);
      await column.locator(".empty-line").first().click();
      const draft = column.getByLabel("New task");
      const marker = await draft.evaluate((input) => getComputedStyle(input.parentElement!).borderLeft);
      await draft.press("Escape");
      await title.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      const { x, y } = await title.evaluate((el) => {
        const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, 3);
        const rect = range.getBoundingClientRect();
        return { x: rect.right, y: rect.top + rect.height / 2 };
      });
      if (info.project.name === "mobile") await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      const input = row.getByLabel("Edit task");
      await expect(input).toBeFocused();
      await expect(input).toHaveCSS("border-left", marker);
      await expect(input).toHaveCSS("border-right-width", "0px");
      await expect(input).toHaveCSS("box-shadow", "none");
      expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
        offset,
        offset,
      ]);
      await page.keyboard.insertText(" more");
      await expect(input).toHaveValue(text.replace("!5 ", "").replace("get", "get more"));
      await page.keyboard.press("Escape");
    }
  } finally {
    for (const id of ids) {
      expect((await page.request.delete(`/api/todos/${id}`, { data: { source: `day:${day}` } })).ok()).toBe(true);
    }
  }
});
