"use client";
import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  useSyncExternalStore,
  type ComponentProps,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  CalendarDays,
  Check,
  Undo2,
  Maximize2,
  Minimize2,
  Search,
  X,
  Plus,
  Bold,
  Italic,
} from "lucide-react";
import {
  format,
  parseISO,
  getISOWeek,
  startOfISOWeek,
  addDays,
} from "date-fns";
import { toast } from "sonner";
import type { EditorView } from "@codemirror/view";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { formatDateKey, cn } from "@/lib/utils";
import { Notebook } from "@/hooks/notebook";
import { matches, emptyNote, type Passage, type DailyNote } from "@/lib/notes";
import type { Tab } from "@/lib/types";
import { NoteEditor, formatSelection, type Selection } from "./NoteEditor";
import { TaskFromNote, type Target } from "./TaskFromNote";
import "./notes.css";

export type NoteRequest = { date: string; passage?: Passage };
type Props = {
  request: NoteRequest | null;
  close: () => void;
  show: (source: Target) => void;
  tabs: Tab[];
  expanded: boolean;
  expand: (expanded: boolean) => void;
};
const none: Passage[] = [];
const label = (date: string, today: string) =>
  date === today
    ? "Today"
    : date === formatDateKey(addDays(parseISO(today), -1))
      ? "Yesterday"
      : format(parseISO(date), "EEEE");
function IconButton({
  title,
  ...props
}: ComponentProps<typeof Button> & { title: string }) {
  return (
    <Button
      size="icon"
      variant="ghost"
      className="size-11 text-white/70 hover:bg-white/10 hover:text-white aria-pressed:bg-purple-400/15 aria-pressed:text-purple-300 data-[state=open]:text-purple-300"
      title={title}
      aria-label={title}
      {...props}
    />
  );
}
function DeleteDay({
  note,
  remove,
}: {
  note: DailyNote;
  remove: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 2500);
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setConfirming(false);
        button.current?.focus();
      }
    };
    const outside = (event: PointerEvent) => {
      if (!button.current?.parentElement?.contains(event.target as Node))
        setConfirming(false);
    };
    document.addEventListener("keydown", cancel);
    document.addEventListener("pointerdown", outside);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", cancel);
      document.removeEventListener("pointerdown", outside);
    };
  }, [confirming]);
  const title =
    (confirming ? "Confirm delete " : "Delete note for ") + note.date;
  return (
    <div
      className={cn(
        "flex shrink-0 items-center rounded-md",
        confirming && "ring-1 ring-white/10",
      )}
    >
      {confirming && (
        <IconButton
          title={"Cancel delete " + note.date}
          className="size-11 bg-white/5 rounded-r-none text-white/70 hover:bg-white/10"
          onClick={() => {
            setConfirming(false);
            button.current?.focus();
          }}
        >
          <Undo2 />
        </IconButton>
      )}
      <Button
        ref={button}
        variant="ghost"
        size="icon"
        title={title}
        aria-label={title}
        className={cn(
          "size-11 motion-reduce:transition-none",
          confirming
            ? "rounded-l-none bg-red-500/15 text-red-400 hover:bg-red-500/30 dark:hover:bg-red-500/30 hover:text-red-300"
            : "text-white/55 hover:bg-white/5 dark:hover:bg-white/5 hover:text-red-400",
        )}
        disabled={busy || (!note.markdown.trim() && !note.bookmarked)}
        onClick={async () => {
          if (!confirming) {
            setConfirming(true);
            return;
          }
          setConfirming(false);
          setBusy(true);
          try {
            await remove();
          } finally {
            setBusy(false);
          }
        }}
      >
        {confirming ? <Check /> : <X />}
      </Button>
    </div>
  );
}

function Period({ date, previous }: { date: string; previous?: string }) {
  const day = parseISO(date),
    mon = startOfISOWeek(day);
  const month = previous?.slice(0, 7) !== date.slice(0, 7);
  const week =
    !previous ||
    formatDateKey(startOfISOWeek(parseISO(previous))) !== formatDateKey(mon);
  return (
    <>
      {month && <h2 className="month">{format(day, "MMMM yyyy")}</h2>}
      {week && (
        <div className="week">
          Week {getISOWeek(day)}{" "}
          <span>
            {format(mon, "MMM d")} – {format(addDays(mon, 6), "MMM d")}
          </span>
        </div>
      )}
    </>
  );
}
function Saved({
  notes,
  go,
  change,
}: {
  notes: DailyNote[];
  go: (n: NoteRequest) => void;
  change: (n: DailyNote) => void;
}) {
  const saved = notes.filter((n) => n.bookmarked);
  return (
    <>
      <h2 className="p-3 font-medium">Bookmarked days</h2>
      {saved.length ? (
        saved.map((note) => (
          <div
            key={note.date}
            className="flex items-center border-t border-white/10"
          >
            <button
              className="min-h-11 min-w-0 flex-1 rounded-md p-3 text-left hover:bg-white/5 focus-visible:ring-2"
              onClick={() => go({ date: note.date })}
            >
              <span className="block text-xs text-purple-300">
                {format(parseISO(note.date), "EEE, MMM d, yyyy")}
              </span>
              <span className="line-clamp-2 wrap-anywhere">
                {note.markdown.replace(/^#+\s+/gm, "")}
              </span>
            </button>
            <IconButton
              title={"Unbookmark " + note.date}
              onClick={() => change({ ...note, bookmarked: false })}
            >
              <Bookmark className="fill-purple-300 text-purple-300" />
            </IconButton>
          </div>
        ))
      ) : (
        <p className="p-3 text-white/70">No bookmarked days yet.</p>
      )}
    </>
  );
}

export default function NotesPanel({
  request,
  close,
  show,
  tabs,
  expanded,
  expand,
}: Props) {
  const [book] = useState(() => new Notebook());
  const { notes, loaded, failed, pending, errors } = useSyncExternalStore(
    book.subscribe,
    book.snapshot,
  );
  const opened = !!request;
  const [today, setToday] = useState(() => formatDateKey(new Date()));
  const paper = useRef<HTMLDivElement>(null);
  const views = useRef(new Map<string, EditorView>());
  const register = useCallback((date: string, v: EditorView | null) => {
    if (v) views.current.set(date, v);
    else views.current.delete(date);
  }, []);
  const [dialog, setDialog] = useState<"calendar" | "saved" | null>(null);
  const [task, setTask] = useState<Pick<Selection, "text" | "date"> | null>(null);
  const [cursor, setCursor] = useState<NoteRequest | null>(null);
  const [active, setActive] = useState(today);
  const [showToday, setShowToday] = useState(false);
  const [finder, setFinder] = useState(false);
  const [term, setTerm] = useState("");
  const [index, setIndex] = useState(0);
  const [toolbar, setToolbar] = useState<{
    s: Selection;
    x: number;
    y: number;
  } | null>(null);
  const [width, setWidth] = useState<number>(() => {
    try {
      return Number(localStorage.getItem("mk-todo:notes-width")) || 0;
    } catch {
      return 0;
    }
  });
  const [drag, setDrag] = useState(false);
  const [historyCount, setHistoryCount] = useState(18);
  const searchRef = useRef<HTMLInputElement>(null);
  const hits = useMemo(
    () => matches(notes, finder ? term : ""),
    [notes, term, finder],
  );
  const current = hits.length ? hits[index % hits.length] : undefined;
  const all = useMemo(() => {
    const map = new Map(
      notes
        .filter(
          (n) =>
            n.markdown ||
            n.bookmarked ||
            n.date === cursor?.date ||
            n.date === today,
        )
        .map((n) => [n.date, n]),
    );
    for (const d of [today, cursor?.date])
      if (d && !map.has(d)) map.set(d, emptyNote(d));
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [today, cursor, notes]);
  const activeDate = current?.date ?? cursor?.date ?? today;
  const first = Math.max(
    0,
    Math.min(
      all.length - historyCount,
      all.findIndex((n) => n.date === activeDate) - 2,
      all.findIndex((n) => n.date === today) - 2,
    ),
  );
  const visible = all.slice(first);

  function go(n: NoteRequest) {
    setDialog(null);
    setFinder(false);
    setTerm("");
    setToolbar(null);
    setCursor(n);
  }
  async function removeDay(note: DailyNote) {
    setToolbar(null);
    try {
      const undo = await book.remove(note);
      setCursor((old) => (old?.date === note.date ? null : old));
      let fired = false;
      toast.success("Note deleted", {
        duration: 6000,
        action: {
          label: "Undo",
          onClick: async () => {
            if (fired) return;
            fired = true;
            try {
              await undo();
              go({ date: note.date });
            } catch (error) {
              toast.error(
                error instanceof Error ? error.message : "Could not undo",
              );
            }
          },
        },
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete note",
      );
    }
  }
  function openFind() {
    setDialog(null);
    setFinder(true);
    setIndex(0);
    requestAnimationFrame(() => {
      searchRef.current?.focus();
      searchRef.current?.select();
    });
  }
  function beginResize(w: number) {
    const next = Math.max(352, Math.min(window.innerWidth - 300, w));
    setWidth(next);
  }
  useEffect(() => {
    if (drag) return;
    try {
      localStorage.setItem("mk-todo:notes-width", String(width));
    } catch {
      /* Storage is optional. */
    }
  }, [width, drag]);
  const stopFind = useCallback(() => {
    setFinder(false);
    if (current) setCursor({ date: current.date, passage: current });
  }, [current]);
  function resetWidth() {
    setWidth(0);
  }
  const updatePosition = useCallback(() => {
    const list = paper.current;
    if (!list) return;
    const top = list.getBoundingClientRect().top;
    const point = top + Math.min(155, list.clientHeight * 0.29);
    const pages = Array.from(
      list.querySelectorAll<HTMLElement>("[data-note-date]"),
    );
    const currentPage = pages.find(
      (p) => p.getBoundingClientRect().bottom > point,
    );
    if (currentPage) setActive(currentPage.dataset.noteDate!);
    const y = pages
      .find((p) => p.dataset.noteDate === today)
      ?.getBoundingClientRect().top;
    setShowToday(y === undefined || y - top > 160 || y < top - 180);
  }, [today]);
  useEffect(() => {
    if (!opened) return;
    const reload = () => {
      setToday(formatDateKey(new Date()));
      void book.reload();
    };
    reload();
    const interval = setInterval(
      () => setToday(formatDateKey(new Date())),
      30000,
    );
    const flush = () => {
      if (document.hidden) void book.flush();
    };
    window.addEventListener("focus", reload);
    window.addEventListener("mk:agent-update", reload);
    document.addEventListener("visibilitychange", flush);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", reload);
      window.removeEventListener("mk:agent-update", reload);
      document.removeEventListener("visibilitychange", flush);
      void book.flush();
    };
  }, [opened, book]);
  useEffect(() => {
    if (!pending) return;
    const unload = (e: BeforeUnloadEvent) => {
      if (book.snapshot().pending) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [book, pending]);
  const hasError = Object.keys(errors).length > 0;
  useEffect(() => {
    if (hasError && !opened)
      toast.error("Reopen Notes to resolve an unsaved draft.", {
        id: "note-error",
      });
    else toast.dismiss("note-error");
  }, [hasError, opened]);
  useEffect(() => {
    if (!opened) return;
    const keys = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        task ||
        document.querySelector('[role="dialog"][data-state="open"]')
      )
        return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openFind();
      }
      if (e.key !== "Escape" || e.defaultPrevented || dialog) return;
      if (toolbar) setToolbar(null);
      else if (finder) stopFind();
      else close();
    };
    const hide = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".note-selection")) setToolbar(null);
    };
    window.addEventListener("keydown", keys);
    document.addEventListener("pointerdown", hide);
    return () => {
      window.removeEventListener("keydown", keys);
      document.removeEventListener("pointerdown", hide);
    };
  }, [opened, task, toolbar, finder, dialog, close, stopFind]);
  useEffect(() => {
    if (!request) return;
    const frame = requestAnimationFrame(() => {
      go(request);
    });
    return () => cancelAnimationFrame(frame);
  }, [request]);
  useEffect(() => {
    if (!loaded || !opened || !cursor) return;
    const destination = current
      ? { date: current.date, passage: current }
      : cursor;
    const frame = requestAnimationFrame(() => {
      const view = views.current.get(destination.date),
        list = paper.current;
      if (!view || !list) return;
      const page = view.dom.closest("section")!;
      const len = view.state.doc.length;
      const anchor = Math.min(
        destination.passage?.from ?? (destination.date === today ? len : 0),
        len,
      );
      const head = Math.min(destination.passage?.to ?? anchor, len);
      if (!finder) {
        view.contentDOM.focus({ preventScroll: true });
        view.dispatch({ selection: { anchor, head } });
      }
      const rect = list.getBoundingClientRect(),
        bounds = page.getBoundingClientRect();
      const line = view.coordsAtPos(anchor);
      const top =
        destination.date === today && !destination.passage
          ? bounds.bottom - rect.bottom
          : line && line.top - bounds.top > rect.height * 0.4
            ? line.top - rect.top - rect.height * 0.35
            : bounds.top - rect.top;
      list.scrollTop += top;
      updatePosition();
    });
    return () => cancelAnimationFrame(frame);
  }, [cursor, current, updatePosition, opened, loaded, today, finder]);
  function select(s: Selection | null, action?: "task") {
    if (!s || finder || task) {
      setToolbar(null);
      return;
    }
    if (action === "task") {
      setToolbar(null);
      setTask({text:s.text, date:s.date});
      return;
    }
    const r = s.view.coordsAtPos(s.from);
    if (!r || r.top < 50) return;
    setToolbar({
      s,
      x: Math.min(window.innerWidth - 237, Math.max(6, r.left - 10)),
      y: r.top < 155 ? r.bottom + 8 : r.top - 56,
    });
  }
  const move = (delta: number) =>
    setIndex((i) => (i + delta + hits.length) % hits.length);
  if (!opened) return null;
  return (
    <>
      <aside
        aria-label="Daily notes"
        className={cn(
          "daily-notes",
          expanded && "expanded",
          drag && "resizing",
        )}
        style={{ width: width || undefined }}
      >
        <div
          role="separator"
          tabIndex={0}
          aria-label="Notes width"
          aria-orientation="vertical"
          aria-valuenow={Math.min(
            100,
            Math.round(
              (100 *
                (width ||
                  Math.min(510, Math.max(370, window.innerWidth * 0.39)))) /
                window.innerWidth,
            ),
          )}
          className="note-grip"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag(true);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              beginResize(window.innerWidth - e.clientX);
          }}
          onLostPointerCapture={() => setDrag(false)}
          onDoubleClick={resetWidth}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              beginResize(
                e.currentTarget.parentElement!.clientWidth +
                  (e.key === "ArrowLeft" ? 32 : -32),
              );
            }
          }}
        />
        <div className="note-bar">
          <h2 className="mr-auto font-medium">Notes</h2>
          <Popover
            open={dialog === "calendar"}
            onOpenChange={(open) => setDialog(open ? "calendar" : null)}
          >
            <PopoverTrigger asChild>
              <IconButton title="Browse dates">
                <CalendarDays />
              </IconButton>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              collisionPadding={4}
              className="note-pop w-auto p-1 max-h-[80dvh] overflow-auto"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <Calendar
                mode="single"
                weekStartsOn={1}
                defaultMonth={parseISO(active)}
                selected={parseISO(active)}
                className="[--cell-size:44px] p-1"
                showOutsideDays={false}
                modifiers={{
                  bookmarked: notes
                    .filter((n) => n.bookmarked)
                    .map((n) => parseISO(n.date)),
                  written: notes
                    .filter((n) => n.markdown.trim())
                    .map((n) => parseISO(n.date)),
                }}
                modifiersClassNames={{
                  written: "has-note",
                  bookmarked: "bookmarked-day",
                }}
                onDayClick={(day) => go({ date: formatDateKey(day) })}
              />
              <Button
                variant="ghost"
                className="h-11 w-full text-purple-300"
                onClick={() => go({ date: today })}
              >
                Today
              </Button>
            </PopoverContent>
          </Popover>
          <IconButton
            title="Find in notes"
            aria-pressed={finder}
            onClick={() => (finder ? stopFind() : openFind())}
          >
            <Search />
          </IconButton>
          <Popover
            open={dialog === "saved"}
            onOpenChange={(open) => setDialog(open ? "saved" : null)}
          >
            <PopoverTrigger asChild>
              <IconButton title="Bookmarked days">
                <Bookmark />
              </IconButton>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="note-pop max-h-[70dvh] w-[min(360px,94vw)] overflow-auto p-2"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <Saved notes={notes} go={go} change={book.edit} />
            </PopoverContent>
          </Popover>
          <IconButton
            title={expanded ? "Show tasks" : "Expand notes"}
            className="size-11 max-md:hidden text-white/70"
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          <IconButton title="Close notes" onClick={close}>
            <X />
          </IconButton>
        </div>
        {finder && (
          <div className="flex items-center border-b border-white/10 pl-4 pr-2">
            <input
              ref={searchRef}
              className="h-11 min-w-0 flex-1 text-base outline-purple-400"
              placeholder="Find in notes"
              aria-label="Find in notes"
              value={term}
              onChange={(e) => {
                setIndex(0);
                setTerm(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && hits.length) move(e.shiftKey ? -1 : 1);
              }}
            />
            <span className="text-xs text-white/70" role="status">
              {hits.length
                ? (index % hits.length) + 1 + " / " + hits.length
                : term
                  ? "No matches"
                  : ""}
            </span>
            <IconButton
              title="Previous match"
              disabled={!hits.length}
              onClick={() => move(-1)}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              title="Next match"
              disabled={!hits.length}
              onClick={() => move(1)}
            >
              <ArrowDown />
            </IconButton>
            <IconButton title="Close find" onClick={stopFind}>
              <X />
            </IconButton>
          </div>
        )}
        {failed ? (
          <div role="alert" className="p-4">
            Couldn’t refresh notes.{" "}
            <Button
              variant="ghost"
              className="h-11"
              onClick={() => book.reload()}
            >
              Retry
            </Button>
          </div>
        ) : (
          !loaded && (
            <p role="status" className="p-4">
              Loading notes…
            </p>
          )
        )}
        {Object.entries(errors).map(([date, error]) => (
          <div key={date} role="alert" className="p-3 text-sm bg-[#392835]">
            {date} ·{" "}
            {error === "conflict" ? (
              <>
                Another edit was saved. Your draft is still here.
                <Button
                  className="h-11"
                  variant="ghost"
                  onClick={() => book.resolve(date, "both")}
                >
                  Append my draft
                </Button>
                <Button
                  className="h-11"
                  variant="ghost"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Discard your draft and load the saved note?",
                      )
                    )
                      void book.resolve(date, "server");
                  }}
                >
                  Discard draft
                </Button>
              </>
            ) : error === "invalid" ? (
              "Check the 50,000 character limit."
            ) : (
              <>
                Draft unsaved.{" "}
                <Button
                  className="h-11"
                  variant="ghost"
                  onClick={() => book.resolve(date, "retry")}
                >
                  Retry
                </Button>
              </>
            )}
          </div>
        ))}
        <div
          className="note-paper"
          ref={paper}
          onScroll={(e) => {
            setToolbar(null);
            updatePosition();
            if (first > 0 && e.currentTarget.scrollTop < 60)
              setHistoryCount(all.length - first + 18);
          }}
        >
          {loaded &&
            visible.map((n, i) => {
              const d = parseISO(n.date),
                title = label(n.date, today),
                isToday = n.date === today;
              const found = hits.length
                ? hits.filter((h) => h.date === n.date)
                : none;
              return (
                <div className="note-day" key={n.date}>
                  {(i > 0 || n.date !== today) && (
                    <Period date={n.date} previous={visible[i - 1]?.date} />
                  )}
                  <section
                    data-note-date={n.date}
                    className={cn(isToday && "current", !n.markdown && "blank")}
                  >
                    <div className="stamp">
                      <button
                        title="Show tasks for this date"
                        onClick={() => show({ type: "day", date: n.date })}
                      >
                        {title} · {format(d, "MMM d")}
                      </button>
                      <div className="order-3 flex items-center -mr-3">
                        <IconButton
                          title={
                            (n.bookmarked ? "Unbookmark " : "Bookmark ") +
                            n.date
                          }
                          aria-pressed={n.bookmarked}
                          onClick={() =>
                            book.edit({ ...n, bookmarked: !n.bookmarked })
                          }
                        >
                          <Bookmark
                            className={cn(n.bookmarked && "fill-current")}
                          />
                        </IconButton>
                        <DeleteDay note={n} remove={() => removeDay(n)} />
                      </div>
                    </div>
                    <NoteEditor
                      note={n}
                      label={title}
                      change={book.edit}
                      register={register}
                      select={select}
                      hits={found}
                      current={current?.date === n.date ? current : undefined}
                    />
                  </section>
                </div>
              );
            })}
        </div>
        {showToday && (
          <Button
            variant="secondary"
            className="absolute z-10 bottom-5 right-6 h-11 rounded-full bg-[#30283b] border border-purple-300/30 text-purple-200"
            onClick={() => go({ date: today })}
          >
            <ArrowDown />
            Today
          </Button>
        )}
        <span role="status" className="sr-only">
          {pending ? "Saving notes" : "Notes saved"}
        </span>
      </aside>
      {toolbar && opened && (
        <div
          role="toolbar"
          aria-label="Selected passage"
          className="note-selection fixed z-50 flex rounded-lg bg-[#27262c] p-0.5 shadow-xl border border-white/20"
          style={{ left: toolbar.x, top: toolbar.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <Button
            className="h-11"
            variant="ghost"
            onClick={() => select(toolbar.s, "task")}
          >
            <Plus />
            Create task
          </Button>
          <IconButton
            title="Bold"
            onClick={() => formatSelection(toolbar.s, "**")}
          >
            <Bold />
          </IconButton>
          <IconButton
            title="Italic"
            onClick={() => formatSelection(toolbar.s, "*")}
          >
            <Italic />
          </IconButton>
        </div>
      )}
      {task && (
        <TaskFromNote
          tabs={tabs}
          text={task.text}
          noteDate={task.date}
          close={() => setTask(null)}
          show={show}
        />
      )}
    </>
  );
}
