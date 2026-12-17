// @vitest-environment node
import { createHash } from "node:crypto";
import { POST } from "@/app/api/mcp/route";
import { redis } from "@/lib/redis";

vi.mock("@/lib/redis", () => ({ redis: { zrange: vi.fn().mockResolvedValue([]) } }));
const token = "test-credential";
function post(auth = `Bearer ${token}`, origin?: string) {
  return POST(new Request("https://todo.example/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: auth,
      ...(origin && { origin }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "list_tasks", arguments: {} } }),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("MK_TODO_MCP_TOKEN_SHA256", createHash("sha256").update(token).digest("hex"));
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

it("fails closed without configuration", async () => {
  vi.stubEnv("MK_TODO_MCP_TOKEN_SHA256", undefined);
  expect((await post()).status).toBe(503);
  expect(redis.zrange).not.toHaveBeenCalled();
});

it.each(["", "Bearer invalid", "Basic test-credential"])("rejects invalid authorization %s", async auth => {
  const response = await post(auth);
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toMatch(/^Bearer/);
  expect(redis.zrange).not.toHaveBeenCalled();
});

it("rejects an untrusted browser origin even with a credential", async () => {
  expect((await post(undefined, "https://other.example")).status).toBe(403);
  expect(redis.zrange).not.toHaveBeenCalled();
});

it("uses Pacific calendar days and no persistent session across requests", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-17T04:00:00Z"));
  for (const origin of [undefined, "https://todo.example"]) {
    const res = await post(undefined, origin);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.has("mcp-session-id")).toBe(false);
    expect((await res.json()).result.isError).toBe(false);
  }
  expect(redis.zrange).toHaveBeenCalledWith("day:2026-12-16", 0, -1);
});
