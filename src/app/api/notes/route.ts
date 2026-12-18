import { getNote, noteFailure, notePage, saveNote } from "@/lib/note-store";

async function respond(action: () => Promise<unknown>) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    return Response.json(await action(), { headers });
  } catch (e) {
    const { error, status } = noteFailure(e);
    return Response.json(
      { error },
      { headers, status: e instanceof SyntaxError ? 400 : status },
    );
  }
}
export function GET(req: Request) {
  return respond(async () => {
    const params = new URL(req.url).searchParams;
    const date = params.get("date");
    return date === null ? notePage(Object.fromEntries(params)) : getNote(date);
  });
}
export function PUT(req: Request) {
  const origin = req.headers.get("origin");
  const url = new URL(req.url);
  // Next can normalize the URL to localhost even for a loopback IP.
  const host = req.headers.get("host") ?? url.host;
  if (origin && url.protocol + "//" + host !== origin)
    return new Response(null, { status: 403 });
  return respond(async () => saveNote(await req.json()));
}
