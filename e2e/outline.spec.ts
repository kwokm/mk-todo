import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Todo } from "../src/lib/types";

async function notebook(request: APIRequestContext, date: string) {
  const path = `/api/todos/day/${date}`;
  const source = `day:${date}`;
  const prefix = crypto.randomUUID().slice(0, 6);
  async function read(): Promise<Todo[]> {
    const response = await request.get(path);
    return (await response.json()).todos.filter((t: Todo) => t.text.includes(prefix));
  }
  async function add(title: string, extra = {}) {
    const res = await request.post(path, {data: {text: title + " " + prefix, ...extra}});
    expect(res.ok()).toBe(true);
    return await res.json() as Todo;
  }
  async function cleanup() {
    for (const t of await read()) {
      expect((await request.delete(`/api/todos/${t.id}`, {data:{source}})).ok()).toBe(true);
    }
  }
  return {read, add, cleanup, prefix, source};
}

test("outline moves preserve order and completion and reject stale or lossy moves", async ({request}, info) => {
  test.skip(info.project.name !== "desktop", "API check");
  const {add, read, cleanup, source} = await notebook(request, "2096-05-12");
  try {
    const parent = await add("Trip");
    const child = await add("Passport");
    const third = await add("Camera", {notes:"Keep this"});
    await request.patch(`/api/todos/${child.id}`, {data:{completed:true}});
    const move = (data: object) => request.post("/api/todos/outline", {
      data: {source, parentId:parent.id, id:child.id, originalText:child.text, action:"indent", ...data},
    });
    expect((await move({originalText:"stale"})).status()).toBe(409);
    expect((await move({source:"day:2096-05-13"})).status()).toBe(409);
    expect((await move({id:third.id, originalText:third.text})).status()).toBe(409);
    expect((await move({})).ok()).toBe(true);
    expect((await move({})).status()).toBe(409);
    expect(await read()).toMatchObject([
      {id:parent.id,checklist:[{id:child.id,text:child.text,done:true}]}, {id:third.id,notes:"Keep this"},
    ]);
    expect((await move({action:"promote"})).ok()).toBe(true);
    expect((await move({action:"promote"})).status()).toBe(409);
    const result = await read();
    expect(result).toMatchObject([{id:parent.id},{text:child.text,completed:true},{id:third.id}]);
    expect(result[0].checklist).toBeUndefined();
  } finally {
    await cleanup();
  }
});
