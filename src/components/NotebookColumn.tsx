"use client";

import {
  useContext,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type ReactNode,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { OutlineContext, useOutline } from "@/hooks/useOutline";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { CreateTask, TaskChanges, TaskOptionsPatch, Todo } from "@/lib/types";
import { cn, formatDateKey } from "@/lib/utils";
import { ChevronRight } from "lucide-react";
import { FLASH_TODO_EVENT, type FlashTodoDetail } from "@/lib/flash";
import { notebookRows } from "@/lib/completed";
import { ListTargets } from "./TaskDestinations";
import { MobileNotebook, MobileTaskToolbar, movingToToolbar } from "./MobileTaskToolbar";
import { TaskInput, type TaskField } from "./TaskOptions";
import { displayTodos, parseTitle } from "@/lib/task-state";
import { SortableTodoItem } from "@/components/SortableTodoItem";
import { optimisticTask } from "@/hooks/useTodos";
import { useViewport } from "@/hooks/useViewport";
import { NEW_TODO_TODAY_EVENT } from "@/lib/new-todo";

const LINE_HEIGHT = 32;

interface NotebookColumnProps {
  header: ReactNode;
  todos: Todo[];
  containerId: string;
  emptyLines?: number;
  notebookClassName?: string;
  onCreateTodo: CreateTask;
  onUpdateTodo: (id: string, updates: TaskChanges) => void;
  onDeleteTodo: (id: string) => void;
}

export function NotebookColumn({
  header,
  todos: manualTodos,
  containerId,
  emptyLines: emptyLinesProp,
  notebookClassName,
  onCreateTodo,
  onUpdateTodo,
  onDeleteTodo,
}: NotebookColumnProps) {
  const viewport = useViewport();
  const mobile = viewport === "mobile";
  const lists = useContext(ListTargets);
  // Mount the editor on the very first Tab, before the query cache publishes
  // the optimistic task. A second keystroke can arrive in that interval.
  const [opening, setOpening] = useState<Todo | null>(null);
  const todos = displayTodos(opening && !manualTodos.some(t => t.id === opening.id)
    ? [...manualTodos, opening] : manualTodos);
  const expandedKey = "mk-todo:expanded-completed:" + containerId;
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(expandedKey) ?? "[]"));
    } catch {
      return new Set();
    }
  });
  // Search reveals a result without changing the user's saved preferences.
  const [revealed, setRevealed] = useState<string | null>(null);
  const visibleGroups = revealed === null ? expanded : new Set([...expanded, revealed]);
  const rows = notebookRows(todos, visibleGroups);
  function toggleGroup(section: string) {
    const next = new Set(expanded);
    if (revealed === section) setRevealed(null);
    else if (next.has(section)) next.delete(section);
    else next.add(section);
    setExpanded(next);
    try {
      if (next.size) localStorage.setItem(expandedKey, JSON.stringify([...next]));
      else localStorage.removeItem(expandedKey);
    } catch { /* Folding remains available without storage. */ }
  }
  useEffect(() => {
    if (!rows.some(row => "section" in row && row.hiddenIds.length)) return;
    function expandSearchHit(event: Event) {
      const { id } = (event as CustomEvent<FlashTodoDetail>).detail;
      const group = rows.find(row => "section" in row && row.hiddenIds.includes(id));
      if (group && "section" in group) {
        setRevealed(group.section);
      }
    }
    window.addEventListener(FLASH_TODO_EVENT, expandSearchHit);
    return () => window.removeEventListener(FLASH_TODO_EVENT, expandSearchHit);
  }, [rows]);

  // Persist immediately, but let the checkmark finish before the rows slide.
  const column = useRef<HTMLDivElement>(null);
  const move = useRef<{ positions: Map<HTMLElement, number>; delay: number } | null>(null);
  function updateTask(id: string, changes: TaskChanges) {
    if (changes.completed !== undefined && column.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const positions = new Map<HTMLElement, number>();
      column.current.querySelectorAll<HTMLElement>("[data-todo-id]").forEach(row => {
        positions.set(row, row.getBoundingClientRect().top);
      });
      move.current = { positions, delay: changes.completed ? 300 : 0 };
    }
    onUpdateTodo(id, changes);
  }

  useLayoutEffect(() => {
    if (!move.current) return;
    const { positions, delay } = move.current;
    move.current = null;
    for (const [row, top] of positions) {
      const offset = top - row.getBoundingClientRect().top;
      if (!offset || !row.isConnected) continue;
      row.animate([{ translate: `0 ${offset}px` }, { translate: "0 0" }], {
        delay, duration: 200, easing: "ease-out", fill: "backwards",
      });
    }
  }, [manualTodos]);

  const minLines = viewport === "mobile" ? 20 : 13;
  // Always leave two blank lines under the last todo, even on long days.
  const emptyLines = emptyLinesProp ?? Math.max(minLines - rows.length, 2);
  const [activeLineIndex, setActiveLineIndex] = useState<number | null>(null);
  const [inputText, setInputText] = useState("");
  const outline = useOutline((text) => {
    setInputText(text);
    setActiveLineIndex(todos.length);
  });
  const lastCreated = useRef<{ pending: Promise<Todo>; heading: boolean } | null>(null);
  function create(text: string, tempId?: string, options?: TaskOptionsPatch) {
    const pending = onCreateTodo(text, tempId, options);
    lastCreated.current = { pending, heading: text.startsWith("# ") };
    pending.then(
      () => {
        if (lastCreated.current?.pending === pending) lastCreated.current = null;
      },
      () => {
        if (lastCreated.current?.pending !== pending) return;
        lastCreated.current = null;
        setInputText(current => current || text);
        setActiveLineIndex(index => index ?? todos.length);
      },
    );
    return pending;
  }
  const inputRef = useRef<TaskField>(null);
  const fillHoverRef = useRef<HTMLDivElement>(null);

  // A draft saved on blur can claim the line a click just targeted; slide
  // the input to the next free line rather than lose it.
  const activeLine =
    activeLineIndex === null ? null : Math.max(activeLineIndex, todos.length);
  // Lines past the minimum are drawn by the fill until one is clicked.
  const renderedEmptyLines =
    activeLine === null
      ? emptyLines
      : Math.max(emptyLines, activeLine - todos.length + 1);

  useEffect(() => {
    if (activeLineIndex !== null) {
      inputRef.current?.focus();
    }
  }, [activeLineIndex]);

  // "n" shortcut: today's column (when in view) opens its first empty line.
  useEffect(() => {
    function handleNewTodo(e: Event) {
      if (containerId !== `day:${formatDateKey(new Date())}`) return;
      (e as CustomEvent).detail.handled = true;
      setActiveLineIndex(todos.length);
      setInputText("");
    }
    window.addEventListener(NEW_TODO_TODAY_EVENT, handleNewTodo);
    return () => window.removeEventListener(NEW_TODO_TODAY_EVENT, handleNewTodo);
  }, [containerId, todos.length]);

  // Drop target for todos dragged in from other days / lists — covers the
  // whole notebook area so empty columns can receive drops too.
  const { setNodeRef, isOver } = useDroppable({
    id: containerId,
    data: { source: containerId },
  });

  function handleLineClick(lineIndex: number) {
    if (lineIndex === activeLine) return;
    // Save any draft and move the input in one render, so the rows below
    // row 13 never collapse under the click.
    inputRef.current?.blur();
    setActiveLineIndex(lineIndex);
    setInputText("");
  }

  // Keep the open input focused through mousedown; its blur would collapse
  // the rows it opened before the click lands. The click blurs it instead.
  function keepInputFocused(e: MouseEvent<HTMLElement>) {
    if (activeLine !== null) e.preventDefault();
  }

  function createWithDetails(notes: boolean) {
    setInputText("");
    setActiveLineIndex(null);
    const draft = optimisticTask(inputText.trim(), undefined, lists);
    setOpening(draft);
    const saved = create(inputText.trim(), draft.id);
    outline.startDetails(draft.id, saved, notes ? {kind:"note"} : {kind:"add", text:""});
    const finish = () => setOpening(current => current === draft ? null : current);
    void saved.then(finish, finish);
  }

  function handleKeyDown(e: KeyboardEvent<TaskField>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") e.preventDefault();
    const tab = e.key === "Tab" && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
    if (tab && inputText.trim().startsWith("# ")) return;
    if (tab && !inputText.trim()) {
      // Enter then Tab on a blank line still starts a child of the last task.
      // Tab can arrive before even the optimistic row has rendered.
      // Keep the same input alive so typing during the request follows it.
      const creating = lastCreated.current;
      if (creating) {
        if (creating.heading) return;
        e.preventDefault();
        const input = e.currentTarget;
        void creating.pending.then(saved => {
          if (input === inputRef.current && document.activeElement === input &&
              outline.addUnder(saved, input.value)) {
            setActiveLineIndex(null);
          }
        }).catch(() => {});
        return;
      }
      const parent = todos.at(-1);
      if (!parent || parent.text.startsWith("# ")) return;
      e.preventDefault();
      if (outline.addUnder(parent, inputText)) setActiveLineIndex(null);
      return;
    }
    if ((tab || e.key === "Enter") && inputText.trim()) {
      if (!parseTitle(inputText, new Date(), lists).text) return;
      if ((tab || e.shiftKey) && !inputText.trim().startsWith("# ")) {
        e.preventDefault();
        createWithDetails(true);
        return;
      }
      setInputText("");
      create(inputText.trim());
      setActiveLineIndex(activeLine !== null ? activeLine + 1 : null);
    } else if (e.key === "Enter" && !inputText.trim()) {
      setActiveLineIndex(null);
    } else if (e.key === "Escape") {
      setActiveLineIndex(null);
      setInputText("");
    }
  }

  function finishDraft(options?: TaskOptionsPatch) {
    if (parseTitle(inputText, new Date(), lists).text) {
      create(inputText.trim(), undefined, options);
    }
    setActiveLineIndex(null);
    setInputText("");
  }

  function fillLineAt(e: MouseEvent<HTMLElement>) {
    const top = e.currentTarget.getBoundingClientRect().top;
    return Math.max(0, Math.floor((e.clientY - top) / LINE_HEIGHT));
  }

  // Highlight one line of the fill at a time, matching the empty lines above.
  // Written to the DOM directly so pointer movement never re-renders the list.
  function handleFillPointerMove(e: PointerEvent<HTMLDivElement>) {
    const hover = fillHoverRef.current;
    if (!hover || e.pointerType !== "mouse") return;
    hover.style.transform = `translateY(${fillLineAt(e) * LINE_HEIGHT}px)`;
    hover.hidden = false;
  }

  function hideFillHover() {
    if (fillHoverRef.current) fillHoverRef.current.hidden = true;
  }

  function handleFillClick(e: MouseEvent<HTMLDivElement>) {
    hideFillHover();
    handleLineClick(todos.length + renderedEmptyLines + fillLineAt(e));
  }

  const todoIds = rows.flatMap(row => "section" in row ? [] : [row.id]);

  return (
    <div ref={column} className="flex min-h-0 min-w-0 flex-1 flex-col">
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
        <MobileNotebook.Provider value={mobile}>
          <OutlineContext.Provider value={outline}>
            <SortableContext items={todoIds} strategy={verticalListSortingStrategy}>
              {rows.map((todo) => "section" in todo ? (
                <button key={"completed:" + todo.section} type="button"
                  aria-expanded={visibleGroups.has(todo.section)}
                  onClick={() => toggleGroup(todo.section)}
                  className="flex h-11 mouse:h-8 items-center gap-2 px-2 text-xs text-white/55 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400">
                  <ChevronRight className={cn("size-3.5", visibleGroups.has(todo.section) && "rotate-90")} />
                  {todo.count} completed
                </button>
              ) : (
                <SortableTodoItem
                  key={outline.keys.get(todo.id) ?? todo.id}
                  todo={todo}
                  source={containerId}
                  onUpdate={updateTask}
                  onDelete={onDeleteTodo}
                />
              ))}
            </SortableContext>
          </OutlineContext.Provider>
        </MobileNotebook.Provider>

        {Array.from({ length: renderedEmptyLines }).map((_, i) => {
          const lineIndex = todos.length + i;
          const isActive = activeLine === lineIndex;

          return (
            <div
              key={isActive ? "draft" : `empty-${i}`}
              className={cn(
                "px-1 transition-colors duration-150",
                mobile && isActive ? "min-h-12" : "h-8",
                isActive ? "border-l-2 border-primary bg-white/[0.02]" : "empty-line"
              )}
              onMouseDown={isActive ? undefined : keepInputFocused}
              onClick={() => handleLineClick(lineIndex)}
            >
              {isActive ? (
                <TaskInput
                  aria-label="New task"
                  data-task-composer=""
                  ref={inputRef}
                  multiline={mobile}
                  value={inputText}
                  onValueChange={setInputText}
                  onKeyDown={handleKeyDown}
                  onBlur={e => { if (!mobile || !movingToToolbar(e.relatedTarget)) finishDraft(); }}
                  className="w-full bg-transparent px-1 text-white/90 outline-none max-md:py-3 max-md:text-base md:h-full md:text-[15px]"
                  autoFocus
                />
              ) : (
                <div className="h-full w-full cursor-text" />
              )}
            </div>
          );
        })}

        {mobile && activeLine !== null && (
          <MobileTaskToolbar draft field={inputRef} source={containerId}
            todo={optimisticTask(inputText, "draft", lists)}
            onSave={finishDraft} onDetails={createWithDetails}
            onDelete={() => { setActiveLineIndex(null); setInputText(""); }}
          />
        )}

        <div
          aria-hidden
          className="notebook-fill cursor-text"
          onPointerMove={handleFillPointerMove}
          onPointerLeave={hideFillHover}
          onMouseDown={keepInputFocused}
          onClick={handleFillClick}
        >
          <div ref={fillHoverRef} hidden className="notebook-fill-hover" />
        </div>
      </div>
    </div>
  );
}
