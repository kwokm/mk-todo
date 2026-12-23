import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockRedis } = vi.hoisted(() => {
  const mockPipelineInstance = {
    zrange: vi.fn().mockReturnThis(),
    del: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };

  return {
    mockRedis: {
      get: vi.fn(),
      eval: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      pipeline: vi.fn(() => ({ ...mockPipelineInstance })),
    },
  };
});

vi.mock("@/lib/redis", () => ({ redis: mockRedis }));
vi.mock("@/lib/utils", async () => {
  const actual = await vi.importActual("@/lib/utils");
  return { ...actual, generateId: vi.fn(() => "test-id-123") };
});

import { POST as reorder } from "@/app/api/tabs/reorder/route";
import { GET, POST } from "@/app/api/tabs/route";
import { PATCH, DELETE } from "@/app/api/tabs/[tabId]/route";

const jsonReq = (method: string, body?: object) =>
  new Request("http://localhost:3000/api/tabs", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

describe("tabs API", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns existing tabs or seeds defaults when empty", async () => {
    const tabs = [{ id: "1", name: "TAB", sortOrder: 0 }];
    mockRedis.get.mockResolvedValueOnce(tabs);
    expect(await (await GET()).json()).toEqual(tabs);

    mockRedis.get.mockResolvedValueOnce(null);
    expect(await (await GET()).json()).toHaveLength(3);
    expect(mockRedis.set).toHaveBeenCalled();
  });

  it("creates a tab and validates the name", async () => {
    mockRedis.get.mockResolvedValue([]);
    const res = await POST(jsonReq("POST", { name: "NEW TAB" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: "test-id-123", name: "NEW TAB" });

    expect((await POST(jsonReq("POST", { name: "" }))).status).toBe(400);
    expect((await POST(jsonReq("POST", { name: "a".repeat(101) }))).status).toBe(400);
  });

  it("renames a tab and returns 404 when missing", async () => {
    mockRedis.get.mockResolvedValueOnce([{ id: "tab1", name: "OLD", sortOrder: 0 }]);
    const ok = await PATCH(jsonReq("PATCH", { name: "UPDATED" }), { params: Promise.resolve({ tabId: "tab1" }) });
    expect((await ok.json()).name).toBe("UPDATED");

    mockRedis.get.mockResolvedValueOnce([]);
    expect((await PATCH(jsonReq("PATCH", { name: "X" }), { params: Promise.resolve({ tabId: "missing" }) })).status).toBe(404);
  });

  it("deletes a tab and cleans up its lists and todos", async () => {
    mockRedis.get
      .mockResolvedValueOnce([{ id: "tab1", name: "X", sortOrder: 0 }])
      .mockResolvedValueOnce([{ id: "list1", tabId: "tab1", name: "L", sortOrder: 0 }]);
    const readPipeline = { zrange: vi.fn().mockReturnThis(), del: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue([["todo1"]]) };
    const deletePipeline = { zrange: vi.fn().mockReturnThis(), del: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue([]) };
    mockRedis.pipeline.mockReturnValueOnce(readPipeline).mockReturnValueOnce(deletePipeline);

    const res = await DELETE(new Request("http://localhost"), { params: Promise.resolve({ tabId: "tab1" }) });
    expect((await res.json()).success).toBe(true);
    expect(mockRedis.set).toHaveBeenCalled();
    expect((await DELETE(new Request("http://localhost"), { params: Promise.resolve({ tabId: "has space" }) })).status).toBe(400);
  });

  it("rejects malformed reorder payloads and reports stale conflicts", async () => {
    for (const tabIds of [undefined, [], ["a", "a"], ["a", null], ["a", "a:b"], "a"]) {
      expect((await reorder(jsonReq("POST", { tabIds }))).status).toBe(400);
    }
    expect(mockRedis.eval).not.toHaveBeenCalled();

    mockRedis.eval.mockResolvedValueOnce(0);
    expect((await reorder(jsonReq("POST", { tabIds: ["b", "a"] }))).status).toBe(409);
  });
});
