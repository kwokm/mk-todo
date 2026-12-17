import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  console.error("Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in mk-todo/.env.local.");
  process.exit(1);
}
const { createServer } = await import("./server");
await createServer().connect(new StdioServerTransport());
