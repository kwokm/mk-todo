"use client";

import { useState, useRef, useEffect, useLayoutEffect, useCallback, useId, useContext, type MouseEvent, type KeyboardEvent } from "react";
import { caretAtPoint } from "@/lib/caret";
import { OutlineContext, type Destination } from "@/hooks/useOutline";
import { DetailsGlyph, DetailsIndicator, DetailsPanel } from "./TodoDetails";
import { hasDetails } from "@/lib/details";
import { contain } from "./MenuScrim";
import { priorityColors, TaskInput, TaskOptions, type TaskField } from "./TaskOptions";
import { applyOptions, titleChanges } from "@/lib/task-state";
import { cn } from "@/lib/utils";
import { renderMarkdown } from "@/lib/markdown";
import type { TaskChanges, Todo } from "@/lib/types";
import { Check, X, Undo2, StickyNote } from "lucide-react";
import { ListTargets, OpenDailyNote } from "./TaskDestinations";
import { ScheduleIndicator } from "./ScheduleIndicator";
import { NotebookPen } from "lucide-react";
import { MobileNotebook, MobileTaskToolbar, movingToToolbar } from "./MobileTaskToolbar";
import { RowActions } from "./RowActions";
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
  const mobile = useContext(MobileNotebook);
  const inputRef = useRef<TaskField>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const deleteRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Only keyboard activation should move focus to the confirmation.
  const refocus = useRef(false);
  const keepTodo = useCallback((byKeyboard: boolean) => {
    refocus.current =
      byKeyboard && !!confirmRef.current?.parentElement?.contains(document.activeElement);
    setConfirmingDelete(false);
  }, []);

  const outline = useContext(OutlineContext);
  const lists = useContext(ListTargets);
  const openDailyNote = useContext(OpenDailyNote);
  const [panel, setPanel] = useState<Destination | null>(null);
  const selected = !!panel && panel.kind !== "expanded";
  const detailsOpen = selected || (panel?.kind === "expanded" && !!todo.checklist?.length);
  const detailsId = useId();
  const detailsToggle = useRef<HTMLButtonElement>(null);
  const noteToggle = useRef<HTMLButtonElement>(null);
  const restoreToggle = useRef(false);
  const canExpand = !!source && !todo.id.startsWith("temp-");
  const filled = hasDetails(todo);
  const caret = useRef(0);

  function toggleDetails() {
    if (editing) saveEdit();
    setPanel(detailsOpen ? null : { kind: "selected" });
  }

  function openNotes() {
    if (editing) saveEdit();
    setPanel({ kind: "note" });
  }

  function returnToTitle() {
    const value = todo.text;
    caret.current = value.length;
    setConfirmingDelete(false);
    setEditText(value);
    setEditing(true);
  }

  function dismissDetails() {
    restoreToggle.current = true;
    setPanel(null);
  }

  useLayoutEffect(() => {
    if (!detailsOpen && restoreToggle.current) {
      restoreToggle.current = false;
      (detailsToggle.current ?? noteToggle.current)?.focus();
    }
  }, [detailsOpen]);

  const register = outline?.register;
  useLayoutEffect(() => register?.(todo.id, setPanel), [register, todo.id]);

  useEffect(() => {
    if (!selected) return;
    // Wait for the click, so hiding the editors can't move the next row
    // between pointer down and up. Keyboard focus can leave immediately.
    let pressing = false;
    function pointerDown() { pressing = true; }
    function endPress() { pressing = false; }
    function leave(event: Event) {
      const row = wrapperRef.current;
      if (event.type === "click") pressing = false;
      if (pressing || !row || row.contains(event.target as Node)) return;
      if (row.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setPanel({ kind: "expanded" });
    }
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("keydown", endPress, true);
    document.addEventListener("pointercancel", endPress, true);
    document.addEventListener("click", leave, true);
    document.addEventListener("focusin", leave, true);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("keydown", endPress, true);
      document.removeEventListener("pointercancel", endPress, true);
      document.removeEventListener("click", leave, true);
      document.removeEventListener("focusin", leave, true);
    };
  }, [selected]);

  useLayoutEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret.current, caret.current);
    }
  }, [editing]);

  // A delete pressed from the keyboard hands focus to Confirm, which sits in
  // its place, and gets it back if the todo is kept.
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (confirmingDelete ? confirmRef : deleteRef).current?.focus();
  }, [confirmingDelete]);

  // Auto-dismiss delete confirmation
  useEffect(() => {
    if (!confirmingDelete) return;
    // Lapsing, focus goes back only if the keyboard put it there.
    const timer = setTimeout(
      () => keepTodo(!!document.activeElement?.matches(":focus-visible")),
      2500
    );
    return () => clearTimeout(timer);
  }, [confirmingDelete, keepTodo]);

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
    const value = todo.text;
    const offset = e.detail ? caretAtPoint(e.currentTarget, displayText, e.clientX, e.clientY) : displayText.length;
    caret.current = value.length - displayText.length + offset;
    setConfirmingDelete(false);
    setEditText(value);
    setEditing(true);
  }

  function saveEdit(extra?: TaskChanges) {
    const changes = applyOptions(titleChanges(todo, editText, lists), extra);
    if (Object.keys(changes).length) onUpdate(todo.id, changes);
    setEditing(false);
  }

  function cancelEdit() {
    setEditText(todo.text);
    setEditing(false);
  }

  function handleKeyDown(e: KeyboardEvent<TaskField>) {
    // Stop propagation so dnd-kit's keyboard listener on the parent
    // sortable wrapper doesn't hijack Space / arrow keys while editing.
    e.stopPropagation();

    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && canExpand && !isHeader && !editText.trim().startsWith("# ")) {
      e.preventDefault();
      openNotes();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      saveEdit();
      if (e.shiftKey && canExpand && !isHeader) setPanel({kind:"note"});
    }
    if (e.key === "Escape") {
      cancelEdit();
      if (detailsOpen) dismissDetails();
    }
  }

  const isHeader = todo.text.startsWith("# ");
  const displayText = isHeader ? todo.text.slice(2) : todo.text;

  const titleProps = {
    onClick: startEdit,
    tabIndex: mobile ? 0 : undefined,
    onKeyDown(e: KeyboardEvent<HTMLSpanElement>) {
      if (mobile && e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        returnToTitle();
      }
    },
  };

  const noteButton = canExpand && !isHeader && (
    <button
      ref={noteToggle}
      type="button"
      aria-label={todo.notes ? "Open notes" : "Add note"}
      title={todo.notes ? "Open notes" : "Add note"}
      aria-controls={detailsOpen ? detailsId : undefined}
      onClick={openNotes}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-sm hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400",
        todo.notes
          ? "rule-control text-[#bbb]"
          : "size-11 mouse:size-5 text-white/60"
      )}
    >
      <StickyNote className={todo.notes ? "size-[13px]" : "size-3.5"} />
    </button>
  );
  const showOptions = !editing && !isHeader;
  const priorityInRule = showOptions && !!todo.priority && !todo.completed;
  const scheduled = !todo.completed && !!todo.time;
  const addActions = (
    <>
      {!filled && canExpand && (!isHeader || detailsOpen) && (
        <button
          ref={detailsToggle}
          type="button"
          aria-label="Add details"
          title="Notes and subtasks"
          aria-controls={detailsOpen ? detailsId : undefined}
          aria-expanded={detailsOpen}
          onClick={toggleDetails}
          className="flex size-11 mouse:size-5 shrink-0 items-center justify-center rounded-sm text-white/60 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400"
        >
          <DetailsGlyph className={cn("size-3.5", detailsOpen && "rotate-90")} />
        </button>
      )}
      {!todo.notes && noteButton}
    </>
  );
  const actions = (
    <>
      {/* Keep the popover trigger mounted as it moves between toolbar and
          rule so keyboard focus returns to it after choosing a level. */}
      <div className={priorityInRule ? "task-indicators" : "contents"}>
        {(filled || scheduled || todo.noteDate) && (
          <div className={priorityInRule ? "contents" : "task-indicators"}>
            {filled && (!mobile || !!todo.checklist?.length || isHeader) && <DetailsIndicator
              ref={detailsToggle}
              todo={todo}
              expanded={detailsOpen}
              controls={detailsId}
              onToggle={canExpand ? toggleDetails : undefined}
            />}
            {todo.notes && noteButton}
            {todo.noteDate && openDailyNote && (
              <button type="button" className="rule-control flex items-center justify-center rounded-sm text-purple-300 hover:text-white focus-visible:outline-2 focus-visible:outline-purple-400"
                aria-label={`Open daily note for ${todo.noteDate}`} title={`Daily note · ${todo.noteDate}`}
                onClick={() => openDailyNote(todo.noteDate!)}>
                <NotebookPen className="size-3" />
              </button>
            )}
            {scheduled && <ScheduleIndicator todo={todo} change={patch => onUpdate(todo.id, patch)} />}
          </div>
        )}
        {!mobile && !priorityInRule && addActions}
        {showOptions && (!mobile || priorityInRule) && <TaskOptions todo={todo} change={changes => onUpdate(todo.id, changes)} />}
      </div>
      {!mobile && priorityInRule && addActions}
      {!mobile && source && <MoveToMenu todoId={todo.id} source={source} />}
      {!mobile && (confirmingDelete ? (
        <div className="relative flex shrink-0 items-center overflow-hidden rounded-md ring-1 ring-white/10">
          <button
            type="button"
            onClick={(e) => keepTodo(e.detail === 0)}
            className="flex size-11 mouse:size-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400 items-center justify-center bg-white/5 text-white/50 transition-colors duration-150 hover:bg-white/10 hover:text-white"
            aria-label="Cancel delete"
          >
            <Undo2 className="size-2.5" />
          </button>
          <div className="h-3 w-px bg-white/10" />
          <button
            type="button"
            ref={confirmRef}
            onClick={() => onDelete(todo.id)}
            className="flex size-11 mouse:size-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400 items-center justify-center bg-red-500/15 text-red-400 transition-colors duration-150 hover:bg-red-500/30 hover:text-red-300"
            aria-label="Confirm delete"
          >
            <Check className="size-2.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          ref={deleteRef}
          onClick={(e) => {
            refocus.current = e.detail === 0 && document.activeElement === e.currentTarget;
            setConfirmingDelete(true);
          }}
          className="flex size-11 mouse:size-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400 shrink-0 items-center justify-center rounded-sm text-white/60 transition-colors duration-150 hover:text-red-400"
          aria-label="Delete todo"
        >
          <X className="size-3" />
        </button>
      ))}
    </>
  );

  return (
    <div
      ref={wrapperRef}
      data-todo-id={todo.id}
      data-todo-source={source}
      data-focused={todo.focused || undefined}
      data-next={todo.next || undefined}
      data-time={todo.completed ? undefined : todo.time ?? undefined}
      data-priority={todo.completed ? undefined : todo.priority ?? undefined}
      className={cn("@container min-w-0", flashing && "animate-flash")}
    >
      {/* The check stays centred on the first line as the title wraps. */}
      <div
        style={todo.priority ? { "--priority-color": priorityColors[todo.priority] } as React.CSSProperties : undefined}
        className={cn(
          "task-line group relative flex min-h-8 items-start gap-x-1 px-1 transition-colors duration-150",
          !mobile && "@max-[350px]:pointer-coarse:flex-wrap",
          editing ? "bg-white/[0.02]" :
            todo.focused ? "focused-task" : todo.next ? "next-task" : "hover:bg-[#1a1a1a]"
        )}
      >
        <button
          type="button"
          onMouseDown={contain}
          onTouchStart={contain}
          onPointerDown={contain}
          onKeyDown={contain}
          onClick={() => {
            if (!todo.completed) {
              setJustCompleted(true);
              setTimeout(() => setJustCompleted(false), 300);
            }
            onUpdate(todo.id, { completed: !todo.completed });
          }}
          className={cn(
            "mouse:mt-1.5 flex size-11 mouse:size-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400 shrink-0 items-center justify-center rounded-sm transition-colors duration-150",
            todo.completed
              ? "text-[#9333ea]"
              : "text-white/60 hover:text-white mouse:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pending-check"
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
            multiline={mobile}
            value={editText}
            onValueChange={setEditText}
            onKeyDown={handleKeyDown}
            onBlur={e => { if (!mobile || !movingToToolbar(e.relatedTarget)) saveEdit(); }}
            className="min-w-0 flex-1 border-l-2 border-primary bg-transparent pl-0.5 pr-1 py-2.5 mouse:py-1 text-[15px] leading-6 text-white/90 outline-none"
          />
        ) : isHeader ? (
          <span
            {...titleProps}
            className="mt-2.5 mouse:mt-1 flex min-w-0 flex-1 cursor-text items-center rounded bg-[#2a2a2a] px-2.5 text-xs font-bold uppercase leading-6 tracking-wider text-white"
          >
            {displayText}
          </span>
        ) : (
          <span
            {...titleProps}
            className={cn(
              "task-title min-w-0 flex-1 cursor-text break-words px-1 py-2.5 mouse:py-1 text-[15px] leading-6 text-white/90",
              todo.focused && "font-bold text-white",
              todo.next && "font-medium text-[#fafafa]",
              todo.completed && "text-muted-foreground line-through opacity-50"
            )}
          >
            {renderMarkdown(todo.text)}
          </span>
        )}

        {(!mobile || !editing) && <RowActions
          data-confirming={confirmingDelete || undefined}
          className="h-11 items-center @max-[350px]:pointer-coarse:w-full @max-[350px]:pointer-coarse:justify-end"
          onMouseDownCapture={e => {
            // Keep a title blur from shifting the details button under the pointer.
            if (editing && (detailsToggle.current?.contains(e.target as Node) || noteToggle.current?.contains(e.target as Node))) e.preventDefault();
          }}
          onPointerDown={contain}
          onMouseDown={contain}
          onTouchStart={contain}
          onKeyDown={(e) => {
            contain(e);
            if (e.key !== "Escape") return;
            if (confirmingDelete) keepTodo(true);
            else if (detailsOpen) dismissDetails();
          }}
        >
          {actions}
        </RowActions>}
        {mobile && editing && source && canExpand && (
          <MobileTaskToolbar field={inputRef} source={source} todo={applyOptions(todo, titleChanges(todo, editText, lists))}
            onSave={saveEdit}
            onDetails={notes => {
              saveEdit();
              setPanel(notes ? { kind: "note" } : { kind: "add", text: "" });
            }}
            onDelete={() => { cancelEdit(); onDelete(todo.id); }}
          />
        )}
      </div>
      {detailsOpen && panel && source && (
        <DetailsPanel
          id={detailsId}
          todo={todo}
          source={source}
          target={panel}
          onNotes={openNotes}
          onTitle={returnToTitle}
          onSelect={() => setPanel({ kind: "selected" })}
          onClose={dismissDetails}
        />
      )}
    </div>
  );
}
