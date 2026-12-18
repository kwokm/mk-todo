export type Passage = { from: number; to: number };
export type DailyNote = {
  date: string;
  markdown: string;
  bookmarked: boolean;
  version: string | null;
};
export type NoteHit = Passage & { date: string; excerpt: string };
export const emptyNote = (date: string): DailyNote => ({
  date,
  markdown: "",
  version: null,
  bookmarked: false,
});
// Promote existing passage bookmarks as saved notes and tab drafts are read.
export function normalizeNote(
  note: DailyNote | (Omit<DailyNote, "bookmarked"> & { bookmarks: Passage[] }),
): DailyNote {
  if ("bookmarked" in note) return note;
  const { bookmarks, ...rest } = note;
  return { ...rest, bookmarked: !!bookmarks?.length };
}
export const noteLimit = 50000;

export function matches(
  notes: DailyNote[],
  term: string,
  limit = Infinity,
): NoteHit[] {
  const hits: NoteHit[] = [];
  const needle = term.trim();
  if (!needle) return hits;
  const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  for (const { date, markdown } of notes) {
    for (const match of markdown.matchAll(re)) {
      const from = match.index!,
        to = from + match[0].length;
      hits.push({
        date,
        from,
        to,
        excerpt: markdown.slice(Math.max(0, from - 40), to + 65).trim(),
      });
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}
