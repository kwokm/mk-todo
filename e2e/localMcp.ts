import { expect, test, type APIRequestContext } from "@playwright/test";

// Run serially against a local build with a throwaway MCP token. Never
// displace an existing focus, including when using the main database.
export function localMcp(request: APIRequestContext, baseURL?: string) {
  const token = process.env.MK_TODO_TEST_TOKEN;
  test.skip(!token || !baseURL, "Needs a local authenticated MCP build");
  const endpoint = new URL("/api/mcp", baseURL);
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(endpoint.hostname);
  return async (name: string, args: object = {}) => {
    const res = await request.post(endpoint.href, {
      maxRedirects: 0,
      headers: {Authorization: `Bearer ${token}`, Accept: "application/json, text/event-stream"},
      data: {jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}},
    });
    expect(res.ok()).toBe(true);
    const { result } = await res.json();
    expect(result.isError).toBeFalsy();
    return JSON.parse(result.content[0].text);
  };
}
