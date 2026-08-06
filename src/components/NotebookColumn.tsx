"use client";

import { useState, useRef, useEffect, type ReactNode, type KeyboardEvent } from "react";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { Todo } from "@/lib/types";
import { cn, formatDateKey } from "@/lib/utils";
import { SortableTodoItem } from "@/components/SortableTodoItem";

interface NotebookColumnProps {
  header: ReactNode;
  todos: Todo[];
  containerId: string;
  emptyLines?: number;
  notebookClassName?: string;
  onCreateTodo: (text: string) => void;
  onUpdateTodo: (id: string, updates: { text?: string; completed?: boolean }) => void;
  onDeleteTodo: (id: string) => void;
}

function useMinLines() {
  const [minLines, setMinLines] = useState(20);
  useEffect(() => {
    function update() {
      setMinLines(window.innerWidth >= 768 ? 13 : 20);
    }
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return minLines;
}

export function NotebookColumn({
  header,
  todos,
  containerId,
  emptyLines: emptyLinesProp,
  notebookClassName,
  onCreateTodo,
  onUpdateTodo,
  onDeleteTodo,
}: NotebookColumnProps) {
  const minLines = useMinLines();
  const emptyLines = emptyLinesProp ?? Math.max(minLines - todos.length, 1);
  const [activeLineIndex, setActiveLineIndex] = useState<number | null>(null);
  const [inputText, setInputText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeLineIndex !== null) {
      inputRef.current?.focus();
    }
  }, [activeLineIndex]);

  // "n" shortcut: today's visible column opens its first empty line.
  useEffect(() => {
    function handleNewTodo(e: Event) {
      if (containerId !== `day:${formatDateKey(new Date())}`) return;
      if (!rootRef.current?.offsetParent) return; // hidden layout tree
      (e as CustomEvent).detail.handled = true;
      setActiveLineIndex(todos.length);
      setInputText("");
    }
    window.addEventListener("mk:new-todo-today", handleNewTodo);
    return () => window.removeEventListener("mk:new-todo-today", handleNewTodo);
  }, [containerId, todos.length]);

  // Drop target for todos dragged in from other days / lists — covers the
  // whole notebook area so empty columns can receive drops too.
  const { setNodeRef, isOver } = useDroppable({
    id: containerId,
    data: { source: containerId },
  });

  function handleLineClick(lineIndex: number) {
    setActiveLineIndex(lineIndex);
    setInputText("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && inputText.trim()) {
      onCreateTodo(inputText.trim());
      setInputText("");
      setActiveLineIndex((prev) => (prev !== null ? prev + 1 : null));
    } else if (e.key === "Enter" && !inputText.trim()) {
      setActiveLineIndex(null);
    } else if (e.key === "Escape") {
      setActiveLineIndex(null);
      setInputText("");
    }
  }

  function handleBlur() {
    if (inputText.trim()) {
      onCreateTodo(inputText.trim());
    }
    setActiveLineIndex(null);
    setInputText("");
  }

  const todoIds = todos.map((t) => t.id);

  return (
    <div ref={rootRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {header}

      <div
        ref={setNodeRef}
        data-container-id={containerId}
        className={cn(
          "notebook-lines transition-colors duration-200",
          isOver && "bg-white/[0.03]",
          notebookClassName,
        )}
      >
        <SortableContext items={todoIds} strategy={verticalListSortingStrategy}>
          {todos.map((todo) => (
            <SortableTodoItem
              key={todo.id}
              todo={todo}
              source={containerId}
              onUpdate={onUpdateTodo}
              onDelete={onDeleteTodo}
            />
          ))}
        </SortableContext>

        {Array.from({ length: emptyLines }).map((_, i) => {
          const lineIndex = todos.length + i;
          const isActive = activeLineIndex === lineIndex;

          return (
            <div
              key={`empty-${i}`}
              className={cn(
                "h-8 px-1 transition-colors duration-150",
                isActive ? "border-l-2 border-[#9333ea] bg-white/[0.02]" : "empty-line"
              )}
              onClick={() => handleLineClick(lineIndex)}
            >
              {isActive ? (
                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onBlur={handleBlur}
                  className="h-full w-full bg-transparent px-1 text-[15px] text-white/90 outline-none"
                  autoFocus
                />
              ) : (
                <div className="h-full w-full cursor-text" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
