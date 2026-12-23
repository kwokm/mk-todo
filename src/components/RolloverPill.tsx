"use client";

import { useId, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Check, ChevronDown } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  type RolloverTodo,
  useCompleteRolloverTodo,
  useRolloverCandidates,
  useSweepRollover,
} from "@/hooks/useTodos";
import { PriorityMark } from "./TaskOptions";
import { renderMarkdown } from "@/lib/markdown";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;

function utcDay(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** "Yesterday", else "Mon, Nov 30", for a `day:YYYY-MM-DD` source. */
export function rolloverDayLabel(fromSource: string, todayKey: string): string {
  const day = utcDay(fromSource.slice(4));
  if (utcDay(todayKey) - day === DAY_MS) return "Yesterday";
  return new Date(day).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Pressing Undo on a toast must not dismiss the preview: an undone single
 * move puts its row back in the list still open beside it.
 */
export function keepOpenOverToasts(event: {
  target: EventTarget | null;
  preventDefault(): void;
}) {
  if (
    event.target instanceof Element &&
    event.target.closest("[data-sonner-toast], [data-sonner-toaster]")
  ) {
    event.preventDefault();
  }
}

/**
 * Rows take the refetch's copy, so one dragged to another earlier day
 * meanwhile is listed and moved from where it lives, and its order, so an
 * undone move returns to its true place. Rows checked or unchecked here
 * (`held`), and rows the refetch lacks, keep their last known copy and
 * their place: before the next row of their own day that follows the
 * refetch, else at that day's end.
 */
function mergeRows(
  rows: RolloverTodo[],
  todos: RolloverTodo[],
  held: ReadonlyMap<string, boolean>
): RolloverTodo[] {
  const fresh = new Map(todos.map((t) => [t.id, t]));
  const current = rows.map((r) => fresh.get(r.id) ?? r);
  const follows = (r: RolloverTodo) => fresh.has(r.id) && !held.has(r.id);
  const before = new Map<string, RolloverTodo[]>();
  const atDayEnd: RolloverTodo[] = [];
  current.forEach((row, i) => {
    if (follows(row)) return;
    const next = current
      .slice(i + 1)
      .find((r) => r.fromSource === row.fromSource && follows(r));
    if (next) before.set(next.id, [...(before.get(next.id) ?? []), row]);
    else atDayEnd.push(row);
  });
  return [
    ...todos.filter((t) => !held.has(t.id)).flatMap((t) => [...(before.get(t.id) ?? []), t]),
    // The day sort below is stable, so these close their own day's group.
    ...atDayEnd,
  ];
}

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-[#9333ea] focus-visible:ring-offset-0";

const rowButton = cn(
  "flex size-11 shrink-0 items-center justify-center rounded-sm transition-colors duration-150",
  focusRing
);

/**
 * Soft rollover: shown under today's heading when past days (14-day
 * lookback) hold unfinished todos. Opens a preview to check items off,
 * move one to today, or move them all.
 */
export function RolloverPill({ todayKey }: { todayKey: string }) {
  const { data, isError, refetch } = useRolloverCandidates(todayKey);
  const sweep = useSweepRollover();
  const complete = useCompleteRolloverTodo();
  const idPrefix = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  // Rows whose move is in flight; a second click must not send another.
  const moving = useRef(new Set<string>());

  const [open, setOpen] = useState(false);
  // The list as last merged; rows checked here don't reshuffle.
  const [rows, setRows] = useState<RolloverTodo[]>([]);
  // Rows checked or unchecked here (id → completed). They stay listed,
  // struck through, until the popover closes, so a stray tap is undoable.
  const [touched, setTouched] = useState<Map<string, boolean>>(new Map());

  const todos = useMemo(() => data?.todos ?? [], [data]);
  const live = useMemo(() => new Set(todos.map((t) => t.id)), [todos]);

  // Closed, rows go unused until opening resets them, so refetches skip it.
  const [syncedTodos, setSyncedTodos] = useState(todos);
  if (open && todos !== syncedTodos) {
    setSyncedTodos(todos);
    setRows((prev) => mergeRows(prev, todos, touched));
  }
  // Oldest day first; day keys sort chronologically, and the sort is stable.
  const visible = rows
    .filter((r) => live.has(r.id) || touched.has(r.id))
    .sort((a, b) => a.fromSource.localeCompare(b.fromSource));
  const pending = visible.filter((r) => !touched.get(r.id));

  // A refetch can empty the list (swept from another tab); with nothing
  // checked here left to undo, close rather than show an empty popover.
  if (open && !visible.length) setOpen(false);

  const bySource = new Map<string, RolloverTodo[]>();
  for (const todo of visible) {
    bySource.set(todo.fromSource, [...(bySource.get(todo.fromSource) ?? []), todo]);
  }
  const groups = [...bySource];

  if (isError && !data) {
    return (
      <button type="button" className={cn("min-h-11 text-xs text-muted-foreground", focusRing)}
        onClick={() => refetch()}>
        Retry loading earlier tasks
      </button>
    );
  }
  if (!todos.length && !open) return null;

  const count = open ? pending.length : todos.length;
  const toSource = `day:${todayKey}`;

  function handleOpenChange(next: boolean) {
    if (next) {
      setRows(todos);
      setSyncedTodos(todos);
      setTouched(new Map());
    }
    setOpen(next);
  }

  /** Keep focus in the list as a row leaves it; close once it's empty. */
  function afterRemoving(ids: Set<string>) {
    const remaining = visible.filter((r) => !ids.has(r.id));
    if (!remaining.length) {
      setOpen(false);
      return;
    }
    const index = visible.findIndex((r) => ids.has(r.id));
    const next = remaining[Math.min(index, remaining.length - 1)];
    requestAnimationFrame(() => {
      const row = contentRef.current?.querySelector<HTMLElement>(
        `[data-rollover-id="${next.id}"]`
      );
      (
        row?.querySelector<HTMLElement>('[data-action="move"]') ??
        row?.querySelector<HTMLElement>('[role="checkbox"]')
      )?.focus();
    });
  }

  function moveOne(todo: RolloverTodo) {
    if (moving.current.has(todo.id)) return;
    moving.current.add(todo.id);
    setTouched((prev) => {
      const nextTouched = new Map(prev);
      nextTouched.delete(todo.id);
      return nextTouched;
    });
    afterRemoving(new Set([todo.id]));
    sweep
      .mutateAsync({ todos: [todo], toSource })
      .catch(() => {})
      .finally(() => moving.current.delete(todo.id));
  }

  function moveAll() {
    setOpen(false);
    const todos = pending.filter((t) => !moving.current.has(t.id));
    if (!todos.length) return;
    sweep.mutate({ todos, toSource });
  }

  function toggle(todo: RolloverTodo) {
    const completed = !touched.get(todo.id);
    const mark = (value: boolean) =>
      setTouched((prev) => new Map(prev).set(todo.id, value));
    mark(completed);
    complete.mutateAsync({ todo, completed })
      .catch(() => mark(!completed))
      .finally(() => {
        // Once reopened, follow the live preview again (including removals in another tab).
        setTouched((prev) => {
          if (prev.get(todo.id) !== false) return prev;
          const next = new Map(prev);
          next.delete(todo.id);
          return next;
        });
      });
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "group relative mt-1 flex items-center gap-1 rounded-sm px-1 py-0.5 text-[11px] tracking-wide text-muted-foreground transition-colors duration-150 hover:bg-white/5 hover:text-white data-[state=open]:text-white",
            // Invisible hit area: 44px tall without moving the header.
            "before:absolute before:inset-x-0 before:-inset-y-3 before:content-['']",
            focusRing
          )}
        >
          {count ? `${count} unfinished from earlier` : "All caught up"}
          <ChevronDown className="size-3 transition-transform duration-150 group-data-[state=open]:rotate-180" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="start"
        sideOffset={8}
        aria-label="Unfinished from earlier"
        onInteractOutside={keepOpenOverToasts}
        className="flex max-h-[min(28rem,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-2rem)] flex-col border-[#1a1a1a] bg-[#0a0a0a] p-0"
      >
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {groups.map(([source, items], g) => (
            <section key={source} aria-labelledby={`${idPrefix}-day-${g}`}>
              <h3
                id={`${idPrefix}-day-${g}`}
                className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wider text-muted-foreground"
              >
                {rolloverDayLabel(source, todayKey)}
              </h3>
              <ul>
                {items.map((todo) => {
                  const done = touched.get(todo.id) === true;
                  const textId = `${idPrefix}-text-${todo.id}`;
                  return (
                    <li
                      key={todo.id}
                      data-rollover-id={todo.id}
                      className="flex items-start gap-1 px-1.5 transition-colors duration-150 hover:bg-[#111]"
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={done}
                        aria-labelledby={textId}
                        onClick={() => toggle(todo)}
                        className={cn(rowButton, "group/check")}
                      >
                        <span
                          className={cn(
                            "flex size-4 items-center justify-center rounded-sm border transition-colors duration-150",
                            done
                              ? "border-[#9333ea] bg-[#9333ea]/15 text-[#9333ea]"
                              : "border-white/40 text-transparent group-hover/check:text-white/40"
                          )}
                        >
                          <Check className="size-3" />
                        </span>
                      </button>
                      <span
                        id={textId}
                        className={cn(
                          "min-w-0 flex-1 break-words py-3 text-sm leading-5 text-white/90",
                          todo.focused && !done && "font-bold text-purple-300",
                          todo.next && !done && "font-medium text-[#ff8788]",
                          done && "text-muted-foreground line-through"
                        )}
                      >
                        {!done && todo.priority && <><PriorityMark priority={todo.priority} />{" "}</>}
                        {renderMarkdown(todo.text)}
                      </span>
                      {!done && (
                        <button
                          type="button"
                          data-action="move"
                          onClick={() => moveOne(todo)}
                          aria-label="Move to today"
                          aria-describedby={textId}
                          title="Move to today"
                          className={cn(rowButton, "text-white/60 hover:text-white")}
                        >
                          <ArrowDownToLine className="size-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        {pending.length > 0 && (
          <div className="border-t border-[#1a1a1a] p-2">
            <button
              type="button"
              onClick={moveAll}
              className={cn(
                "flex h-11 w-full items-center justify-center gap-1.5 rounded-md bg-[#9333ea]/15 text-sm text-[#c084fc] transition-colors duration-150 hover:bg-[#9333ea]/25 hover:text-white",
                focusRing
              )}
            >
              <ArrowDownToLine className="size-3.5" />
              Move all to today
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
