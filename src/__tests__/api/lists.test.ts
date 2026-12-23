import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockRedis } = vi.hoisted(() => {
  const pipe = { del: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue([]) };
  return {
    mockRedis: {
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      zrange: vi.fn().mockResolvedValue([]),
      pipeline: vi.fn(() => ({ ...pipe })),
    },
  };
});

vi.mock("@/lib/redis", () => ({ redis: mockRedis }));
vi.mock("@/lib/utils", async () => {
  const actual = await vi.importActual("@/lib/utils");
  return { ...actual, generateId: vi.fn(() => "test-list-id") };
});

import { GET, POST } from "@/app/api/tabs/[tabId]/lists/route";
import { PATCH, DELETE } from "@/app/api/tabs/[tabId]/lists/[listId]/route";

const jsonReq = (method: string, body: object) =>
  new Request("http://localhost", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("lists API", () => {
  beforeEach(() => vi.clearAllMocks());

  it("seeds defaults for 'underlying' and returns empty or stored lists for other tabs", async () => {
    mockRedis.get.mockResolvedValueOnce(null);
    const defaults = await (await GET(new Request("http://localhost"), { params: Promise.resolve({ tabId: "underlying" }) })).json();
    expect(defaults).toHaveLength(5);

    mockRedis.get.mockResolvedValueOnce(null);
    expect(await (await GET(new Request("http://localhost"), { params: Promise.resolve({ tabId: "other" }) })).json()).toEqual([]);

    const stored = [{ id: "l1", tabId: "t1", name: "List", sortOrder: 0 }];
    mockRedis.get.mockResolvedValueOnce(stored);
    expect(await (await GET(new Request("http://localhost"), { params: Promise.resolve({ tabId: "t1" }) })).json()).toEqual(stored);
  });

  it("creates, renames, validates, and deletes a list with its todos", async () => {
    mockRedis.get.mockResolvedValue([]);
    const created = await POST(jsonReq("POST", { name: "Groceries" }), { params: Promise.resolve({ tabId: "tab1" }) });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ name: "Groceries", tabId: "tab1" });
    expect((await POST(jsonReq("POST", { name: "" }), { params: Promise.resolve({ tabId: "tab1" }) })).status).toBe(400);

    mockRedis.get.mockResolvedValueOnce([{ id: "l1", tabId: "t1", name: "Old", sortOrder: 0 }]);
    const updated = await PATCH(jsonReq("PATCH", { name: "Updated" }), { params: Promise.resolve({ tabId: "t1", listId: "l1" }) });
    expect((await updated.json()).name).toBe("Updated");
    mockRedis.get.mockResolvedValueOnce([]);
    expect((await PATCH(jsonReq("PATCH", { name: "X" }), { params: Promise.resolve({ tabId: "t1", listId: "missing" }) })).status).toBe(404);

    mockRedis.get.mockResolvedValueOnce([{ id: "l1", tabId: "t1", name: "X", sortOrder: 0 }]);
    mockRedis.zrange.mockResolvedValueOnce(["todo1", "todo2"]);
    const deleted = await DELETE(new Request("http://localhost"), { params: Promise.resolve({ tabId: "t1", listId: "l1" }) });
    expect((await deleted.json()).success).toBe(true);
    expect(mockRedis.set).toHaveBeenCalled();
  });
});
