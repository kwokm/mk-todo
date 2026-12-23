import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockRedis } = vi.hoisted(() => ({
  mockRedis: {
    keys: vi.fn(),
    get: vi.fn(),
    mget: vi.fn().mockResolvedValue([null, null]),
    pipeline: vi.fn(),
  },
}));

vi.mock("@/lib/redis", () => ({ redis: mockRedis }));

import { GET } from "@/app/api/search/route";

function createPipeline(execResult: unknown[]) {
  return {
    zrange: vi.fn().mockReturnThis(),
    hgetall: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue(execResult),
  };
}

function todo(id: string, text: string, completed = false) {
  return { id, text, completed, createdAt: "x", updatedAt: "x" };
}

describe("GET /api/search", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns empty for queries shorter than 2 chars", async () => {
    const res = await GET(new Request("http://localhost/api/search?q=a"));
    const data = await res.json();
    expect(data.results).toEqual([]);
    expect(mockRedis.keys).not.toHaveBeenCalled();
  });

  it("matches case-insensitively across days and lists with labels", async () => {
    mockRedis.keys
      .mockResolvedValueOnce(["day:2026-08-05"])
      .mockResolvedValueOnce(["list:tab1:list1"]);

    mockRedis.pipeline
      .mockReturnValueOnce(createPipeline([["t1"], ["t2"]]))
      .mockReturnValueOnce(
        createPipeline([todo("t1", "Buy Groceries"), todo("t2", "grocery run")])
      );

    mockRedis.mget.mockResolvedValueOnce(["t1", "t2"]);
    mockRedis.get
      .mockResolvedValueOnce([{ id: "tab1", name: "UNDERLYING", sortOrder: 0 }])
      .mockResolvedValueOnce([
        { id: "list1", tabId: "tab1", name: "Chores", sortOrder: 0 },
      ]);

    const res = await GET(new Request("http://localhost/api/search?q=groc"));
    const data = await res.json();

    expect(data.results).toHaveLength(2);
    // Prefix match ranks first
    expect(data.results[0]).toMatchObject({ id: "t2", next: true, focused: false });
    expect(data.results[1]).toMatchObject({ id: "t1", next: false, focused: true });
    expect(data.results[0].location).toBe("UNDERLYING / Chores");
    expect(data.results[1].source).toBe("day:2026-08-05");
    expect(data.results[1].location).toBe("");
  });

  it("ranks unfinished above completed", async () => {
    mockRedis.keys
      .mockResolvedValueOnce(["day:2026-08-05"])
      .mockResolvedValueOnce([]);

    mockRedis.pipeline
      .mockReturnValueOnce(createPipeline([["t1", "t2"]]))
      .mockReturnValueOnce(
        createPipeline([todo("t1", "call mom", true), todo("t2", "call dad")])
      );

    const res = await GET(new Request("http://localhost/api/search?q=call"));
    const data = await res.json();
    expect(data.results.map((r: { id: string }) => r.id)).toEqual(["t2", "t1"]);
  });
});
