"use client";

import { listSlug, scheduleCommand } from "@/lib/schedule";
import { ListTargets } from "./TaskDestinations";
import { useContext, useId, useRef, useState, type KeyboardEvent, type RefObject, type FocusEvent } from "react";
import { GrowingTextarea } from "./GrowingTextarea";
import { Check, Target } from "lucide-react";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { priorities } from "@/lib/task-state";
import type { Priority, TaskChanges, Todo } from "@/lib/types";
import { cn } from "@/lib/utils";

export const priorityColors: Record<Priority, string> = {
  1: "#00fff0",
  2: "#56fa70",
  fun: "#ffce60",
  3: "#24acff",
  4: "#ff76c2",
  5: "#acb2bd",
};

export function SunsetStar() {
  const gradient = useId();
  return (
    <svg aria-hidden="true" className="inline-block shrink-0 align-middle" width="15" height="15" viewBox="0 0 20 20">
      <defs>
        <linearGradient id={gradient} x1="0%" y1="12%" x2="100%" y2="88%">
          <stop stopColor="#cb82ff" />
          <stop offset="33.33%" stopColor="#ff639a" />
          <stop offset="66.67%" stopColor="#ff9161" />
          <stop offset="100%" stopColor="#ffce60" />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradient})`} d="M10 0C11.6 6.65 13.35 8.4 20 10C13.35 11.6 11.6 13.35 10 20C8.4 13.35 6.65 11.6 0 10C6.65 8.4 8.4 6.65 10 0Z" />
    </svg>
  );
}

export function PriorityMark({ priority }: { priority?: Priority | null }) {
  if (!priority) return null;
  if (priority === "fun") {
    return <span><span className="sr-only">Personal enrichment</span><SunsetStar /></span>;
  }
  return (
    <span className="text-xs font-semibold tabular-nums" style={{ color: priorityColors[priority] }}>
      <span className="sr-only">Priority </span>{priority}
    </span>
  );
}

const focus = { label: "Focus now", shortcut: "!now", level: null };
const upcoming = { label: "Up next", shortcut: "!next", level: null };
const choices = [focus, upcoming, ...priorities];
const panel = "w-64 max-w-[calc(100vw-1rem)] overflow-y-auto max-h-[var(--radix-popover-content-available-height)] border-white/15 bg-[#101010] p-1 text-white";
const option = "flex min-h-11 w-full items-center gap-3 rounded-sm px-3 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-purple-400";

function Choice({ label, shortcut, level }: typeof choices[number]) {
  return (
    <>
      <span className="flex-1 text-left">{label}</span>
      <span className={cn("inline-flex items-center gap-1 text-xs", !level && (shortcut === "!next" ? "text-[#ff8788]" : "text-purple-300"))} style={level ? { color: priorityColors[level] } : undefined}>
        {level === "fun" && <SunsetStar />}
        {shortcut}
      </span>
    </>
  );
}

export function TaskOptions({ todo, change, toolbar }: { toolbar?: boolean; todo: Todo; change: (changes: TaskChanges) => void }) {
  const [open, setOpen] = useState(false);
  const priorityName = todo.priority === "fun" ? "personal enrichment" : `priority ${todo.priority}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  function choose(changes: TaskChanges) {
    returnFocus.current = true;
    setOpen(false);
    change(changes);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          ref={trigger}
          disabled={todo.id.startsWith("temp-")}
          aria-label={`Priority and focus${todo.priority ? `, ${priorityName}` : ""}${todo.focused ? ", focused" : todo.next ? ", up next" : ""}`}
          title="Priority and focus"
          onKeyDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className={cn(
            "flex shrink-0 items-center justify-center rounded-sm text-white/55 hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400",
            !toolbar && todo.priority && !todo.completed ? "rule-control rule-priority" : "size-11 mouse:size-5",
            todo.focused && "text-purple-300",
            todo.next && "text-[#ff8788]"
          )}
        >
          {!toolbar && todo.priority
            ? <span className={cn("inline-flex items-center font-semibold tabular-nums text-[var(--priority-color)]", todo.completed && "hidden mouse:inline-flex")}>
                {todo.priority === "fun" ? <SunsetStar /> : todo.priority}
              </span>
            : null}
          {(toolbar || !todo.priority || todo.completed) && <Target className={cn("size-3.5", toolbar ? "size-4" : todo.priority && "mouse:hidden")} />}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label="Priority and focus" align="end" collisionPadding={8} className={panel}
        onCloseAutoFocus={event => {
          if (!returnFocus.current) return;
          returnFocus.current = false;
          event.preventDefault();
          trigger.current?.focus({ preventScroll: true });
        }}
        onKeyDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
        <button type="button" disabled={todo.completed} aria-pressed={!!todo.focused}
          className={cn(option, "disabled:opacity-50")} onClick={() => choose({focused: !todo.focused})}>
          <Target className="size-4 text-purple-300" />
          <Choice {...focus} label={todo.focused ? "Stop focusing" : "Focus now"} />
        </button>
        <button type="button" disabled={todo.completed} aria-pressed={!!todo.next}
          className={cn(option, "disabled:opacity-50")} onClick={() => choose({next: !todo.next})}>
          <Check className={cn("size-4 text-[#ff8788]", !todo.next && "invisible")} />
          <Choice {...upcoming} label={todo.next ? "Clear next" : "Up next"} />
        </button>
        <div className="my-1 border-t border-white/10" />
        {priorities.map(p => (
          <button key={p.level} type="button" aria-pressed={todo.priority === p.level}
            className={option} onClick={() => choose({ priority: todo.priority === p.level ? null : p.level })}>
            <Check className={cn("size-4", todo.priority !== p.level && "invisible")} />
            <Choice {...p} />
          </button>
        ))}
        <button type="button" className={option} aria-pressed={!todo.priority} onClick={() => choose({priority:null})}>
          <Check className={cn("size-4", !!todo.priority && "invisible")} />
          No priority
        </button>
      </PopoverContent>
    </Popover>
  );
}

// Keep focus in the editor while showing the available tokens. Plain typing,
// including Enter to save, continues to work until a choice is highlighted.
export type TaskField = HTMLInputElement | HTMLTextAreaElement;
type InputProps = {
  ref: RefObject<TaskField | null>;
  "aria-label": string;
  autoFocus?: boolean;
  className: string;
  multiline?: boolean;
  onKeyDown: (event: KeyboardEvent<TaskField>) => void;
  onBlur: (event: FocusEvent<TaskField>) => void;
  value: string;
  onValueChange: (value: string) => void;
  completed?: boolean;
};

export function TaskInput({ value, onValueChange, onKeyDown, completed, ref, multiline, ...props }: InputProps) {
  const Field = multiline ? GrowingTextarea : "input";
  const id = useId();
  const [active, setActive] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  const lists = useContext(ListTargets);
  const token = /(?:^|\s)(!|@\S*)$/.exec(value)?.[1] ?? "";
  const suggestions = [
    ["Today", "@today"], ["Tomorrow", "@tomorrow"], ["Yesterday", "@yday"], ["In 3 days", "@+3"],
    ["Evening", "@7pm"], ["Remove time", "@off"],
    ...lists.map(list => [list.name, "@" + listSlug(list.name)]),
  ];
  const matches = suggestions.filter(([,shortcut]) => shortcut.startsWith(token.toLowerCase()) &&
    shortcut !== token.toLowerCase()).map(([label, shortcut]) => ({ label, shortcut, level: null }));
  const items = token === "!" ? (completed ? priorities : choices) : matches;
  const open = !dismissed && !!token && !value.trimStart().startsWith("# ") && items.length > 0 &&
    (token === "!" || !scheduleCommand(token, new Date(), lists));
  function update(text: string) {
    setActive(-1);
    setDismissed(false);
    onValueChange(text);
  }
  function insert(index: number) {
    const choice = items[index];
    if (choice) update(value.slice(0, -token.length) + choice.shortcut + " ");
  }
  return (
    <Popover open={open} onOpenChange={next => { if (!next) setDismissed(true); }}>
      <PopoverAnchor asChild>
        <Field {...props} ref={(node: TaskField | null) => { ref.current = node; }} value={value} autoComplete="off"
          enterKeyHint={multiline ? "done" : undefined}
          aria-keyshortcuts={multiline ? "Alt+ArrowDown" : undefined}
          role={open ? "combobox" : undefined}
          aria-expanded={open || undefined}
          aria-controls={open ? id : undefined}
          aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
          onChange={e => update(e.target.value.replace(/\r?\n/g, " "))}
          onKeyDown={e => {
            if (multiline && e.altKey && e.key === "ArrowDown") {
              e.preventDefault();
              e.stopPropagation();
              document.querySelector<HTMLButtonElement>("[data-task-toolbar] button:enabled")?.focus();
              return;
            }
            if (open && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Escape" || (active >= 0 && e.key === "Enter"))) {
              e.preventDefault();
              e.stopPropagation();
              if (e.key === "Escape") setDismissed(true);
              else if (e.key === "Enter") insert(active);
              else {
                const next = e.key === "ArrowDown" ? (active + 1) % items.length : (active <= 0 ? items.length : active) - 1;
                setActive(next);
                document.getElementById(`${id}-${next}`)?.scrollIntoView?.({ block: "nearest" });
              }
              return;
            }
            onKeyDown?.(e);
          }}
        />
      </PopoverAnchor>
      <PopoverContent align="start" collisionPadding={8} className={panel}
        onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}
        onInteractOutside={e => { if (e.target === ref.current) e.preventDefault(); }}>
        <div role="listbox" id={id} aria-label="Task shortcuts">
          {items.map((item, i) => (
            <button type="button" role="option" aria-selected={i === active} tabIndex={-1}
              key={item.shortcut} id={`${id}-${i}`}
              className={cn(option, "aria-selected:bg-white/10")}
              onMouseDown={e => e.preventDefault()} onClick={() => insert(i)}>
              <Choice {...item} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
