import { emptyNote, normalizeNote, type DailyNote } from "@/lib/notes";

type Issue = "conflict" | "failed" | "invalid";
type State = {
  notes: DailyNote[];
  pending: number;
  errors: Record<string, Issue>;
  loaded: boolean;
  failed: boolean;
};
const draftsKey = "mk-todo:daily-note-drafts";

// Read newest pages first. The same data backs calendar indicators, passages and search.
export async function loadNotes(signal?: AbortSignal) {
  const notes: DailyNote[] = [];
  let before: string | undefined;
  do {
    const res = await fetch(
      "/api/notes" + (before ? "?before=" + before : ""),
      { signal, cache: "no-store" },
    );
    if (!res.ok) throw Error("Notes unavailable");
    const page = await res.json();
    notes.push(...page.notes);
    before = page.before;
  } while (before);
  return notes;
}

function putNote(note: DailyNote) {
  return fetch("/api/notes", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(note),
  });
}

// Only omit a shared prefix when it is the exact revision both writers started from.
// With unrelated edits, "Append my draft" preserves the whole local document.
function appendDraft(latest: DailyNote, draft: DailyNote, base: string) {
  const shared =
    latest.markdown.startsWith(base) && draft.markdown.startsWith(base)
      ? base.length
      : 0;
  const suffix = draft.markdown.slice(shared).replace(/^\n{1,2}/, "");
  const prefix = latest.markdown + (suffix && latest.markdown ? "\n\n" : "");
  return {
    ...latest,
    markdown: prefix + suffix,
    bookmarked: latest.bookmarked || draft.bookmarked,
  };
}

// Keep the editor's optimistic document separate from the last acknowledged revision.
// A saved version must be handed to the next write, even when it was typed mid-flight.
export class Notebook {
  private docs = new Map<string, DailyNote>();
  private bases = new Map<string, string>();
  private dirty = new Set<string>();
  private issues: Record<string, Issue> = {};
  private listeners = new Set<() => void>();
  private saving?: Promise<void>;
  private scheduled?: ReturnType<typeof setTimeout>;
  private serial = 0;
  private state: State = {
    notes: [],
    pending: 0,
    errors: {},
    loaded: false,
    failed: false,
  };
  constructor() {
    try {
      const drafts: { note: DailyNote; base: string }[] = JSON.parse(
        sessionStorage.getItem(draftsKey) ?? "[]",
      );
      for (const { note: d, base } of drafts) {
        this.bases.set(d.date, base);
        this.docs.set(d.date, normalizeNote(d));
        this.dirty.add(d.date);
      }
    } catch {
      /* Storage may be unavailable in a private window. */
    }
    this.publish();
  }
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };
  snapshot = () => this.state;
  private publish() {
    this.state = {
      ...this.state,
      notes: Array.from(this.docs.values()).sort((a, b) =>
        b.date.localeCompare(a.date),
      ),
      errors: { ...this.issues },
      pending: this.dirty.size,
    };
    this.listeners.forEach((cb) => cb());
  }
  private persist() {
    try {
      if (this.dirty.size)
        sessionStorage.setItem(
          draftsKey,
          JSON.stringify(
            [...this.dirty].map((key) => ({
              note: this.docs.get(key),
              base: this.bases.get(key),
            })),
          ),
        );
      else sessionStorage.removeItem(draftsKey);
    } catch {
      /* beforeunload still protects an unsaved change. */
    }
    this.publish();
  }
  async reload() {
    const serial = ++this.serial;
    try {
      const saved = await loadNotes();
      if (this.serial !== serial) return;
      const fresh = new Map(saved.map((n) => [n.date, n]));
      for (const date of this.dirty) fresh.set(date, this.docs.get(date)!);
      this.docs = fresh;
      this.state = { ...this.state, loaded: true, failed: false };
      this.publish();
      if (this.dirty.size) void this.flush();
    } catch {
      if (serial === this.serial) {
        this.state = { ...this.state, failed: true };
        this.publish();
      }
    }
  }
  edit = (note: DailyNote) => {
    if (!this.dirty.has(note.date))
      this.bases.set(note.date, this.docs.get(note.date)?.markdown ?? "");
    this.docs.set(note.date, {
      ...note,
      version: this.docs.get(note.date)?.version ?? null,
    });
    this.dirty.add(note.date);
    if (this.issues[note.date] !== "conflict") delete this.issues[note.date];
    this.persist();
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => void this.flush(), 500);
  };
  // Only offer Undo after Redis confirms the deletion. The same version check
  // protects both directions, including a day re-created by another client.
  async remove(note: DailyNote) {
    const { date } = note;
    await this.flush();
    const saved = this.docs.get(date);
    if (
      this.dirty.has(date) ||
      !saved?.version ||
      saved.markdown !== note.markdown ||
      saved.bookmarked !== note.bookmarked
    )
      throw Error("Note changed or unsaved. Check the note before deleting.");
    await this.replaceDay({ ...emptyNote(date), version: saved.version });
    return async () => {
      if (this.dirty.has(date) || this.docs.get(date)?.version)
        throw Error("This day has changed. Your new note was kept.");
      await this.replaceDay({ ...saved, version: null });
    };
  }
  private async replaceDay(note: DailyNote) {
    const res = await putNote(note);
    if (res.status === 409) {
      void this.reload();
      throw Error("This day has changed. The newer note was kept.");
    }
    if (!res.ok) throw Error("Could not update the note.");
    const saved: DailyNote = await res.json();
    this.serial++;
    if (this.dirty.has(note.date)) return;
    if (saved.version) this.docs.set(note.date, saved);
    else this.docs.delete(note.date);
    this.publish();
  }
  async resolve(date: string, choice: "retry" | "server" | "both") {
    try {
      if (choice !== "retry") {
        const res = await fetch("/api/notes?date=" + date, {
          cache: "no-store",
        });
        if (!res.ok) throw Error();
        const latest: DailyNote = await res.json();
        const draft = this.docs.get(date)!;
        if (choice === "both") {
          this.docs.set(
            date,
            appendDraft(latest, draft, this.bases.get(date) ?? ""),
          );
          this.bases.set(date, latest.markdown);
        } else {
          this.docs.set(date, latest);
          this.dirty.delete(date);
          this.bases.delete(date);
        }
      }
      delete this.issues[date];
      this.persist();
      await this.flush();
    } catch {
      this.issues[date] = "conflict";
      this.publish();
    }
  }
  flush = () => {
    clearTimeout(this.scheduled);
    return (this.saving ??= this.drain().finally(() => {
      this.saving = undefined;
    }));
  };
  private async drain() {
    while (true) {
      const key = [...this.dirty].find((date) => !this.issues[date]);
      if (!key) break;
      const sent = this.docs.get(key) ?? emptyNote(key);
      try {
        const res = await putNote(sent);
        if (!res.ok) {
          this.issues[key] =
            res.status === 409
              ? "conflict"
              : res.status === 400
                ? "invalid"
                : "failed";
        } else {
          const saved: DailyNote = await res.json();
          this.serial++;
          const current = this.docs.get(key)!;
          if (current === sent) {
            this.docs.set(key, saved);
            this.dirty.delete(key);
            this.bases.delete(key);
          } else {
            this.docs.set(key, { ...current, version: saved.version });
            this.bases.set(key, saved.markdown);
          }
        }
      } catch {
        this.issues[key] = "failed";
      }
      this.persist();
    }
  }
}
