"use client";

import { useEffect, useRef, useState } from "react";
import type { Viewport } from "./useViewport";

export type CalendarViewSize = 3 | 5;
export type VisibleDays = 1 | 2 | CalendarViewSize;

const storageKey = "mk-todo:calendar-days";

function savedView(): CalendarViewSize {
  if (typeof window === "undefined") return 3;
  try {
    return window.localStorage.getItem(storageKey) === "5" ? 5 : 3;
  } catch {
    return 3;
  }
}

export function useCalendarView(viewport: Viewport | null) {
  const workspace = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(savedView);
  const [capacity, setCapacity] = useState<VisibleDays>();

  // The notes panel can narrow the calendar independently of the viewport.
  // Fall back temporarily without changing the user's preferred grid.
  useEffect(() => {
    if (!workspace.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.target.clientWidth;
      setCapacity(width >= 1024 ? 5 : width >= 768 ? 3 : width >= 500 ? 2 : 1);
    });
    observer.observe(workspace.current);
    return () => observer.disconnect();
  }, []);

  function changeView(days: CalendarViewSize) {
    setView(days);
    try {
      window.localStorage.setItem(storageKey, String(days));
    } catch {
      // The switch still works for this session when storage is blocked.
    }
  }

  const available = !viewport || viewport === "mobile"
    ? 1
    : capacity ?? (viewport === "tablet" ? 3 : 5);
  return {
    workspace,
    visibleDays: available === 5 ? view : available,
    changeView: available === 5 ? changeView : undefined,
  };
}
