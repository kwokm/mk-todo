"use client";

import { useState, useEffect, useId, useRef, type KeyboardEvent } from "react";
import { listsQuery } from "@/hooks/useTabs";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import {
  CalendarCheck,
  NotebookPen,
  Check,
  CornerDownLeft,
  List,
  Plus,
  Rows3,
  type LucideIcon,
} from "lucide-react";
import { PriorityMark } from "./TaskOptions";
import { loadNotes } from "@/hooks/notebook";
import { matches, type Passage } from "@/lib/notes";
import { searchDate } from "@/lib/search-date";
import { cn, formatDateKey } from "@/lib/utils";
import type { Tab, Todo } from "@/lib/types";
import { flashTodo } from "@/lib/flash";
import { newTodoToday } from "@/lib/new-todo";

type SearchResult = Todo & { source: string; location: string };

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tabs: Tab[];
  onToday: () => void;
  onNavigateDay: (date: Date) => void;
  onNotes?: (request: {date:string;passage?:Passage}) => void;
  /** Bring a tab's lists into view (switching tab, opening the mobile sheet). */
  onShowTab: (tabId: string, listId?: string) => void;
}

interface Command {
  id: string;
  label: string;
  meta: string;
  icon: LucideIcon;
  /** Extra words the query may match besides the label. */
  keywords: string;
  /** Meta is a keyboard shortcut — meaningless on touch layouts. */
  metaIsKey?: boolean;
  /** The command puts focus somewhere itself; don't restore it on close. */
  takesFocus?: boolean;
  run: () => void;
}

type Item =
  | { kind: "command"; key: string; command: Command }
  | { kind: "todo"; key: string; result: SearchResult };

const MIN_QUERY = 2;

const shortDate = (date: Date) =>
  date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

function parseDaySource(source: string): Date {
  const [y, m, d] = source.slice(4).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function CommandPalette({ open, onClose, ...rest }: CommandPaletteProps) {
  // Opened from a button or ⌘K rather than a Dialog.Trigger, so Radix has
  // nowhere to send focus on close. Remember where it was and put it back.
  const returnFocus = useRef<HTMLElement | null>(null);

  function close({ restoreFocus = true } = {}) {
    if (!restoreFocus) returnFocus.current = null;
    onClose();
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            returnFocus.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            // Don't scroll back to the opener: a picked result may have
            // just scrolled into view.
            returnFocus.current?.focus({ preventScroll: true });
          }}
          className="fixed inset-x-3 top-3 z-50 mx-auto max-w-lg overflow-hidden rounded-md bg-[#0a0a0a] shadow-2xl shadow-black/60 ring-1 ring-white/10 data-[state=open]:animate-in data-[state=open]:fade-in-0 md:top-[18vh]"
        >
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          {/* Content unmounts on close, so query state starts fresh each time. */}
          <PaletteBody close={close} {...rest} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PaletteBody({
  close,
  tabs,
  onToday,
  onNavigateDay,
  onNotes,
  onShowTab,
}: Omit<CommandPaletteProps, "open" | "onClose"> & {
  close: (opts?: { restoreFocus?: boolean }) => void;
}) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listboxId = useId();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  const term = debounced.trim();
  // The live input decides whether a search is wanted, so the palette reacts
  // the moment it changes; the debounced term decides when one is sent.
  const wantsSearch = query.trim().length >= MIN_QUERY;
  const searching = wantsSearch && term.length >= MIN_QUERY;
  const typing = query.trim() !== term;
  const { data, isPending, isPlaceholderData, isError } = useQuery<{
    results: SearchResult[];
  }>({
    queryKey: ["search", term],
    queryFn: async () => {
      const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`);
      if (!res.ok) throw new Error("Search failed");
      return res.json();
    },
    enabled: searching,
    staleTime: 10_000,
    // While refining a search, keep its last results on screen as the next
    // query loads. An unrelated search starts empty instead.
    placeholderData: (prev, prevQuery) => {
      const prevTerm = String(prevQuery?.queryKey[1] ?? "").toLowerCase();
      const next = term.toLowerCase();
      const refining =
        prevTerm.length >= MIN_QUERY &&
        (next.startsWith(prevTerm) || prevTerm.startsWith(next));
      return refining ? prev : undefined;
    },
  });

  const notebook = useQuery({
    queryKey: ["daily-notes"],
    queryFn: ({signal}) => loadNotes(signal),
    enabled: !!onNotes && searching,
    staleTime: 0,
  });
  const commands: Command[] = [
    {
      id: "today",
      label: "Today",
      meta: shortDate(new Date()),
      icon: CalendarCheck,
      keywords: "",
      run: onToday,
    },
    {
      id: "new-todo",
      label: "New todo",
      meta: "N",
      metaIsKey: true,
      icon: Plus,
      keywords: "add create",
      takesFocus: true,
      run: () => newTodoToday(onToday),
    },
    ...tabs.map((tab) => ({
      id: `tab-${tab.id}`,
      label: tab.name,
      meta: "Tab",
      icon: Rows3,
      keywords: "tab",
      run: () => onShowTab(tab.id),
    })),
  ];

  if (onNotes) commands.push({
    id: "notes", label: "Notes", meta: "Notebook", icon: NotebookPen, keywords: "daily notes",
    takesFocus: true, run: () => onNotes({date: formatDateKey(new Date())}),
  });
  const needle = query.trim().toLowerCase();
  const matchedCommands = needle
    ? commands.filter((c) =>
        `${c.label} ${c.keywords}`.toLowerCase().includes(needle)
      )
    : commands;
  // Reuse the bottom panel's cache. A list can exist without any todo keys.
  const lists = useQueries({ queries: tabs.map((tab) => listsQuery(tab.id)) });
  if (needle) {
    tabs.forEach((tab, index) => {
      for (const list of lists[index].data ?? []) {
        if (!list.name.toLowerCase().includes(needle)) continue;
        matchedCommands.push({
          id: `list-${tab.id}:${list.id}`,
          label: list.name,
          meta: tab.name,
          icon: List,
          keywords: "",
          run: () => onShowTab(tab.id, list.id),
        });
      }
    });
    // An exact title beats a partial match in another tab.
    matchedCommands.sort((a, b) =>
      Number(b.label.toLowerCase() === needle) - Number(a.label.toLowerCase() === needle)
    );
  }
  const day = needle && needle !== "today" ? searchDate(needle) : null;
  if (day) {
    matchedCommands.unshift({
      id: "jump-day",
      label: day.toLocaleDateString("en-US", {
        weekday: "short", month: "short", day: "numeric", year: "numeric",
      }),
      meta: "Day",
      icon: CalendarCheck,
      keywords: "",
      run: () => onNavigateDay(day),
    });
  }
  // During debounce or a refetch, Enter must never open a stale match.
  const results = searching
    ? (data?.results ?? []).filter((result) => result.text.toLowerCase().includes(needle))
    : [];

  if (onNotes && searching && !typing) {
    for (const hit of matches(notebook.data ?? [], term, 8)) {
      matchedCommands.push({
        id: "note-" + hit.date + "-" + hit.from,
        label: hit.excerpt, meta: "Notes · " + shortDate(parseDaySource("day:" + hit.date)),
        icon: NotebookPen, keywords: "", takesFocus: true,
        run: () => onNotes({date: hit.date, passage: hit}),
      });
    }
  }
  const items: Item[] = [
    ...matchedCommands.map((command) => ({
      kind: "command" as const,
      key: command.id,
      command,
    })),
    ...results.map((result) => ({
      kind: "todo" as const,
      key: `${result.source}-${result.id}`,
      result,
    })),
  ];
  const clampedIndex = Math.max(0, Math.min(activeIndex, items.length - 1));
  const optionId = (i: number) => `${listboxId}-${i}`;

  useEffect(() => {
    document
      .getElementById(`${listboxId}-${clampedIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [clampedIndex, listboxId]);

  function select(item: Item) {
    if (item.kind === "command") {
      close({ restoreFocus: !item.command.takesFocus });
      item.command.run();
      return;
    }
    const { result } = item;
    if (result.source.startsWith("day:")) {
      onNavigateDay(parseDaySource(result.source));
    } else {
      onShowTab(result.source.split(":")[1]);
    }
    close();
    flashTodo(result.id);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!items.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex(Math.min(clampedIndex + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(Math.max(clampedIndex - 1, 0));
    } else if (e.key === "Enter" && items[clampedIndex]) {
      e.preventDefault();
      select(items[clampedIndex]);
    }
  }

  let status: string | null = null;
  if (wantsSearch && !results.length) {
    // Placeholder data is the previous query's answer, not this one's.
    if (typing || isPending || isPlaceholderData) status = "Searching…";
    else if (isError) status = "Search failed";
    else if (lists.some((list) => list.isPending)) status = "Searching…";
    else if (lists.some((list) => list.isError)) status = "Couldn’t load all lists";
    else if (onNotes && notebook.isPending) status = "Searching…";
    else if (onNotes && notebook.isError) status = "Couldn’t load notes";
    else if (!matchedCommands.length) status = "No matches";
  }

  function renderOption(item: Item, i: number) {
    const active = i === clampedIndex;
    const Icon = item.kind === "command" ? item.command.icon : Check;
    const done = item.kind === "todo" && item.result.completed;
    return (
      <div
        key={item.key}
        id={optionId(i)}
        role="option"
        aria-selected={active}
        onClick={() => select(item)}
        onMouseMove={() => setActiveIndex(i)}
        className={cn(
          "flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-3",
          active && "bg-white/10 ring-1 ring-inset ring-white/30"
        )}
      >
        <Icon
          aria-hidden
          className={cn(
            "size-3 shrink-0",
            item.kind === "command"
              ? "text-white/60"
              : done
                ? "text-[#9333ea]"
                : "text-white/15"
          )}
        />
        {item.kind === "todo" && !done && <PriorityMark priority={item.result.priority} />}
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-sm text-white/90",
            item.kind === "todo" && item.result.focused && "font-bold text-purple-300",
            item.kind === "todo" && item.result.next && "font-medium text-[#ff8788]",
            done && "text-muted-foreground line-through"
          )}
        >
          {item.kind === "command" ? item.command.label : item.result.text}
        </span>
        <span
          className={cn(
            "max-w-[45%] shrink-0 truncate text-[11px] text-white/60",
            item.kind === "command" && item.command.metaIsKey && "max-md:hidden"
          )}
        >
          {item.kind === "command"
            ? item.command.meta
            : item.result.source.startsWith("day:")
              ? shortDate(parseDaySource(item.result.source))
              : item.result.location}
        </span>
        <CornerDownLeft
          aria-hidden
          className={cn("size-3 shrink-0 text-white/60", !active && "invisible")}
        />
      </div>
    );
  }

  return (
    <>
      {/* No autoFocus: Radix focuses the first field itself, after noting
          what had focus before. */}
      <input
        type="text"
        role="combobox"
        aria-label="Search"
        aria-expanded={items.length > 0}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={items.length ? optionId(clampedIndex) : undefined}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Search or jump to…"
        className="w-full border-b border-white/10 bg-transparent px-4 py-3 text-base text-white/90 outline-none placeholder:text-white/60 md:text-[15px]"
      />

      <div
        id={listboxId}
        role="listbox"
        aria-label="Results"
        className={cn("max-h-[50dvh] overflow-y-auto p-1", !items.length && "hidden")}
      >
        {matchedCommands.length > 0 && (
          <div role="group" aria-label="Commands">
            {matchedCommands.map((_, i) => renderOption(items[i], i))}
          </div>
        )}
        {results.length > 0 && (
          <div
            role="group"
            aria-label="Todos"
            className={cn(
              matchedCommands.length > 0 && "mt-1 border-t border-white/10 pt-1"
            )}
          >
            {results.map((_, j) => {
              const i = matchedCommands.length + j;
              return renderOption(items[i], i);
            })}
          </div>
        )}
      </div>

      <p
        role="status"
        className={cn(
          "px-4 py-2.5 text-sm",
          status === "Search failed" ? "text-red-400" : "text-white/60",
          !status && "sr-only"
        )}
      >
        {status ??
          (results.length
            ? `${results.length} ${results.length === 1 ? "result" : "results"}`
            : "")}
      </p>
    </>
  );
}
