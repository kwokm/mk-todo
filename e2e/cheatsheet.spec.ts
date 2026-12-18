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

test("the header has balanced optical margins and full touch targets", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile");
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 360, 390, 430, 460]) {
    await page.setViewportSize({ width, height: 740 });
    const header = page.locator("header").first();
    const {left, right, targets, fits} = await header.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector("button")!);
      const icons = [...el.querySelectorAll("button")].filter(b => b.offsetWidth);
      return {
        left: range.getBoundingClientRect().left,
        right: innerWidth - el.querySelector("#toggle-notes svg")!.getBoundingClientRect().right,
        targets: icons.every((b, i) => b.offsetHeight >= 44 && b.offsetWidth >= 44 &&
          (!i || b.getBoundingClientRect().left >= icons[i-1].getBoundingClientRect().right - 1)),
        fits: el.scrollWidth <= el.clientWidth,
      };
    });
    expect(fits && targets).toBe(true);
    expect(left).toBeGreaterThanOrEqual(width >= 360 ? 18 : 10);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(5);
  }
});
