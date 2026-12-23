import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/todos/undo/route";

const evaluate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/redis", () => ({ redis: { eval: evaluate } }));
beforeEach(() => { evaluate.mockReset(); });

function undo(token: unknown) {
  return POST(new Request("http://localhost/api/todos/undo", {
    method: "POST", body: JSON.stringify({ token }),
  }));
}

it.each([null, "", "todo:t1", "x".repeat(51)])("rejects invalid tokens (%s)", async (token) => {
  expect((await undo(token)).status).toBe(400);
  expect(evaluate).not.toHaveBeenCalled();
});

it("rejects expired and already used tokens", async () => {
  evaluate.mockResolvedValueOnce(-1);
  expect((await undo("expired")).status).toBe(410);
});

it("reports how many tasks were actually restored", async () => {
  evaluate.mockResolvedValueOnce(2);
  expect(await (await undo("valid")).json()).toEqual({ success: true, restored: 2 });
  expect(evaluate).toHaveBeenCalledWith(expect.any(String), ["undo:valid", "task-focus", "task-next"], [expect.any(String),expect.any(String)]);
});
