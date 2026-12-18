import { test, expect } from "@playwright/test";
import { formatDateKey, addDays } from "../src/lib/utils";
import { emptyNote, type DailyNote } from "../src/lib/notes";

test("write Markdown, bookmark, navigate, search and reopen a daily note", async ({
  page,
}) => {
  const today = formatDateKey(new Date()),
    old = formatDateKey(addDays(new Date(), -42));
  const notes: Record<string, DailyNote> = {
    [old]: { ...emptyNote(old), markdown: "A quiet morning", version: "v1" },
  };
  await page.route("**/api/notes*", (route) => {
    if (route.request().method() === "PUT") {
      const data = route.request().postDataJSON();
      notes[data.date] = { ...data, version: "saved" };
      return route.fulfill({ json: notes[data.date] });
    }
    return route.fulfill({ json: { notes: Object.values(notes) } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Daily notes" });
  const editor = panel.getByRole("textbox", { name: "Today notes" });
  await editor.click();
  await page.keyboard.type("## First draft");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Remember this?");
  await expect(page.getByRole("dialog", { name: "Cheatsheet" })).toHaveCount(0);
  await expect(editor).toContainText("Remember this?");
  await expect(
    panel.getByRole("button", { name: "Reading preview" }),
  ).toHaveCount(0);
  await panel
    .getByRole("button", { name: "Bookmark " + today, exact: true })
    .click();
  await expect(panel.getByText("First draft", { exact: true })).toBeVisible();
  await expect.poll(() => notes[today]?.bookmarked).toBe(true);
  await panel.getByRole("button", { name: "Browse dates" }).click();
  await expect(page.locator(".bookmarked-day")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Find in notes" }).click();
  await panel.getByPlaceholder("Find in notes").fill("quiet");
  await expect(panel.locator(".here")).toHaveText("quiet");
  await panel.getByRole("button", { name: "Close find" }).click();
  await panel.getByRole("button", { name: "Browse dates" }).click();
  await expect(page.locator(".has-note").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await panel.getByRole("button", { name: "Bookmarked days" }).click();
  await page.getByRole("button", { name: /Remember this/ }).click();
  await expect(editor).toContainText("Remember this");
  await panel.getByRole("button", { name: "Unbookmark " + today }).click();
  await expect.poll(() => notes[today]?.bookmarked).toBe(false);
  await panel.getByRole("button", { name: "Browse dates" }).click();
  await expect(page.locator(".bookmarked-day")).toHaveCount(0);
});

test("create a task from a passage and undo without changing the source", async ({
  page,
}) => {
  const today = formatDateKey(new Date());
  const text = "Bring a prototype";
  const note = { ...emptyNote(today), markdown: text, version: "v1" };
  await page.route("**/api/notes*", (route) =>
    route.fulfill({ json: { notes: [note] } }),
  );
  let created = false,
    deleted = false;
  await page.route("**/api/todos/**", (route) => {
    const req = route.request();
    const task = {
      id: "test-note-task",
      text,
      completed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (req.method() === "POST" && req.url().endsWith("/day/" + today)) {
      expect(req.postDataJSON()).toEqual({ text, noteDate: today });
      created = true;
      return route.fulfill({ json: task, status: 201 });
    }
    if (req.method() === "DELETE" && req.url().endsWith("/test-note-task")) {
      expect(req.postDataJSON()).toEqual({ source: "day:" + today });
      deleted = true;
      return route.fulfill({ json: { success: true } });
    }
    if (req.method() === "GET")
      return route.fulfill({
        json: { date: today, todos: created && !deleted ? [task] : [] },
      });
    return route.abort();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Today notes" });
  await expect(editor).toHaveText(text);
  await editor.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Home");
  await page.getByRole("button", { name: "Create task" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toHaveValue(text);
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect.poll(() => created).toBe(true);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => deleted).toBe(true);
  if (!(await editor.isVisible()))
    await page.getByRole("button", { name: "Notes", exact: true }).click();
  await expect(editor).toHaveText(text);
});

test("confirm a note deletion, cancel it, then undo with the bookmark intact", async ({
  page,
}) => {
  const date = formatDateKey(addDays(new Date(), -1));
  const original = {
    ...emptyNote(date),
    markdown: "Keep this memory",
    version: "saved",
    bookmarked: true,
  };
  let saved: DailyNote = original;
  await page.route("**/api/notes*", (route) => {
    if (route.request().method() === "PUT") {
      const doc = route.request().postDataJSON();
      if (doc.version !== saved.version)
        return route.fulfill({ status: 409, json: { error: "conflict" } });
      saved = doc.markdown ? { ...doc, version: "restored" } : emptyNote(date);
      return route.fulfill({ json: saved });
    }
    return route.fulfill({ json: { notes: saved.markdown ? [saved] : [] } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Daily notes" });
  const row = panel.locator('[data-note-date="' + date + '"]');
  const remove = row.getByRole("button", { name: "Delete note" });
  await remove.click();
  await expect(
    row.getByRole("button", { name: "Confirm delete" }),
  ).toBeVisible();
  await row.getByRole("button", { name: "Cancel delete" }).click();
  expect(saved).toEqual(original);
  await remove.click();
  await row.getByRole("button", { name: "Confirm delete" }).click();
  await expect(row).toHaveCount(0);
  await expect.poll(() => saved.version).toBeNull();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row).toContainText(original.markdown);
  await expect(
    row.getByRole("button", { name: "Unbookmark " + date }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(saved.version).toBe("restored");
});
