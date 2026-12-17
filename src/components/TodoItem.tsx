"use client";

import { useState, useRef, useEffect, useLayoutEffect, type MouseEvent, type KeyboardEvent } from "react";
import { caretAtPoint } from "@/lib/caret";
import { TaskInput, TaskOptions } from "./TaskOptions";
import { editTitle, titleChanges } from "@/lib/task-state";
import { cn } from "@/lib/utils";
import { renderMarkdown } from "@/lib/markdown";
import type { TaskChanges, Todo } from "@/lib/types";
import { Check, X, Undo2 } from "lucide-react";
import { MoveToMenu } from "@/components/MoveToMenu";
import { FLASH_TODO_EVENT, type FlashTodoDetail } from "@/lib/flash";

interface TodoItemProps {
  todo: Todo;
  source?: string;
  onUpdate: (id: string, updates: TaskChanges) => void;
  onDelete: (id: string) => void;
}

export function TodoItem({ todo, source, onUpdate, onDelete }: TodoItemProps) {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(todo.text);
  const [justCompleted, setJustCompleted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const caret = useRef(0);
  useLayoutEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret.current, caret.current);
    }
  }, [editing]);

  // Auto-dismiss delete confirmation
  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = setTimeout(() => setConfirmingDelete(false), 2500);
    return () => clearTimeout(timer);
  }, [confirmingDelete]);

  // Search palette lands here: scroll into view and flash. A row inside the
  // collapsed mobile sheet has no layout yet, so leave it for flashTodo's retry.
  useEffect(() => {
    function handleFlash(e: Event) {
      const detail = (e as CustomEvent<FlashTodoDetail>).detail;
      const el = wrapperRef.current;
      if (detail?.id !== todo.id || detail.handled || !el) return;
      if (el.getClientRects().length === 0) return;
      detail.handled = true;
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "nearest",
        inline: "nearest",
      });
      setFlashing(true);
    }
    window.addEventListener(FLASH_TODO_EVENT, handleFlash);
    return () => window.removeEventListener(FLASH_TODO_EVENT, handleFlash);
  }, [todo.id]);

  useEffect(() => {
    if (!flashing) return;
    const timer = setTimeout(() => setFlashing(false), 1600);
    return () => clearTimeout(timer);
  }, [flashing]);

  function startEdit(e: MouseEvent<HTMLSpanElement>) {
    const value = editTitle(todo);
    const offset = e.detail ? caretAtPoint(e.currentTarget, displayText, e.clientX, e.clientY) : displayText.length;
    caret.current = value.length - displayText.length + offset;
    setEditText(value);
    setEditing(true);
  }

  function saveEdit() {
    const changes = titleChanges(todo, editText);
    if (Object.keys(changes).length) onUpdate(todo.id, changes);
    setEditing(false);
  }

  function cancelEdit() {
    setEditText(editTitle(todo));
    setEditing(false);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Stop propagation so dnd-kit's keyboard listener on the parent
    // sortable wrapper doesn't hijack Space / arrow keys while editing.
    e.stopPropagation();

    if (e.key === "Enter") {
      saveEdit();
    }
    if (e.key === "Escape") {
      cancelEdit();
    }
  }

  const isHeader = todo.text.startsWith("# ");
  const displayText = isHeader ? todo.text.slice(2) : todo.text;

  const actions = (
    <>
      {!editing && !isHeader && (
        <TaskOptions todo={todo} change={changes => onUpdate(todo.id, changes)} />
      )}
      {source && <MoveToMenu todoId={todo.id} source={source} />}
      {confirmingDelete ? (
        <div className="flex shrink-0 items-center overflow-hidden rounded-md ring-1 ring-white/10">
          <button
            type="button"
            onClick={() => setConfirmingDelete(false)}
            className="flex size-5 items-center justify-center bg-white/5 text-white/50 transition-colors duration-150 hover:bg-white/10 hover:text-white"
            aria-label="Cancel delete"
          >
            <Undo2 className="size-2.5" />
          </button>
          <div className="h-3 w-px bg-white/10" />
          <button
            type="button"
            onClick={() => onDelete(todo.id)}
            className="flex size-5 items-center justify-center bg-red-500/15 text-red-400 transition-colors duration-150 hover:bg-red-500/30 hover:text-red-300"
            aria-label="Confirm delete"
          >
            <Check className="size-2.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmingDelete(true)}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm text-white/40 transition-colors duration-150 hover:text-red-400 md:text-transparent md:group-hover:text-white/30"
          aria-label="Delete todo"
          tabIndex={-1}
        >
          <X className="size-3" />
        </button>
      )}
    </>
  );

  return (
    <div
      ref={wrapperRef}
      data-todo-id={todo.id}
      data-todo-source={source}
      data-focused={todo.focused || undefined}
      data-priority={todo.priority ?? undefined}
      className={cn("group min-w-0", flashing && "animate-flash")}
    >
      {/* One line is 32px (4px + 24px leading + 4px). Long text wraps and the
          row grows with it; controls stay centred on the first line. */}
      <div className={cn(
        "flex min-h-8 items-start gap-1 overflow-hidden px-1 transition-colors duration-150 pointer-coarse:py-1.5",
        todo.focused ? "bg-purple-500/15 shadow-[inset_3px_0_0_#c084fc]" : "hover:bg-[#111]"
      )}>
        <button
          type="button"
          onClick={() => {
            if (!todo.completed) {
              setJustCompleted(true);
              setTimeout(() => setJustCompleted(false), 300);
            }
            onUpdate(todo.id, { completed: !todo.completed });
          }}
          className={cn(
            "mt-1.5 flex size-5 shrink-0 items-center justify-center rounded-sm transition-colors duration-150",
            todo.completed
              ? "text-[#9333ea]"
              : "text-white/40 hover:text-white/50 md:text-transparent md:group-hover:text-white/20"
          )}
          aria-label={todo.completed ? "Mark incomplete" : "Mark complete"}
        >
          <Check className={cn("size-3", justCompleted && "animate-pop")} />
        </button>

        {editing ? (
          <TaskInput
            aria-label="Edit task"
            completed={todo.completed}
            ref={inputRef}
            type="text"
            value={editText}
            onValueChange={setEditText}
            onKeyDown={handleKeyDown}
            onBlur={saveEdit}
            className="min-w-0 flex-1 bg-transparent px-1 py-1 text-[15px] leading-6 text-white/90 outline-none focus-visible:ring-1 focus-visible:ring-purple-400"
          />
        ) : isHeader ? (
          <span
            onClick={startEdit}
            className="mt-1 flex min-w-0 flex-1 cursor-text items-center rounded bg-[#2a2a2a] px-2.5 text-xs font-bold uppercase leading-6 tracking-wider text-white"
          >
            {displayText}
          </span>
        ) : (
          <span
            onClick={startEdit}
            className={cn(
              "min-w-0 flex-1 cursor-text break-words px-1 py-1 text-[15px] leading-6 text-white/90",
              todo.focused && "font-bold text-white",
              todo.completed && "text-muted-foreground line-through opacity-50"
            )}
          >
            {renderMarkdown(todo.text)}
          </span>
        )}

        <div className="flex h-8 shrink-0 items-center gap-1">{actions}</div>
      </div>
    </div>
  );
}
