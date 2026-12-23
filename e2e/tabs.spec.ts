import { localMcp } from "./localMcp";
import { test, expect } from "@playwright/test";

test.describe("Tabs", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("shows default tabs @desktop", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Not visible directly on mobile");
    // Wait for tabs to load
    await expect(page.getByText("UNDERLYING")).toBeVisible();
    await expect(page.getByText("THOUGHTS")).toBeVisible();
    await expect(page.getByText("PLANNING")).toBeVisible();
  });

  test("can switch between tabs @desktop", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Need bottom sheet interaction on mobile");
    await page.getByText("THOUGHTS").click();
    // Tab should become active (indicated by underline styling)
    await page.waitForTimeout(300);
    // Verify the tab area is responsive
    await expect(page.getByText("THOUGHTS")).toBeVisible();
  });

  test("has add tab button @desktop", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Not directly accessible on mobile");
    await expect(page.getByRole("button", { name: "Add tab" }).first()).toBeVisible();
  });

  test("has delete tab buttons @desktop", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Not directly accessible on mobile");
    const deleteButtons = page.getByRole("button", { name: /Delete .* tab/ });
    // Tabs load async; poll instead of counting a snapshot.
    await expect.poll(() => deleteButtons.count()).toBeGreaterThanOrEqual(3);
  });
});

test("dragging a category keeps the initial selection and shares the order with MCP", async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== "desktop" || process.env.MK_TODO_ISOLATED_TABS !== "1",
    "Only reorder global tabs on an isolated local database");
  const call = localMcp(page.request, baseURL);
  const path = "/api/tabs/reorder";
  const tabs = page.locator("[data-category]");
  const original = ["underlying", "thoughts", "planning"];
  const changed = ["planning", "underlying", "thoughts"];
  const order = () => tabs.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-category")));
  const post = (tabIds: string[]) => page.request.post(path, { data: { tabIds } });
  await page.goto("/");
  await expect.poll(order).toEqual(original);
  const selected = page.getByRole("button", { name: "UNDERLYING", exact: true });
  const planning = page.getByRole("button", { name: "PLANNING", exact: true });
  try {
    const start = (await planning.boundingBox())!;
    const end = (await selected.boundingBox())!;
    const saved = page.waitForResponse(r => r.url().endsWith(path));
    await page.mouse.move(start.x + start.width / 2, start.y + 15);
    await page.mouse.down();
    await page.mouse.move(end.x + 20, end.y + 15, { steps: 16 });
    await page.mouse.up();
    expect((await saved).ok()).toBe(true);
    await expect.poll(order).toEqual(changed);
    await expect(selected).toHaveAttribute("aria-current", "true");
    expect((await call("list_destinations")).tabs.map((t: {id:string}) => t.id)).toEqual(changed);
    expect((await post(["underlying", "planning"])).status()).toBe(409);
    expect((await post(["underlying", "planning", "missing"])).status()).toBe(409);
    await page.reload();
    await expect.poll(order).toEqual(changed);
    await expect(planning).toHaveAttribute("aria-current", "true");
    await call("reorder_tabs", { tabIds: original });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(order, {timeout: 12000}).toEqual(original);
    await expect(planning).toHaveAttribute("aria-current", "true");
    const keyboardSave = page.waitForResponse(r => r.url().endsWith(path));
    await selected.press("Alt+ArrowRight");
    expect((await keyboardSave).ok()).toBe(true);
    await expect.poll(order).toEqual(["thoughts", "underlying", "planning"]);
    await expect(selected).toBeFocused();
    await expect(planning).toHaveAttribute("aria-current", "true");
  } finally {
    await post(original);
  }
});

test("keyboard reordering rolls back on failure and preserves selection", async ({ page }) => {
  await page.route("**/api/tabs/reorder", route => route.fulfill({ status: 409, json: { error: "Tabs changed" } }));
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
      name, id: String(i), sortOrder: i,
    }));
    await page.route("**/api/tabs", route => route.fulfill({ json: tabs }));
    await page.route("**/api/tabs/reorder", route => {
      const { tabIds } = route.request().postDataJSON();
      tabs = tabIds.map((id: string) => tabs.find(t => t.id === id));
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
      await session.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x, y}]});
      if (hold) await expect(page.locator("[data-category]").nth(1)).toHaveCSS("z-index", "10");
      for (let i = 1; i <= 10; i++) {
        await session.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: x - i * 11, y}]});
      }
      await session.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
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
