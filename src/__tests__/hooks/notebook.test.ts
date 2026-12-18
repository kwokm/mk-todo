import { Notebook } from "@/hooks/notebook";
import { emptyNote, type DailyNote } from "@/lib/notes";

const a = { ...emptyNote("2026-12-17"), markdown: "First" };
afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});
it("queues edits made while a save is in flight with the acknowledged version", async () => {
  const calls: DailyNote[] = [];
  const book = new Notebook();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_, init) => {
      const doc = JSON.parse(init.body);
      calls.push(doc);
      if (calls.length === 1) book.edit({ ...a, markdown: "Second" });
      return Response.json({ ...doc, version: "v" + calls.length });
    }),
  );
  book.edit(a);
  await book.flush();
  expect(calls.map((c) => [c.markdown, c.version])).toEqual([
    ["First", null],
    ["Second", "v1"],
  ]);
  expect(book.snapshot().pending).toBe(0);
});
it("keeps an unsaved draft across reloads and stops a conflict from autosaving again", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 409 }));
  vi.stubGlobal("fetch", fetch);
  const book = new Notebook();
  book.edit(a);
  await book.flush();
  book.edit({ ...a, markdown: "revised" });
  await book.flush();
  expect(fetch).toHaveBeenCalledTimes(1);
  const restored = new Notebook();
  expect(restored.snapshot().notes[0].markdown).toBe("revised");
  expect(book.snapshot().errors[a.date]).toBe("conflict");
});

it("keeps the shared text and its bookmarks once when both writers append", async () => {
  const base = { ...a, version: "first", bookmarks: [{ from: 0, to: 5 }] };
  const remote = { ...base, version: "next", markdown: "First\n\nAgent" };
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ notes: [base] }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json(remote))
    .mockImplementationOnce(async (_, init) =>
      Response.json({ ...JSON.parse(init.body), version: "last" }),
    );
  vi.stubGlobal("fetch", request);
  const book = new Notebook();
  await book.reload();
  book.edit({
    ...base,
    markdown: "First\nDraft",
    bookmarks: [...base.bookmarks, { from: 6, to: 11 }],
  });
  await book.flush();
  await book.resolve(a.date, "both");
  expect(book.snapshot().notes[0]).toMatchObject({
    markdown: "First\n\nAgent\n\nDraft",
    bookmarks: [
      { from: 0, to: 5 },
      { from: 14, to: 19 },
    ],
  });
});
