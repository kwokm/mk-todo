import { reorderTabs } from "@/lib/reorder-tabs";
import { notifyClients } from "@/lib/notify";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const response = await reorderTabs(body?.tabIds);
  if (response.ok) await notifyClients();
  return response;
}
