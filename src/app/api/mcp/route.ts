import { createHash, timingSafeEqual } from "node:crypto";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createServer } from "../../../../mcp/server";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== new URL(request.url).origin) {
    return new Response(null, { status: 403 });
  }

  const hash = process.env.MK_TODO_MCP_TOKEN_SHA256;
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) {
    return new Response(null, { status: 503 });
  }
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || !timingSafeEqual(createHash("sha256").update(token).digest(), Buffer.from(hash, "hex"))) {
    return new Response(null, {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="mk-todo"', "Cache-Control": "no-store" },
    });
  }

  // Each POST can run on a different function instance. No idle SSE connection.
  const server = createServer("America/Los_Angeles");
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } finally {
    await server.close();
  }
}
