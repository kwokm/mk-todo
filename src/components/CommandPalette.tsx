"use client";

import { useState, useEffect, useRef, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, CornerDownLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Todo } from "@/lib/types";

type SearchResult = Todo & { source: string; location: string };

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigateDay: (date: Date) => void;
  onNavigateList: (tabId: string) => void;
}

function dayLabel(source: string): string {
  const [y, m, d] = source.slice(4).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function CommandPalette(props: CommandPaletteProps) {
  // Mount fresh while open so query state resets itself on each use.
  if (!props.open) return null;
  return <PaletteDialog {...props} />;
}

function PaletteDialog({
  onClose,
  onNavigateDay,
  onNavigateList,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  const { data } = useQuery<{ results: SearchResult[] }>({
    queryKey: ["search", debounced],
    queryFn: async () => {
      const res = await fetch(`/api/search?q=${encodeURIComponent(debounced)}`);
      if (!res.ok) throw new Error("Search failed");
      return res.json();
    },
    enabled: debounced.trim().length >= 2,
    staleTime: 10_000,
  });

  const results = data?.results ?? [];
  const clampedIndex = Math.min(activeIndex, Math.max(results.length - 1, 0));

  function select(result: SearchResult) {
    if (result.source.startsWith("day:")) {
      const [y, m, d] = result.source.slice(4).split("-").map(Number);
      onNavigateDay(new Date(y, m - 1, d));
    } else {
      onNavigateList(result.source.split(":")[1]);
    }
    // Flash after the view has navigated/re-rendered.
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent("mk:flash-todo", { detail: { id: result.id } })
      );
    }, 450);
    onClose();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && results[clampedIndex]) {
      select(results[clampedIndex]);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Search todos"
    >
      <div
        className="mx-auto mt-[18vh] w-full max-w-lg overflow-hidden rounded-md bg-[#0a0a0a] shadow-2xl shadow-black/60 ring-1 ring-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          autoFocus
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search todos…"
          className="w-full border-b border-white/10 bg-transparent px-4 py-3 text-[15px] text-white/90 outline-none placeholder:text-white/30"
        />

        {debounced.trim().length >= 2 && (
          <div className="max-h-[40vh] overflow-y-auto p-1">
            {results.length === 0 ? (
              <p className="px-3 py-2.5 text-sm text-white/30">No matches</p>
            ) : (
              results.map((result, i) => (
                <button
                  key={`${result.source}-${result.id}`}
                  type="button"
                  onClick={() => select(result)}
                  onMouseEnter={() => setActiveIndex(i)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-sm px-3 py-2 text-left",
                    i === clampedIndex && "bg-white/5"
                  )}
                >
                  <Check
                    className={cn(
                      "size-3 shrink-0",
                      result.completed ? "text-[#9333ea]" : "text-white/15"
                    )}
                  />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-sm text-white/90",
                      result.completed && "text-muted-foreground line-through opacity-60"
                    )}
                  >
                    {result.text}
                  </span>
                  <span className="shrink-0 text-[11px] text-white/30">
                    {result.source.startsWith("day:")
                      ? dayLabel(result.source)
                      : result.location}
                  </span>
                  {i === clampedIndex && (
                    <CornerDownLeft className="size-3 shrink-0 text-white/30" />
                  )}
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
