import { test, expect, type Page } from "@playwright/test";

type Created = { id: string; source: string };

let created: Created[] = [];

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

test.afterEach(async ({ page }) => {
  for (const { id, source } of created) {
    await page.request.delete(`/api/todos/${id}`, { data: { source } });
  }
  created = [];
});

/**
 * Seed a todo in the last list of the first tab that has lists, and return
 * another tab's name to switch to first — so picking the result has to
 * change tab and scroll to a list that starts off screen.
 */
async function seedListTodo(page: Page, text: string) {
  const tabs: { id: string; name: string }[] = await (
    await page.request.get("/api/tabs")
  ).json();
  for (const tab of tabs) {
    const lists: { id: string }[] = await (
      await page.request.get(`/api/tabs/${tab.id}/lists`)
    ).json();
    if (!lists.length) continue;
    const list = lists[lists.length - 1];
    const res = await page.request.post(`/api/todos/list/${tab.id}/${list.id}`, {
      data: { text },
    });
    const todo = await res.json();
    created.push({ id: todo.id, source: `list:${tab.id}:${list.id}` });
    const elsewhere = tabs.find((t) => t.id !== tab.id);
    return { id: todo.id as string, otherTabName: elsewhere?.name };
  }
  test.skip(true, "Needs a tab with at least one list");
  throw new Error("unreachable");
}

async function searchAndPick(page: Page, text: string) {
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const input = page.getByRole("combobox", { name: "Search" });
  await input.fill(text);
  await expect(page.getByRole("option", { name: new RegExp(text) })).toBeVisible();
  await input.press("Enter");
}

test.describe("Search", () => {
  test("TopBar button opens search and Escape returns focus to it", async ({ page }) => {
    await page.goto("/");
    const button = page.getByRole("button", { name: "Search", exact: true });
    // Keyboard-open: WebKit doesn't focus buttons on click.
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test("picking a list result switches tab and brings the todo into view", async ({
    page,
  }, testInfo) => {
    const text = `e2e-search-${testInfo.project.name}-${uid()}`;
    const { id, otherTabName } = await seedListTodo(page, text);
    await page.goto("/");
    if (otherTabName) await page.getByText(otherTabName, { exact: true }).click();
    await searchAndPick(page, text);
    await expect(page.locator(`[data-todo-id="${id}"]`)).toBeInViewport();
  });

  test("search reveals a completed result without saving an expansion", async ({ page }) => {
    const text = `e2e-search-done-${uid()}`;
    const { id } = await seedListTodo(page, text);
    const response = await page.request.patch(`/api/todos/${id}`, { data: { completed: true } });
    expect(response.ok()).toBe(true);
    await page.goto("/");
    const row = page.locator(`[data-todo-id="${id}"]`);
    const group = page.locator('[data-container-id^="list:"]').getByRole("button", { name: /^\d+ completed$/ }).last();
    await expect(group).toHaveAttribute("aria-expanded", "false");
    await expect(row).toBeHidden();
    await searchAndPick(page, text);
    await expect(row).toBeInViewport();
    await page.reload();
    await expect(group).toHaveAttribute("aria-expanded", "false");
    await expect(row).toBeHidden();
  });

  test("a list result opens the collapsed mobile sheet", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "Bottom sheet is mobile-only");
    const text = `e2e-search-sheet-${uid()}`;
    const { id, otherTabName } = await seedListTodo(page, text);
    await page.goto("/");
    if (otherTabName) await page.getByText(otherTabName, { exact: true }).click();
    // Tap the handle: half → full → collapsed.
    const handle = page.locator(".rounded-t-xl > .cursor-grab");
    await handle.click();
    await handle.click();
    await expect(page.locator(".rounded-t-xl")).toHaveCSS("height", "80px");
    await searchAndPick(page, text);
    await expect(page.locator(`[data-todo-id="${id}"]`)).toBeInViewport();
  });
});

test.describe("Palette commands", () => {
  async function openPalette(page: Page) {
    await page.getByRole("button", { name: "Search", exact: true }).click();
    return page.getByRole("combobox", { name: "Search" });
  }

  test("lists Today, New todo and every tab before you type", async ({ page }) => {
    const tabs: { name: string }[] = await (await page.request.get("/api/tabs")).json();
    await page.goto("/");
    await openPalette(page);
    const commands = page.getByRole("group", { name: "Commands" }).getByRole("option");
    await expect(commands).toHaveCount(2 + tabs.length);
    await expect(commands.first()).toHaveAttribute("aria-selected", "true");
  });

  test("Today returns the calendar to today", async ({ page }, info) => {
    // Each column shows its heading once its own todos load, so the first
    // heading on screen can briefly belong to a later, faster day.
    const today = new Date()
      .toLocaleDateString("en-US", { weekday: "long" })
      .toUpperCase();
    await page.goto("/");
    const selectedDay = page.locator(".font-heading.text-2xl").nth(info.project.name === "mobile" ? 0 : 1);
    await expect(selectedDay).toHaveText(today);
    await page.getByRole("button", { name: "Next day" }).click();
    await expect(selectedDay).not.toHaveText(today);

    const input = await openPalette(page);
    await input.fill("today");
    await expect(page.getByRole("option", { name: /^Today/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await input.press("Enter");
    await expect(selectedDay).toHaveText(today);
  });

  test("a tab command switches tab and opens the collapsed sheet", async ({
    page,
  }, testInfo) => {
    const tabs: { name: string }[] = await (await page.request.get("/api/tabs")).json();
    test.skip(tabs.length < 2, "Needs a second tab");
    const target = tabs[1].name;
    await page.goto("/");
    const sheet = page.locator(".rounded-t-xl");
    if (testInfo.project.name === "mobile") {
      const handle = page.locator(".rounded-t-xl > .cursor-grab");
      await handle.click();
      await handle.click();
      await expect(sheet).toHaveCSS("height", "80px");
    }

    const input = await openPalette(page);
    await input.fill(target.toLowerCase());
    await page.getByRole("option", { name: new RegExp(`^${target}\\b.*Tab`) }).click();
    await expect(page.getByRole("button", { name: target, exact: true })).toHaveAttribute(
      "aria-current",
      "true"
    );
    if (testInfo.project.name === "mobile") {
      await expect(sheet).not.toHaveCSS("height", "80px");
    }
  });

  test("New todo opens a line on today and keeps focus there", async ({ page }) => {
    await page.goto("/");
    const today = page.locator('.font-heading.text-\\[\\#9333ea\\]');
    await expect(today).toBeVisible();
    // Move far enough that today is outside the centered grid.
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: "Next day" }).click();
    }
    await expect(today).toHaveCount(0);
    const input = await openPalette(page);
    await input.fill("new");
    await input.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const focused = page.locator("input:focus");
    await expect(focused).toBeVisible();
    await expect(focused).not.toHaveAttribute("role", "combobox");
    await focused.press("Escape");
  });
});

test("jumps to an unpopulated calendar date with Enter", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const input = page.getByRole("combobox", { name: "Search" });
  await input.fill("December 16, 2041");
  await expect(page.getByRole("option", { name: /Dec 16, 2041/ })).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");
  await expect(page.locator('[data-container-id="day:2041-12-16"]')).toBeInViewport();
});

test("a list title reveals its column from another tab", async ({ page }, info) => {
  const tabs: { id: string; name: string }[] = await (await page.request.get("/api/tabs")).json();
  for (const tab of tabs) {
    const lists: { id: string; name: string }[] = await (
      await page.request.get(`/api/tabs/${tab.id}/lists`)
    ).json();
    const list = lists.at(-1);
    const other = tabs.find((t) => t.id !== tab.id);
    if (!list || !other) continue;
    await page.goto("/");
    await page.getByRole("button", { name: other.name, exact: true }).click();
    if (info.project.name === "mobile") {
      const handle = page.locator(".rounded-t-xl > .cursor-grab");
      await handle.click();
      await handle.click();
      await expect(page.locator(".rounded-t-xl")).toHaveCSS("height", "80px");
    }
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("combobox").fill(list.name.toLowerCase());
    await page.getByRole("option").filter({ has: page.getByText(list.name, { exact: true }) })
      .filter({ has: page.getByText(tab.name, { exact: true }) }).last().click();
    await expect(page.locator(`[id="list-title:${tab.id}:${list.id}"]`)).toBeInViewport();
    return;
  }
  test.skip(true, "Requires two tabs and a list");
});
