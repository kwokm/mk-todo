"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { addDays, formatDateKey } from "@/lib/utils";
import { useMoveTodo } from "@/hooks/useTodos";

interface GlobalShortcutsProps {
  onOpenPalette: () => void;
  onToday: () => void;
}

function isEditingText(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.isContentEditable
  );
}

/**
 * App-wide keyboard bindings:
 *   n        — new todo on today's column
 *   ⌘K       — open the search palette
 *   ⌘← / ⌘→  — punt the hovered day todo to the previous / next day
 */
export function GlobalShortcuts({ onOpenPalette, onToday }: GlobalShortcutsProps) {
  const moveTodo = useMoveTodo();

  useEffect(() => {
    function handleKeyDown(e: globalThis.KeyboardEvent) {
      const meta = e.metaKey || e.ctrlKey;

      if (meta && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenPalette();
        return;
      }

      if (isEditingText(e.target)) return;

      if (!meta && !e.altKey && e.key === "n") {
        e.preventDefault();
        const detail = { handled: false };
        window.dispatchEvent(new CustomEvent("mk:new-todo-today", { detail }));
        if (!detail.handled) {
          // Today isn't in view — navigate there, then retry after the slide.
          onToday();
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent("mk:new-todo-today", { detail: { handled: false } })
            );
          }, 300);
        }
        return;
      }

      if (meta && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        const row = document.querySelector<HTMLElement>(
          "[data-todo-source]:hover"
        );
        const todoId = row?.dataset.todoId;
        const fromSource = row?.dataset.todoSource;
        if (!row || !todoId || !fromSource) return;
        if (!fromSource.startsWith("day:") || todoId.startsWith("temp-")) return;

        e.preventDefault();
        const [y, m, d] = fromSource.slice(4).split("-").map(Number);
        const target = addDays(
          new Date(y, m - 1, d),
          e.key === "ArrowRight" ? 1 : -1
        );
        moveTodo.mutate(
          { todoId, fromSource, toSource: `day:${formatDateKey(target)}` },
          {
            onSuccess: () =>
              toast.success(
                `Moved to ${target.toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}`
              ),
          }
        );
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onOpenPalette, onToday, moveTodo]);

  return null;
}
