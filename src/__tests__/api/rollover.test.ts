import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockRedis } = vi.hoisted(() => ({
  mockRedis: {
    zrange: vi.fn(),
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

describe("GET /api/todos/rollover", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects an invalid before date", async () => {
    const res = await GET(new Request("http://localhost/api/todos/rollover?before=bad"));
    expect(res.status).toBe(400);
  });

  it("returns empty when past days hold no todos", async () => {
    mockRedis.pipeline.mockReturnValue(createPipeline(Array(14).fill([])));
    const res = await GET(
      new Request("http://localhost/api/todos/rollover?before=2026-08-06")
    );
    const data = await res.json();
    expect(data.todos).toEqual([]);
  });

  it("returns incomplete todos tagged with their day, excluding completed and headers", async () => {
    const idsPerDay = Array(14).fill([]);
    idsPerDay[13] = ["t1", "t2", "t3"]; // most recent past day (2026-08-05)

    const hashes = [
      { id: "t1", text: "unfinished", completed: false, createdAt: "x", updatedAt: "x" },
      { id: "t2", text: "done", completed: true, createdAt: "x", updatedAt: "x" },
      { id: "t3", text: "# header", completed: false, createdAt: "x", updatedAt: "x" },
    ];

    mockRedis.pipeline
      .mockReturnValueOnce(createPipeline(idsPerDay))
      .mockReturnValueOnce(createPipeline(hashes));

    const res = await GET(
      new Request("http://localhost/api/todos/rollover?before=2026-08-06")
    );
    const data = await res.json();
    expect(data.todos).toHaveLength(1);
    expect(data.todos[0].id).toBe("t1");
    expect(data.todos[0].fromSource).toBe("day:2026-08-05");
  });
});

describe("POST /api/todos/rollover", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sweeps each todo out of its day and into the target", async () => {
    const pipe = createPipeline([]);
    mockRedis.pipeline.mockReturnValue(pipe);

    const res = await POST(
      new Request("http://localhost", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moves: [
            { todoId: "t1", fromSource: "day:2026-08-04" },
            { todoId: "t2", fromSource: "day:2026-08-05" },
          ],
          toSource: "day:2026-08-06",
        }),
      })
    );
    const data = await res.json();
    expect(data.moved).toBe(2);
    expect(pipe.zrem).toHaveBeenCalledWith("day:2026-08-04", "t1");
    expect(pipe.zrem).toHaveBeenCalledWith("day:2026-08-05", "t2");
    expect(pipe.zadd).toHaveBeenCalledTimes(2);
  });

  it("rejects an empty moves list", async () => {
    const res = await POST(
      new Request("http://localhost", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moves: [], toSource: "day:2026-08-06" }),
      })
    );
    expect(res.status).toBe(400);
  });

  it("rejects an invalid fromSource", async () => {
    const res = await POST(
      new Request("http://localhost", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moves: [{ todoId: "t1", fromSource: "junk" }],
          toSource: "day:2026-08-06",
        }),
      })
    );
    expect(res.status).toBe(400);
  });
});
