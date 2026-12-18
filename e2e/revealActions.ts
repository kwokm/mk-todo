import { expect, type Locator } from "@playwright/test";

// Touch controls are always present. A mouse must approach from the right
// before moving left to a specific action, just as it would in the app.
export async function revealActions(line: Locator) {
  await line.scrollIntoViewIfNeeded();
  if (!(await line.locator(".action-edge").isVisible())) return;
  const width = await line.evaluate((el) => el.clientWidth);
  await line.hover({ position: { x: width - 12, y: 16 } });
  await expect(line.locator(".row-actions button:not(.rule-control):enabled").first()).toHaveCSS(
    "pointer-events",
    "auto",
  );
}
