import { test, expect, type Page } from "@playwright/test";
import { addDays, formatDateKey } from "../src/lib/utils";

async function expectDays(page: Page, offsets: number[]) {
  const today = new Date();
  const days = page.locator('[data-container-id^="day:"]');
  await expect.poll(() => days.evaluateAll(columns =>
    columns.map(column => column.getAttribute("data-container-id"))
  )).toEqual(offsets.map(offset => `day:${formatDateKey(addDays(today, offset))}`));
}

test("opens on today with adjacent days only in the grid", async ({ page }, info) => {
  await page.goto("/");
  const mobile = info.project.name === "mobile";
  await expectDays(page, mobile ? [0] : [-1, 0, 1]);
  await expect(page.locator('.font-heading.text-\\[\\#9333ea\\]')).toBeVisible();
  const view = page.getByRole("group", { name: "Calendar view" });
  if (info.project.name !== "desktop") {
    await expect(view).toBeHidden();
  } else {
    await expect(view.getByRole("button", { name: "3 days", pressed: true })).toBeVisible();
  }
});

test("switching views keeps the selected date and remembers the choice", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Five days need a wide grid");
  await page.goto("/");
  await page.getByRole("button", { name: "Next day" }).click();
  await expectDays(page, [0, 1, 2]);

  const five = page.getByRole("button", { name: "5 days" });
  await five.click();
  await expectDays(page, [1, 2, 3, 4, 5]);
  await page.reload();
  await expect(five).toHaveAttribute("aria-pressed", "true");
  await expectDays(page, [0, 1, 2, 3, 4]);

  const three = page.getByRole("button", { name: "3 days" });
  await three.press("Space");
  await expect(three).toBeFocused();
  await expectDays(page, [-1, 0, 1]);
  await page.reload();
  await expectDays(page, [-1, 0, 1]);
});

test("the grid adapts to notes and narrow screens without losing the selection", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Resize a wide grid");
  await page.goto("/");
  const five = page.getByRole("button", { name: "5 days" });
  await five.click();
  await page.getByRole("button", { name: "Next week" }).click();
  await expectDays(page, [7, 8, 9, 10, 11]);
  const notes = page.getByRole("button", { name: "Notes", exact: true });
  await notes.click();
  await expectDays(page, [6, 7, 8]);
  await expect(five).toBeHidden();
  await notes.click();
  await expectDays(page, [7, 8, 9, 10, 11]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(five).toBeHidden();
  await expectDays(page, [7]);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectDays(page, [7, 8, 9, 10, 11]);
  await expect(five).toHaveAttribute("aria-pressed", "true");
});
