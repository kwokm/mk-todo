import { expect, test, type APIRequestContext } from "@playwright/test";
import { revealActions } from "./revealActions";
import { addDays, formatDateKey } from "../src/lib/utils";

const today = formatDateKey(new Date());
const yesterday = formatDateKey(addDays(new Date(), -1));

async function create(request: APIRequestContext, date: string) {
  const res = await request.post(`/api/todos/day/${date}`, {
    data: { text: `e2e-undo-${crypto.randomUUID()}`, notes: "42", checklist: [{id:"a", text:"Hat", done:true}] },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).id as string;
}

async function remove(request: APIRequestContext, id: string, date: string) {
  const response = await request.delete(`/api/todos/${id}`, { data: { source: `day:${date}` } });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function read(request: APIRequestContext, date: string, ids: string[]) {
  const { todos } = await (await request.get(`/api/todos/day/${date}`)).json();
  return (todos as { id: string; text: string }[]).filter((t) => ids.includes(t.id));
}

test("Undo restores a deleted task to its place exactly once", async ({ request }) => {
  const ids: string[] = [];
  try {
    for (let i = 0; i < 3; i++) ids.push(await create(request, today));
    const before = await read(request, today, ids);
    expect(before).toHaveLength(3);
    const { undo } = await remove(request, ids[1], today);
    expect(undo).toBeTruthy();
    expect(await read(request, today, ids)).toHaveLength(2);
    const redeem = () => request.post("/api/todos/undo", { data: { token: undo } });
    expect((await redeem()).status()).toBe(200);
    expect((await redeem()).status()).toBe(410);
    expect(await read(request, today, ids)).toEqual(before);
  } finally {
    for (const id of ids) await remove(request, id, today);
  }
});

test("a stale sweep skips completed tasks and Undo respects later edits and moves", async ({ request }) => {
  const ids: string[] = [];
  const tomorrow = formatDateKey(addDays(new Date(), 1));
  try {
    for (let i = 0; i < 3; i++) ids.push(await create(request, yesterday));
    const [edited, moved, done] = ids;
    const fromSource = `day:${yesterday}`;
    const toSource = `day:${today}`;
    expect((await request.patch(`/api/todos/${done}`, { data: { completed: true } })).ok()).toBe(true);
    const sweep = await request.post("/api/todos/rollover", {
      data: { moves: ids.map((todoId) => ({ todoId, fromSource })), toSource },
    });
    const result = await sweep.json();
    expect(result.moved).toBe(2);
    expect((await remove(request, edited, yesterday)).undo).toBeUndefined();
    const staleCheck = await request.patch(`/api/todos/${edited}`, {
      data: { fromSource, completed: true },
    });
    expect(staleCheck.status()).toBe(409);
    const text = `e2e-new-${crypto.randomUUID()}`;
    expect((await request.patch(`/api/todos/${edited}`, { data: { text } })).ok()).toBe(true);
    expect((await request.post("/api/todos/move", {
      data: { todoId: moved, fromSource: toSource, toSource: `day:${tomorrow}` },
    })).ok()).toBe(true);
    const undo = await request.post("/api/todos/undo", { data: { token: result.undo } });
    expect((await undo.json()).restored).toBe(1);
    expect(await read(request, yesterday, ids)).toMatchObject([{ id: edited, text, completed: false, notes:"42", checklist:[{id:"a", text:"Hat", done:true}] }, { id: done, completed: true }]);
    expect(await read(request, tomorrow, ids)).toMatchObject([{ id: moved, notes: "42", checklist: [{id:"a", text:"Hat", done:true}] }]);
    expect(await read(request, today, ids)).toEqual([]);
  } finally {
    for (const id of ids) {
      for (const day of [yesterday, today, tomorrow]) await remove(request, id, day);
    }
  }
});

test("Undo after confirming a task deletion works with the keyboard", async ({ page }, info) => {
  const id = await create(page.request, today);
  try {
    await page.goto("/");
    const row = page.locator(`[data-todo-id="${id}"]`);
    const mobile = info.project.name === "mobile";
    if (mobile) await row.getByText(/^e2e-undo-/).tap();
    else await revealActions(row.locator(".task-line"));
    const actions = mobile ? page.getByRole("toolbar") : row;
    await actions.getByRole("button", { name: "Delete todo" }).click();
    await actions.getByRole("button", { name: "Confirm delete" }).click();
    await expect(row).toHaveCount(0);
    const button = page.getByRole("button", { name: "Undo", exact: true });
    await expect(button).toBeVisible();
    // Keep the single-line toast compact without shrinking the tap target.
    const size = await button.evaluate((el: HTMLButtonElement) => ({
      width: el.offsetWidth,
      height: el.offsetHeight,
      toastHeight: el.closest<HTMLElement>("[data-sonner-toast]")!.offsetHeight,
    }));
    expect(size.width).toBeGreaterThanOrEqual(44);
    expect(size.height).toBeGreaterThanOrEqual(44);
    expect(size.toastHeight).toBeLessThanOrEqual(60);
    await button.focus();
    await expect(button).toBeFocused();
    const response = page.waitForResponse((r) => r.url().endsWith("/api/todos/undo"));
    await button.press("Enter");
    expect((await (await response).json()).restored).toBe(1);
    await expect(row).toBeVisible();
    await page.reload();
    await expect(row).toBeVisible();
  } finally {
    await remove(page.request, id, today);
  }
});

test("Undo restores a task in a named list", async ({ request }, info) => {
  test.skip(info.project.name !== "desktop", "API check");
  const tabs = await (await request.get("/api/tabs")).json();
  const tab = tabs[0].id;
  const lists = await (await request.get(`/api/tabs/${tab}/lists`)).json();
  test.skip(!lists.length, "First tab has no lists");
  const list = lists[0].id;
  const url = `/api/todos/list/${tab}/${list}`;
  const text = `e2e-list-undo-${crypto.randomUUID()}`;
  const created = await request.post(url, { data: { text } });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  const drop = () => request.delete(`/api/todos/${id}`, { data: { source: `list:${tab}:${list}` } });
  try {
    const { undo } = await (await drop()).json();
    const response = await request.post("/api/todos/undo", { data: { token: undo } });
    expect((await response.json()).restored).toBe(1);
    const { todos } = await (await request.get(url)).json();
    expect(todos.find((t: { id: string }) => t.id === id)?.text).toBe(text);
  } finally {
    expect((await drop()).ok()).toBe(true);
  }
});
