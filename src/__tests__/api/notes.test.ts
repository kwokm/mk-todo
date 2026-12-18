// @vitest-environment node
import { GET, PUT } from "@/app/api/notes/route";
import { redis } from "@/lib/redis";
import { appendNote, editNote, notePage } from "@/lib/note-store";
import { emptyNote, matches } from "@/lib/notes";

vi.mock("@/lib/redis", () => ({
  redis: { hget: vi.fn(), hkeys: vi.fn(), hmget: vi.fn(), eval: vi.fn() },
}));
const date = "2028-02-29";
const existing = {
  ...emptyNote(date),
  markdown: "Before\n## Plans\nShip\n## Later\nRest",
  version: "old",
  bookmarks: [{ from: 30, to: 34 }],
};
const put = (input: object) =>
  PUT(
    new Request("https://todo.test/api/notes", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  );
beforeEach(() => vi.resetAllMocks());
it("rejects impossible dates, oversized text, missing versions and invalid ranges", async () => {
  for (const change of [
    { date: "2028-02-30" },
    { markdown: "x".repeat(50001) },
    { version: undefined },
    { bookmarks: [{ from: 1, to: 55 }] },
  ])
    expect((await put({ ...existing, ...change })).status).toBe(400);
  expect(redis.eval).not.toHaveBeenCalled();
});
it("returns conflict instead of overwriting a newer edit", async () => {
  vi.mocked(redis.eval).mockResolvedValue(0);
  expect((await put(existing)).status).toBe(409);
});
it("preserves the bookmarked passage when appending under a heading", async () => {
  vi.mocked(redis.hget).mockResolvedValue(existing);
  vi.mocked(redis.eval).mockResolvedValue(1);
  const next = await appendNote(date, "Call Bob", "Plans");
  expect(next.markdown).toContain("Ship\n\nCall Bob\n\n## Later");
  expect(
    next.markdown.slice(next.bookmarks[0].from, next.bookmarks[0].to),
  ).toBe("Rest");
});
it("retries racing appends on the new version", async () => {
  vi.mocked(redis.hget)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(existing);
  vi.mocked(redis.eval).mockResolvedValueOnce(0).mockResolvedValueOnce(1);
  expect((await appendNote(date, "New")).markdown).toBe(
    existing.markdown + "\n\nNew",
  );
});
it("keeps a moved bookmark and refuses ambiguous edits", async () => {
  vi.mocked(redis.hget).mockResolvedValue(existing);
  vi.mocked(redis.eval).mockResolvedValue(1);
  const next = await editNote(date, "old", "Moved Rest");
  expect(next.bookmarks).toEqual([{ from: 6, to: 10 }]);
  await expect(editNote(date, "old", "Rest Rest")).rejects.toThrow(/bookmark/i);
  await expect(editNote(date, "stale", "Other")).rejects.toThrow(/changed/i);
});
it("uses inclusive date bounds and returns the full note for a day", async () => {
  vi.mocked(redis.hkeys).mockResolvedValue(["2028-03-01", date, "2027-01-01"]);
  vi.mocked(redis.hmget).mockResolvedValue({ [date]: existing });
  expect((await notePage({ from: date, to: date })).notes).toEqual([existing]);
  vi.mocked(redis.hget).mockResolvedValue(existing);
  const res = await GET(
    new Request("https://todo.test/api/notes?date=" + date),
  );
  expect(await res.json()).toEqual(existing);
  expect(res.headers.get("cache-control")).toContain("no-store");
});
it("finds literal passages with correct Unicode offsets", () => {
  const note = { ...existing, markdown: "İ😀 [a] [A]" };
  const hits = matches([note], "[a]");
  expect(hits.map((h) => note.markdown.slice(h.from, h.to))).toEqual([
    "[a]",
    "[A]",
  ]);
});

it("checks the browser host even when Next rewrites the internal hostname", async () => {
  const write = (origin: string) =>
    PUT(
      new Request("http://localhost:3186/api/notes", {
        method: "PUT",
        headers: { host: "127.0.0.1:3186", origin },
        body: JSON.stringify(existing),
      }),
    );
  vi.mocked(redis.eval).mockResolvedValue(1);
  expect((await write("https://elsewhere.test")).status).toBe(403);
  expect((await write("http://127.0.0.1:3186")).status).toBe(200);
  expect(redis.eval).toHaveBeenCalledTimes(1);
});

it("ignores example headings inside fenced code when appending", async () => {
  const sample = "## Plans\n\n```md\n## Plans\n```";
  vi.mocked(redis.hget).mockResolvedValue({
    ...existing,
    markdown: sample,
    bookmarks: [],
  });
  vi.mocked(redis.eval).mockResolvedValue(1);
  expect((await appendNote(date, "More", "Plans")).markdown).toBe(
    sample + "\n\nMore",
  );
});
