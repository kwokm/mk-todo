"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { addDays, formatDateKey } from "@/lib/utils";
import { DayColumn } from "@/components/DayColumn";
import { useViewport } from "@/hooks/useViewport";
import {
  useDayTodos,
  useCreateTodo,
  useUpdateTodo,
  useDeleteTodo,
} from "@/hooks/useTodos";

function DayColumnContainer({ date }: { date: Date }) {
  const dateKey = formatDateKey(date);
  const { data, isLoading, isError } = useDayTodos(dateKey);
  const todos = data?.todos ?? [];
  const createTodo = useCreateTodo();
  const updateTodo = useUpdateTodo();
  const deleteTodo = useDeleteTodo();

  if (isLoading) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="shrink-0 px-5 pt-4 pb-3">
          <div className="h-3 w-16 animate-pulse rounded bg-white/5" />
          <div className="mt-1 h-5 w-24 animate-pulse rounded bg-white/10" />
        </div>
        <div className="notebook-lines flex-1 px-2 pt-1">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-8" />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-full items-center justify-center px-3">
          <p className="text-xs text-red-400/70">Failed to load</p>
        </div>
      </div>
    );
  }

  return (
    <DayColumn
      date={date}
      todos={todos}
      containerId={`day:${dateKey}`}
      onCreateTodo={(text, tempId) =>
        createTodo.mutateAsync({ text, tempId, source: { type: "day", date: dateKey } })
      }
      onUpdateTodo={(id, updates) => updateTodo.mutate({ id, source: `day:${dateKey}`, ...updates })}
      onDeleteTodo={(id) => deleteTodo.mutate({ id, source: `day:${dateKey}` })}
    />
  );
}

type SlidePhase = "" | "out-left" | "out-right" | "in-left" | "in-right";

interface CalendarViewProps {
  startDate: Date;
}

export function CalendarView({ startDate }: CalendarViewProps) {
  const viewport = useViewport();
  const calendar = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState<number>();
  useEffect(() => {
    if (!calendar.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.target.clientWidth;
      setColumns(width >= 1024 ? 5 : width >= 768 ? 3 : width >= 500 ? 2 : 1);
    });
    observer.observe(calendar.current);
    return () => observer.disconnect();
  }, []);
  const visibleDays = viewport === "mobile" ? 1 : columns ?? (viewport === "tablet" ? 3 : 5);
  const [renderedDate, setRenderedDate] = useState(startDate);
  const [slidePhase, setSlidePhase] = useState<SlidePhase>("");
  const prevDateRef = useRef(startDate);

  // Where the swipe began; null while no swipe is under way. A row control
  // keeps its touchstart to itself, so its gesture never starts one here.
  const touchStartX = useRef<number | null>(null);
  const touchDelta = useRef(0);
  const [swipeOffset, setSwipeOffset] = useState(0);

  useEffect(() => {
    const prevKey = formatDateKey(prevDateRef.current);
    const newKey = formatDateKey(startDate);
    if (prevKey === newKey) return;

    const goingForward = startDate.getTime() > prevDateRef.current.getTime();
    prevDateRef.current = startDate;

    // All phase transitions run from timers so the effect never sets state
    // synchronously (which would cascade a re-render before paint).
    const t0 = setTimeout(() => {
      setSlidePhase(goingForward ? "out-left" : "out-right");
    }, 0);

    const t1 = setTimeout(() => {
      setRenderedDate(startDate);
      setSlidePhase(goingForward ? "in-right" : "in-left");
    }, 150);

    const t2 = setTimeout(() => {
      setSlidePhase("");
    }, 400);

    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [startDate]);

  const dates = Array.from({ length: visibleDays }, (_, i) =>
    addDays(renderedDate, i)
  );

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchDelta.current = 0;
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const delta = e.touches[0].clientX - touchStartX.current;
    touchDelta.current = delta;
    if (Math.abs(delta) > 10) {
      setSwipeOffset(delta * 0.3);
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    const swiped = touchStartX.current !== null && Math.abs(touchDelta.current) > 60;
    touchStartX.current = null;
    setSwipeOffset(0);
    if (swiped) {
      const days = touchDelta.current > 0 ? -visibleDays : visibleDays;
      window.dispatchEvent(
        new CustomEvent("calendar-swipe", { detail: { days } })
      );
    }
  }, [visibleDays]);

  const handleTouchCancel = useCallback(() => {
    touchStartX.current = null;
    setSwipeOffset(0);
  }, []);

  function getSlideStyle(): React.CSSProperties {
    if (swipeOffset) {
      return { transform: `translateX(${swipeOffset}px)`, transition: "none" };
    }
    switch (slidePhase) {
      case "out-left":
        return {
          transform: "translateX(-30px)",
          opacity: 0,
          transition: "transform 150ms ease-in, opacity 150ms ease-in",
        };
      case "out-right":
        return {
          transform: "translateX(30px)",
          opacity: 0,
          transition: "transform 150ms ease-in, opacity 150ms ease-in",
        };
      case "in-left":
      case "in-right":
        return {
          transform: "translateX(0)",
          opacity: 1,
          transition:
            "transform 250ms cubic-bezier(0.16, 1, 0.3, 1), opacity 250ms cubic-bezier(0.16, 1, 0.3, 1)",
        };
      default:
        return {};
    }
  }

  return (
    <div
      ref={calendar}
      className="h-full overflow-hidden px-2"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <div className="flex h-full gap-4" style={getSlideStyle()}>
        {dates.map((date) => (
          <DayColumnContainer key={formatDateKey(date)} date={date} />
        ))}
      </div>
    </div>
  );
}
