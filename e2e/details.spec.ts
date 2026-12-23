import { expect, test } from "@playwright/test";
import { revealActions } from "./revealActions";

test("edit a title, add notes and subtasks, then reopen after a reload", async ({page}, info) => {
  page.setDefaultTimeout(5500);
  const day = "2095-06-09";
  await page.clock.setFixedTime(new Date(`${day}T12:00:00`));
  const response = await page.request.post(`/api/todos/day/${day}`, { data: {text:"Pack !5"} });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  const path = `/api/todos/${id}`;
  const row = page.locator(`[data-todo-id="${id}"]`);
  const button = (name: string | RegExp) => row.getByRole("button", {name});
  const saved = () => page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(path));
  try {
    await page.goto("/");
    await row.getByText("Pack", {exact:true}).click();
    await row.getByLabel("Edit task").fill("!5 Pack for the trip");
    const title = saved();
    if (info.project.name === "mobile") await page.getByRole("toolbar").getByRole("button", {name:"Add note"}).tap();
    else {
      await row.getByLabel("Edit task").press("Enter");
      await revealActions(row.locator(".task-line"));
      await button("Add details").click();
      await button("Add note").click();
    }
    await expect(row.getByLabel("Notes", {exact:true})).toBeFocused();
    expect((await (await title).json()).text).toBe("Pack for the trip");
    await row.getByLabel("Notes", {exact:true}).fill("Meet at **Gate 4**");
    const add = row.getByLabel("Add subtask");
    await add.click();
    for (const text of ["Passport", "Camera"]) {
      await add.fill(text);
      if (text === "Camera") await button("Save subtask").click();
      else await add.press("Enter");
    }
    const passport = row.getByRole("checkbox", {name:"Passport"});
    await passport.click();
    await expect(button(/^Details:/)).toHaveText("1/2");
    await expect.poll(async () => {
      const {todos} = await (await page.request.get(`/api/todos/day/${day}`)).json();
      return todos.find((t:{id:string}) => t.id === id);
    }).toMatchObject({priority:5, notes:"Meet at **Gate 4**", checklist:[{text:"Passport",done:true},{text:"Camera",done:false}]});
    await page.reload();
    await button(/^Details:/).click();
    await expect(row.locator("strong")).toHaveText("Gate 4");
    await expect(passport).toBeChecked();
    if (info.project.name === "mobile") {
      await expect(button(/Drag subtask/)).toHaveCount(0);
      await expect(button("Move subtask 2 up")).toBeHidden();
      await row.getByLabel("Subtask 2", {exact:true}).tap();
      await expect(row.getByLabel("Subtask 2", {exact:true})).toBeFocused();
    } else {
      await revealActions(row.locator("[data-subtask]").nth(1));
      await expect(button("Drag subtask 2")).toBeVisible();
    }
    await expect(button("Move subtask 2 down")).toBeDisabled();
    const reordered = saved();
    if (info.project.name === "mobile") await button("Move subtask 2 up").tap();
    else await button("Move subtask 2 up").click();
    expect((await (await reordered).json()).checklist[0].text).toBe("Camera");
    await expect(row.getByLabel("Subtask 1", {exact:true})).toHaveValue("Camera");
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  } finally {
    expect((await page.request.delete(path, {data:{source:`day:${day}`}})).ok()).toBe(true);
  }
});

test.describe("mobile subtask gestures", () => {
  // Chromium exposes native touch sequences, including the pause before a drag.
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("hold to reorder, swipe to scroll", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "Use Chromium with phone touch emulation");
    const day = "2095-06-10";
    await page.clock.setFixedTime(new Date(`${day}T12:00:00`));
    const checklist = ["Passport", "Camera", "Tickets"].map(text => ({ id: text, text, done: false }));
    const res = await page.request.post(`/api/todos/day/${day}`, { data: { text: "Pack", checklist } });
    expect(res.ok()).toBe(true);
    const { id } = await res.json();
    const path = `/api/todos/${id}`;
    const row = page.locator(`[data-todo-id="${id}"]`);
    const field = (n: number) => row.getByLabel(`Subtask ${n}`, { exact: true });
    try {
      const session = await page.context().newCDPSession(page);
      const swipe = async (hold: boolean) => {
        const box = (await field(3).boundingBox())!;
        const x = box.x + 24;
        const y = box.y + box.height / 2;
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        if (hold) await expect(row.locator("[data-subtask]").nth(2)).toHaveCSS("z-index", "10");
        for (let step = 1; step <= 8; step++) {
          await session.send("Input.dispatchTouchEvent", {
            type: "touchMove", touchPoints: [{ x, y: y - step * box.height / 4 }],
          });
        }
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      await page.goto("/");
      await row.getByRole("button", { name: /^Details:/ }).tap();
      await expect(field(3)).toHaveValue("Tickets");
      const [saved] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(path)),
        swipe(true),
      ]);
      expect((await saved.json()).checklist).toEqual([checklist[2], checklist[0], checklist[1]]);
      await expect(field(1)).not.toBeFocused();
      await page.reload();
      await row.getByRole("button", { name: /^Details:/ }).tap();
      await expect(field(1)).toHaveValue("Tickets");
      const before = (await field(3).boundingBox())!;
      await swipe(false);
      await expect.poll(async () => (await field(3).boundingBox())!.y).toBeLessThan(before.y - 20);
      await expect(field(1)).toHaveValue("Tickets");
    } finally {
      expect((await page.request.delete(path, { data: { source: `day:${day}` } })).ok()).toBe(true);
    }
  });
});
