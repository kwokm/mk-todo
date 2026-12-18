"use client";

import { createContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, ListChecks, StickyNote, Trash2, Undo2 } from "lucide-react";
import type { TaskOptionsPatch, Todo } from "@/lib/types";
import { contain } from "./MenuScrim";
import { MoveToMenu } from "./MoveToMenu";
import { ScheduleIndicator } from "./ScheduleIndicator";
import { TaskOptions, type TaskField } from "./TaskOptions";

export const MobileNotebook = createContext(false);

type Props = {
  field: RefObject<TaskField | null>;
  todo: Todo;
  source: string;
  draft?: boolean;
  onSave: (changes?: TaskOptionsPatch) => void;
  onDetails: (notes: boolean) => void;
  onDelete: () => void;
};

// Radix puts its content outside the toolbar. Opening a menu must not commit
// the title and unmount the trigger before the user can choose an action.
export function movingToToolbar(next: EventTarget | null) {
  return (next instanceof Element && !!next.closest("[data-task-toolbar]")) ||
    !!document.querySelector('[data-task-toolbar] [aria-expanded="true"]');
}

export function MobileTaskToolbar({ field, todo, source, draft, onSave, onDetails, onDelete }: Props) {
  const [confirm, setConfirm] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const heading = todo.text.startsWith("# ");
  const empty = draft && !todo.text.trim();

  useLayoutEffect(() => {
    if (restoreFocus.current) {
      (confirm ? confirmButton : deleteButton).current?.focus();
      restoreFocus.current = false;
    }
  }, [confirm]);

  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    // iOS resizes and pans the visual viewport independently of the layout
    // viewport. Keep the dock above the keyboard in either case.
    const viewport = window.visualViewport;
    function place() {
      const inset = viewport ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
      document.body.style.setProperty("--task-keyboard", inset + "px");
      if (document.activeElement === input) input?.scrollIntoView({ block: "nearest" });
    }
    place();
    input.addEventListener("focus", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      document.body.style.removeProperty("--task-keyboard");
      input.removeEventListener("focus", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [field]);

  useEffect(() => {
    // After a menu closes focus may be on its trigger instead of the field.
    function leave(e: Event) {
      const target = e.target;
      if (!(target instanceof Element) || target === field.current || bar.current?.contains(target) ||
          target.closest('[data-slot="popover-content"]') || document.activeElement === field.current) return;
      onSave();
    }
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("focusin", leave, true);
    return () => {
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("focusin", leave, true);
    };
  }, [field, onSave]);

  return createPortal(
    <div ref={bar} data-task-toolbar={source} role="toolbar" aria-label="Task actions"
      onMouseDown={e => {
        contain(e);
        if (e.currentTarget.contains(e.target as Node)) e.preventDefault();
      }}
      onPointerDown={contain} onTouchStart={contain} onClick={contain}
      onKeyDown={e => {
        contain(e);
        if (e.key === "Escape" && !e.defaultPrevented) {
          setConfirm(false);
          field.current?.focus();
        }
      }}>
      {confirm ? <>
        <button type="button" onClick={e => {
          restoreFocus.current = e.detail === 0;
          setConfirm(false);
        }}><Undo2 />Cancel</button>
        <button ref={confirmButton} type="button" className="text-red-300" onClick={onDelete}>
          <Trash2 />{draft ? "Discard draft" : "Confirm delete"}
        </button>
      </> : <>
        <fieldset disabled={empty} className="contents">
          {!heading && <>
            <button type="button" aria-label="Add details" onClick={() => onDetails(false)}><ListChecks /></button>
            <button type="button" aria-label={todo.notes ? "Open notes" : "Add note"} onClick={() => onDetails(true)}><StickyNote /></button>
            <TaskOptions toolbar todo={todo} change={onSave} />
            <ScheduleIndicator toolbar todo={todo} change={onSave} />
          </>}
          <MoveToMenu todoId={todo.id} source={source} onMove={destination => onSave({destination})} />
        </fieldset>
        <button ref={deleteButton} type="button" className="text-red-300" aria-label={draft ? "Discard draft" : "Delete todo"}
          onClick={e => {
            if (empty) return onDelete();
            restoreFocus.current = e.detail === 0;
            setConfirm(true);
          }}><Trash2 /></button>
        <button type="button" aria-label="Done" className="rounded-md bg-purple-800 text-white" onClick={() => onSave()}><Check /></button>
      </>}
    </div>,
    document.body
  );
}
