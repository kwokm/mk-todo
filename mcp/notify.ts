import { redis } from "@/lib/redis";

// Shared by stdio and hosted writes. A missed hint must never turn a
// successful write into an error that invites a duplicate retry.
export async function notifyClients() {
  try {
    await redis.set("agent-revision", crypto.randomUUID());
  } catch {
    console.warn("Could not publish MK-TODO refresh hint");
  }
}
