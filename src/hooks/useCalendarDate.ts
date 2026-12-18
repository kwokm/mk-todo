"use client";

import { isEditingTask } from "@/lib/task-draft";

import { useCallback, useEffect, useState } from "react";
import { addDays, formatDateKey } from "@/lib/utils";

export function useCalendarDate() {
  const [today, setToday] = useState(() => new Date());
  const [pinned, setPinned] = useState<Date | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function sync() {
      clearTimeout(timer);
      // Switching a one-day mobile page would unmount a draft mid-keystroke.
      const editing = isEditingTask();
      const now = new Date();
      if (!editing) setToday(previous => formatDateKey(now) === formatDateKey(previous) ? previous : now);
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(sync, editing ? 2000 : midnight.getTime() - now.getTime());
    }
    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const navigate = useCallback((days: number) => {
    setPinned(date => {
      const next = addDays(date ?? today, days);
      return formatDateKey(next) === formatDateKey(today) ? null : next;
    });
  }, [today]);
  return {
    selectedDate: pinned ?? today,
    selectDate: (date: Date) => setPinned(formatDateKey(date) === formatDateKey(today) ? null : date),
    goToday: () => setPinned(null),
    navigate,
  };
}
