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

    mockRedis.mget.mockResolvedValueOnce([null, "t1"]);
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
    expect(data.todos[0]).toMatchObject({id:"t1", next:true, focused:false});
    expect(data.todos[0].fromSource).toBe("day:2026-08-05");
  });
});

describe("POST /api/todos/rollover", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports only the moves accepted by Redis", async () => {
    mockRedis.eval.mockResolvedValueOnce(1);
    const moves = [
      { todoId: "t1", fromSource: "day:2026-08-04" },
      { todoId: "t2", fromSource: "day:2026-08-05" },
    ];
    const res = await POST(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ moves, toSource: "day:2026-08-06" }),
    }));
    expect((await res.json()).moved).toBe(1);
  });

  it.each(["day:2026-08-06", "day:2026-07-01", "list:a:b", null])(
    "rejects sources outside the preview (%s)", async (fromSource) => {
      const res = await POST(new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({ moves: [{ todoId: "t1", fromSource }], toSource: "day:2026-08-06" }),
      }));
      expect(res.status).toBe(400);
      expect(mockRedis.eval).not.toHaveBeenCalled();
    }
  );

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
