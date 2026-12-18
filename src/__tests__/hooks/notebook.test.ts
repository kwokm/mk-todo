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

it("keeps the shared text and its day bookmark when both writers append", async () => {
  const base = { ...a, version: "first", bookmarked: true };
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
    bookmarked: false,
  });
  await book.flush();
  await book.resolve(a.date, "both");
  expect(book.snapshot().notes[0]).toMatchObject({
    markdown: "First\n\nAgent\n\nDraft",
    bookmarked: true,
  });
});

it("flushes pending text before deletion, then restores its day bookmark", async () => {
  const calls: DailyNote[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_, init) => {
      const note = JSON.parse(init.body);
      calls.push(note);
      return Response.json({
        ...note,
        version: note.markdown ? "v" + calls.length : null,
      });
    }),
  );
  const book = new Notebook();
  const draft = { ...a, bookmarked: true };
  book.edit(draft);
  const undo = await book.remove(draft);
  expect(calls[1]).toEqual({ ...emptyNote(a.date), version: "v1" });
  expect(book.snapshot().notes).toEqual([]);
  await undo();
  expect(calls[2]).toEqual(draft);
  expect(book.snapshot().notes).toEqual([{ ...draft, version: "v3" }]);
});

it("prevents undo from overwriting a new local draft", async () => {
  const saved = { ...a, version: "v1" };
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ notes: [saved] }))
    .mockResolvedValueOnce(Response.json(emptyNote(a.date)));
  vi.stubGlobal("fetch", request);
  const book = new Notebook();
  await book.reload();
  const undo = await book.remove(saved);
  book.edit({ ...a, markdown: "Later" });
  await expect(undo()).rejects.toThrow(/changed/i);
  expect(book.snapshot().notes[0].markdown).toBe("Later");
  expect(request).toHaveBeenCalledTimes(2);
  request.mockResolvedValueOnce(
    Response.json({ ...a, markdown: "Later", version: "v2" }),
  );
  await book.flush();
});

it("never clears the editor after a rejected deletion", async () => {
  const saved = { ...a, version: "v1" };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ notes: [saved] }))
      .mockResolvedValueOnce(new Response(null, { status: 409 })),
  );
  const book = new Notebook();
  await book.reload();
  await expect(book.remove(saved)).rejects.toThrow(/changed/i);
  expect(book.snapshot().notes).toEqual([saved]);
});

it("requires an empty date on the server for Undo", async () => {
  const saved = { ...a, version: "v1" },
    newer = { ...a, markdown: "New from MCP", version: "v2" };
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ notes: [saved] }))
    .mockResolvedValueOnce(Response.json(emptyNote(a.date)))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ notes: [newer] }));
  vi.stubGlobal("fetch", request);
  const book = new Notebook();
  await book.reload();
  const undo = await book.remove(saved);
  await expect(undo()).rejects.toThrow(/changed/i);
  expect(JSON.parse(request.mock.calls[2][1].body).version).toBeNull();
  await vi.waitFor(() => expect(book.snapshot().notes).toEqual([newer]));
});
