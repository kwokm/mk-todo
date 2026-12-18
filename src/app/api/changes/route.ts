import { redis } from "@/lib/redis";

export async function GET() {
  const version = await redis.get<string>("agent-revision");
  return Response.json({ version: version ?? "" }, { headers: { "Cache-Control": "private, no-store" } });
}
