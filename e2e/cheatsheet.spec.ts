import { expect, test } from "@playwright/test";

test("cheatsheet fits the header and keeps shortcuts inside the dialog", async ({ page }, info) => {
  await page.goto("/");
  const header = page.locator("header").first();
  const trigger = header.getByRole("button", { name: "Cheatsheet" });
  const dialog = page.getByRole("dialog", { name: "Cheatsheet" });
  const widths = info.project.name === "mobile" ? [320, 360, 375, 390] : [page.viewportSize()!.width];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 680 });
    await expect(trigger).toBeVisible();
    await expect.poll(() => header.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    if (info.project.name === "mobile") await trigger.tap();
    else await trigger.click();
    await expect(dialog).toBeVisible();
    const body = dialog.getByRole("region");
    expect(await body.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog", {name:"Search"})).toHaveCount(0);
    await dialog.getByText("[title](url)", {exact:true}).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole("button", { name: "Close cheatsheet" })).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close cheatsheet" }).click();
  await expect(dialog).toHaveCount(0);
});
