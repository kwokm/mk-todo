import { test, expect } from "@playwright/test";
import { addDays, formatDateKey } from "../src/lib/utils";

test.describe("Navigation", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("centers MK-TODO when the header has room for it", async ({ page }) => {
    const logo = page.locator("header").getByText("MK-").locator("..");
    const width = page.viewportSize()!.width;
    if (width < 460) {
      await expect(logo).toBeHidden();
      return;
    }
    await expect(logo).toHaveText("MK-TODO*");
    const box = (await logo.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(1);
  });

  test("has a TODAY button", async ({ page }) => {
    await expect(page.getByRole("button", { name: /today/i })).toBeVisible();
  });

  test("has day navigation arrows", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Previous day" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next day" })).toBeVisible();
  });

  test("navigates forward with next day button", async ({ page }, info) => {
    const days = page.locator('[data-container-id^="day:"]');
    const mobile = info.project.name === "mobile";
    const today = new Date();
    await expect(days).toHaveCount(mobile ? 1 : 3);
    await page.getByRole("button", { name: "Next day" }).click();
    await expect(days.first()).toHaveAttribute("data-container-id",
      `day:${formatDateKey(addDays(today, mobile ? 1 : 0))}`);
  });

  test("has a date picker button", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Pick a date" })).toBeVisible();
  });

  test("top bar controls have 44px targets", async ({ page }) => {
    const header = page.locator("header");
    if (page.viewportSize()!.width >= 1024) {
      await expect(header.getByRole("group", { name: "Calendar view" })).toBeVisible();
    }
    for (const button of await header.getByRole("button").all()) {
      if (!(await button.isVisible())) continue;
      const box = (await button.boundingBox())!;
      const name =
        (await button.getAttribute("aria-label")) ?? (await button.textContent()) ?? undefined;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
  });

  test("opens calendar popover on date picker click", async ({ page }) => {
    await page.getByRole("button", { name: "Pick a date" }).click();
    // Calendar popover should appear
    await expect(page.locator("table")).toBeVisible();
  });
});
