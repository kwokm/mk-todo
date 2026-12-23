import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockRedis } = vi.hoisted(() => ({
  mockRedis: {
    get: vi.fn(),
    mget: vi.fn().mockResolvedValue([null, null]),
    eval: vi.fn(),
    pipeline: vi.fn(),
  },
}));

vi.mock("@/lib/redis", () => ({ redis: mockRedis }));

import { GET, POST } from "@/app/api/todos/rollover/route";

function createPipeline(execResult: unknown[]) {
  return {
    zrange: vi.fn().mockReturnThis(),
    zrem: vi.fn().mockReturnThis(),
    zadd: vi.fn().mockReturnThis(),
    hgetall: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue(execResult),
  };
}

describe("rollover API", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns incomplete non-header past todos tagged with their day and rejects bad dates", async () => {
    expect((await GET(new Request("http://localhost/api/todos/rollover?before=bad"))).status).toBe(400);

    const idsPerDay = Array(14).fill([]);
    idsPerDay[13] = ["t1", "t2", "t3"];
    mockRedis.mget.mockResolvedValueOnce([null, "t1"]);
    mockRedis.pipeline
      .mockReturnValueOnce(createPipeline(idsPerDay))
      .mockReturnValueOnce(
        createPipeline([
          { id: "t1", text: "unfinished", completed: false, createdAt: "x", updatedAt: "x" },
          { id: "t2", text: "done", completed: true, createdAt: "x", updatedAt: "x" },
          { id: "t3", text: "# header", completed: false, createdAt: "x", updatedAt: "x" },
        ])
      );

    const { todos } = await (await GET(new Request("http://localhost/api/todos/rollover?before=2026-08-06"))).json();
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ id: "t1", next: true, focused: false, fromSource: "day:2026-08-05" });
  });

  it("reports accepted Redis moves and rejects invalid or out-of-window sources", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const ok = await POST(
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          moves: [
            { todoId: "t1", fromSource: "day:2026-08-04" },
            { todoId: "t2", fromSource: "day:2026-08-05" },
          ],
          toSource: "day:2026-08-06",
        }),
      })
    );
    expect((await ok.json()).moved).toBe(1);

    for (const moves of [
      [],
      [{ todoId: "t1", fromSource: "day:2026-08-06" }],
      [{ todoId: "t1", fromSource: "day:2026-07-01" }],
      [{ todoId: "t1", fromSource: "list:a:b" }],
      [{ todoId: "t1", fromSource: "junk" }],
    ]) {
      const res = await POST(
        new Request("http://localhost", {
          method: "POST",
          body: JSON.stringify({ moves, toSource: "day:2026-08-06" }),
        })
      );
      expect(res.status).toBe(400);
    }
    expect(mockRedis.eval).toHaveBeenCalledTimes(1);
  });
});
