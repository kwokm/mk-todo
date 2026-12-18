import { parser } from "@lezer/markdown";
import { z } from "zod";
import { redis } from "./redis";
import { searchDate } from "./search-date";
import { emptyNote, noteLimit, type DailyNote } from "./notes";

export const noteDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !!searchDate(value), "Invalid date.");
export const noteVersion = z.string().min(1).max(64).nullable();
export const noteText = z
  .string()
  .max(noteLimit)
  .refine((s) => !s.includes("\r"), "Use LF line endings.");
const schema = z
  .object({
    date: noteDate,
    markdown: noteText,
    version: noteVersion,
    bookmarks: z
      .array(
        z
          .object({
            from: z.number().int().min(0),
            to: z.number().int().positive(),
          })
          .strict(),
      )
      .max(500),
  })
  .strict()
  .refine((n) =>
    n.bookmarks.every(
      ({ from, to }) =>
        from < to &&
        to <= n.markdown.length &&
        n.markdown.slice(from, to).trim().length > 0,
    ),
  );
export const noteRange = z
  .object({
    from: noteDate.optional(),
    to: noteDate.optional(),
    before: noteDate.optional(),
  })
  .strict();
const key = "daily-notes:" + (process.env.MK_TODO_NOTES_NAMESPACE || "main");
export class NoteError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
const conflict = () =>
  new NoteError("Note changed. Read the latest version before editing.", 409);

export async function getNote(date: string) {
  return (
    (await redis.hget<DailyNote>(key, noteDate.parse(date))) ?? emptyNote(date)
  );
}

// One hash field per written date. Keep individual responses bounded even for years of notes.
export async function notePage(input: z.infer<typeof noteRange>) {
  const { from, to, before } = noteRange.parse(input);
  if (from && to && from > to) throw new NoteError("Invalid date range.");
  const dates = (await redis.hkeys(key))
    .filter(
      (d) =>
        (!from || d >= from) && (!to || d <= to) && (!before || d < before),
    )
    .sort()
    .reverse();
  const batch = dates.slice(0, 20);
  const rows = batch.length
    ? await redis.hmget<Record<string, DailyNote>>(key, ...batch)
    : null;
  const notes = batch.flatMap((d) => (rows?.[d] ? [rows[d]] : []));
  return {
    notes,
    before: dates.length > batch.length ? batch.at(-1) : undefined,
  };
}

// Compare and write inside Redis so a stale browser tab or agent can't win a race.
export async function saveNote(input: unknown) {
  const note = schema.parse(input);
  const next: DailyNote = note.markdown.trim()
    ? { ...note, version: crypto.randomUUID() }
    : emptyNote(note.date);
  const ok = await redis.eval<string[], number>(
    `
 local raw=redis.call("HGET",KEYS[1],ARGV[1])
 local version=raw and cjson.decode(raw).version or ""
 if version~=ARGV[2] then return 0 end
 if ARGV[3]=="" then redis.call("HDEL",KEYS[1],ARGV[1])
 else redis.call("HSET",KEYS[1],ARGV[1],ARGV[3]) end
 return 1`,
    [key],
    [note.date, note.version ?? "", next.version ? JSON.stringify(next) : ""],
  );
  if (!ok) throw conflict();
  return next;
}

function appendText(markdown: string, text: string, heading?: string) {
  const join = (a: string, b: string) =>
    a
      ? a + (a.endsWith("\n\n") ? "" : a.endsWith("\n") ? "\n" : "\n\n") + b
      : b;
  if (!heading)
    return { markdown: join(markdown, text), offset: markdown.length };
  const headings: { depth: number; index: number; title: string }[] = [];
  parser.parse(markdown).iterate({
    enter(node) {
      if (
        !node.name.startsWith("ATXHeading") ||
        node.node.parent?.name !== "Document"
      )
        return;
      headings.push({
        depth: Number(node.name.slice(-1)),
        index: node.from,
        title: markdown
          .slice(node.from, node.to)
          .replace(/^#+\s*/, "")
          .replace(/\s+#+$/, "")
          .trim(),
      });
    },
  });
  const found = headings.filter((h) => h.title === heading);
  if (found.length > 1)
    throw new NoteError("More than one section matches that heading.");
  if (!found.length)
    return {
      markdown: join(markdown, "## " + heading + "\n" + text),
      offset: markdown.length,
    };
  const start = found[0];
  const end =
    headings.find((h) => h.index > start.index && h.depth <= start.depth)
      ?.index ?? markdown.length;
  return {
    markdown:
      join(markdown.slice(0, end), text) +
      (end < markdown.length ? "\n\n" + markdown.slice(end) : ""),
    offset: end,
  };
}

export async function appendNote(date: string, text: string, heading?: string) {
  for (let tries = 0; tries < 3; tries++) {
    const note = await getNote(date);
    const { markdown, offset } = appendText(note.markdown, text, heading);
    const delta = markdown.length - note.markdown.length;

    const bookmarks = note.bookmarks.map(({ from, to }) => ({
      from: from >= offset ? from + delta : from,
      to: to > offset ? to + delta : to,
    }));
    try {
      return await saveNote({ ...note, markdown, bookmarks });
    } catch (error) {
      if (!(error instanceof NoteError && error.status === 409)) throw error;
    }
  }
  throw conflict();
}
export async function editNote(
  date: string,
  version: string | null,
  markdown: string,
  bookmarks?: DailyNote["bookmarks"],
) {
  const note = await getNote(date);
  if (note.version !== version) throw conflict();
  const mapped =
    bookmarks ??
    note.bookmarks.map(({ from, to }) => {
      const passage = note.markdown.slice(from, to);
      const start = markdown.indexOf(passage);
      if (start < 0 || start !== markdown.lastIndexOf(passage))
        throw new NoteError(
          "Cannot locate a bookmark uniquely. Supply updated bookmark ranges.",
        );
      return { from: start, to: start + passage.length };
    });
  return saveNote({ date, version, markdown, bookmarks: mapped });
}
export function noteFailure(error: unknown) {
  if (error instanceof NoteError)
    return { error: error.message, status: error.status };
  if (error instanceof z.ZodError)
    return {
      error: "Invalid date, version, Markdown length or bookmark range.",
      status: 400,
    };
  return {
    error: "Notes unavailable. Check the note before retrying.",
    status: 503,
  };
}
