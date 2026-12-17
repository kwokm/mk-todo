import { test, expect, type Page } from "@playwright/test";

/**
 * The fill below a column's fixed lines on tall viewports. Runs in today+4,
 * a day no other spec writes to, and deletes only the todos it created.
 */

function dateKey(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const DAY = dateKey(4);
const LINE = 32;

// Short enough to stay on one 32px line in a 1440px-wide day column.
function newMarker(kind: string) {
  return `e2e-${kind}-${Date.now().toString(36)}`;
}

async function cleanup(page: Page, marker: string) {
  // A draft saved on blur may still be in flight.
  await page.waitForLoadState("networkidle");
  const res = await page.request.get(`/api/todos/day/${DAY}`);
  const { todos } = (await res.json()) as { todos: { id: string; text: string }[] };
  for (const todo of todos.filter((t) => t.text.startsWith(marker))) {
    await page.request.delete(`/api/todos/${todo.id}`, {
      data: { source: `day:${DAY}` },
    });
  }
}

test.describe("Notebook fill", () => {
  // Tests that write share one day; in parallel, one page's refetch shifts
  // another's lines.
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Fill only shows on tall desktop columns");
    await page.setViewportSize({ width: 1440, height: 1400 });
    await page.goto("/");
    await page.waitForSelector(".font-heading");
  });

  function fill(page: Page) {
    return page.locator(`[data-container-id="day:${DAY}"] > .notebook-fill`);
  }

  test("hover highlights a single line, not the whole fill", async ({ page }) => {
    const box = await fill(page).boundingBox();
    if (!box || box.height < LINE * 5) throw new Error("fill too short to test");

    await page.mouse.move(box.x + 40, box.y + LINE * 2 + 10);

    const hover = fill(page).locator(".notebook-fill-hover");
    await expect(hover).toBeVisible();
    const band = await hover.boundingBox();
    expect(band?.height).toBe(LINE);
    expect(band?.y).toBeCloseTo(box.y + LINE * 2, 0);
    await expect(fill(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });

  test("clicking below the last line opens an input on that line", async ({ page }) => {
    const marker = newMarker("fill");
    try {
      const box = await fill(page).boundingBox();
      if (!box || box.height < LINE * 5) throw new Error("fill too short to test");

      await page.mouse.click(box.x + 40, box.y + LINE * 2 + 10);
      const input = page.locator("input:focus");
      await expect(input).toBeVisible();
      expect((await input.boundingBox())?.y).toBeCloseTo(box.y + LINE * 2, 0);

      // A draft saved by the next click must not swallow that click.
      await input.fill(`${marker} a`);
      await page.mouse.click(box.x + 40, box.y + LINE * 4 + 10);
      await expect(page.getByText(`${marker} a`)).toBeVisible();
      await expect(page.locator("input:focus")).toBeVisible();

      await page.keyboard.type(`${marker} b`);
      await page.keyboard.press("Enter");
      await expect(page.getByText(`${marker} b`)).toBeVisible();
    } finally {
      await page.keyboard.press("Escape");
      await cleanup(page, marker);
    }
  });

  test("clicking a line above an open fill input moves the input there", async ({ page }) => {
    const marker = newMarker("above");
    try {
      const box = await fill(page).boundingBox();
      if (!box || box.height < LINE * 5) throw new Error("fill too short to test");

      await page.mouse.click(box.x + 40, box.y + LINE * 4 + 10);
      const input = page.locator("input:focus");
      await expect(input).toBeVisible();
      await input.fill(marker);

      // The rows between row 13 and the input must survive the blur.
      await page.mouse.click(box.x + 40, box.y + LINE * 2 + 10);
      await expect(page.getByText(marker)).toBeVisible();
      await expect(input).toBeVisible();
      expect((await input.boundingBox())?.y).toBeCloseTo(box.y + LINE * 2, 0);
      await expect(input).toHaveValue("");
    } finally {
      await page.keyboard.press("Escape");
      await cleanup(page, marker);
    }
  });

  test("clicking inside the open input keeps the draft", async ({ page }) => {
    const box = await fill(page).boundingBox();
    if (!box || box.height < LINE * 5) throw new Error("fill too short to test");

    await page.mouse.click(box.x + 40, box.y + LINE * 2 + 10);
    const input = page.locator("input:focus");
    await input.fill("draft");
    await input.click();
    await expect(input).toHaveValue("draft");
    await page.keyboard.press("Escape");
  });

  test("leaving the fill hides the hover band", async ({ page }) => {
    const box = await fill(page).boundingBox();
    if (!box || box.height < LINE * 5) throw new Error("fill too short to test");

    const hover = fill(page).locator(".notebook-fill-hover");
    await page.mouse.move(box.x + 40, box.y + LINE * 2 + 10);
    await expect(hover).toBeVisible();
    await page.mouse.move(box.x + 40, box.y - LINE * 2);
    await expect(hover).toBeHidden();
  });

  test("hovering a partial last line does not grow the page", async ({ page }) => {
    const box = await fill(page).boundingBox();
    if (!box || box.height < LINE * 5) throw new Error("fill too short to test");

    // The hover band is a full line tall; on a partial last line it must
    // not push out the column's scroll area.
    const scrollHeights = () =>
      fill(page).evaluate((el) => {
        const heights: number[] = [];
        for (let node = el.parentElement; node; node = node.parentElement) {
          heights.push(node.scrollHeight);
        }
        return heights;
      });
    const before = await scrollHeights();
    await page.mouse.move(box.x + 40, box.y + box.height - 2);
    await expect(fill(page).locator(".notebook-fill-hover")).toBeVisible();
    expect(await scrollHeights()).toEqual(before);
  });

  test("clicking the line a saved draft takes opens the next line", async ({ page }) => {
    const marker = newMarker("draft");
    try {
      const first = page.locator(`[data-container-id="day:${DAY}"] > .empty-line`).first();
      const box = await first.boundingBox();
      if (!box) throw new Error("no empty line");

      await page.mouse.click(box.x + 40, box.y + LINE * 3 + 10);
      await page.locator("input:focus").fill(marker);
      // The saved draft takes the first line; the input moves below it.
      await page.mouse.click(box.x + 40, box.y + 10);

      await expect(page.getByText(marker)).toBeVisible();
      const input = page.locator("input:focus");
      await expect(input).toBeVisible();
      expect((await input.boundingBox())?.y).toBeCloseTo(box.y + LINE, 0);
    } finally {
      await page.keyboard.press("Escape");
      await cleanup(page, marker);
    }
  });
});
