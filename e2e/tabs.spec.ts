import { test, expect } from "@playwright/test";

test("keyboard reordering rolls back on failure and preserves selection", async ({ page }) => {
  await page.route("**/api/tabs/reorder", (route) =>
    route.fulfill({ status: 409, json: { error: "Tabs changed" } })
  );
  await page.goto("/");
  const labels = page.locator("[data-category] > button:first-child");
  await expect(labels.first()).toBeVisible();
  const original = await labels.allTextContents();
  await labels.first().press("Alt+ArrowRight");
  await expect(page.getByText("Couldn’t save tab order")).toBeVisible();
  await expect(labels).toHaveText(original);
  await expect(labels.first()).toHaveAttribute("aria-current", "true");
});

test.describe("mobile category gestures", () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  test("hold to reorder, swipe to scroll, tap to select", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "Use Chromium with phone touch emulation");
    let tabs = ["Home", "Work", "Travel", "Things to read", "Shopping"].map((name, i) => ({
      name,
      id: String(i),
      sortOrder: i,
    }));
    await page.route("**/api/tabs", (route) => route.fulfill({ json: tabs }));
    await page.route("**/api/tabs/reorder", (route) => {
      const { tabIds } = route.request().postDataJSON();
      tabs = tabIds.map((id: string) => tabs.find((t) => t.id === id));
      return route.fulfill({ json: { tabIds } });
    });
    await page.goto("/");
    const session = await page.context().newCDPSession(page);
    const labels = page.locator("[data-category] > button:first-child");
    await expect(labels.first()).toHaveText("Home");
    const swipe = async (hold: boolean) => {
      const from = (await labels.nth(1).boundingBox())!;
      const y = from.y + from.height / 2;
      const x = from.x + from.width / 2;
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      if (hold) await expect(page.locator("[data-category]").nth(1)).toHaveCSS("z-index", "10");
      for (let i = 1; i <= 10; i++) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x - i * 11, y }],
        });
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await swipe(true);
    await expect(labels.first()).toHaveText("Work");
    await expect(labels.nth(1)).toHaveAttribute("aria-current", "true");
    await labels.first().tap();
    await expect(labels.first()).toHaveAttribute("aria-current", "true");
    await swipe(false);
    await expect.poll(async () => (await labels.first().boundingBox())!.x).toBeLessThan(0);
    await expect(labels).toHaveText(["Work", "Home", "Travel", "Things to read", "Shopping"]);
  });
});
