"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from "react";
import { AlignLeft, Check, Ellipsis, Pencil, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MenuScrim, contain } from "@/components/MenuScrim";
import { useUpdateDetails, type DetailsOp } from "@/hooks/useUpdateDetails";
import {
  CHECKLIST_ITEM_MAX_LENGTH,
  CHECKLIST_MAX_ITEMS,
  NOTES_MAX_LENGTH,
  checklistProgress,
  describeProgress,
  formatProgress,
} from "@/lib/details";
import { caretAtPoint } from "@/lib/caret";
import { renderMarkdown } from "@/lib/markdown";
import type { ChecklistItem, Todo } from "@/lib/types";
import { cn, generateId } from "@/lib/utils";

/** The details glyph: on a plain row's Add details, and on a row with notes only. */
export const DetailsGlyph = AlignLeft;

/** What a row's indicator says, spoken: its checklist's progress, else that it has notes. */
export function describeDetails(todo: Pick<Todo, "notes" | "checklist">): string {
  const progress = checklistProgress(todo.checklist);
  if (!progress) return "Notes";
  const spoken = describeProgress(progress);
  return todo.notes?.trim() ? `${spoken}, with notes` : spoken;
}

const CONTROL = "flex size-11 shrink-0 items-center justify-center rounded-sm mouse:mt-1.5 mouse:size-5";
const FOCUS_RING = "outline-none focus-visible:ring-1 focus-visible:ring-white/40";

/** The panel's one body style: a 32px line, dimmer and smaller than a todo's. */
const FIELD = cn(
  "min-w-0 flex-1 rounded-sm bg-transparent px-1 py-2.5 mouse:py-1 text-sm leading-6 text-white/80 placeholder:text-white/45",
  FOCUS_RING
);

/**
 * A one-line textarea that grows with its text, never showing a handle or a
 * scrollbar. Where `field-sizing` isn't supported, it is sized to fit.
 */
function GrowingTextarea({ ref, className, ...props }: ComponentProps<"textarea">) {
  const own = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const field = own.current;
    if (!field || (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content"))) return;
    field.style.height = "auto";
    if (field.scrollHeight) field.style.height = `${field.scrollHeight}px`;
  }, [props.value]);

  return (
    <textarea
      rows={1}
      {...props}
      ref={(field) => {
        own.current = field;
        if (typeof ref === "function") ref(field);
        else if (ref) ref.current = field;
      }}
      className={cn("block resize-none overflow-hidden field-sizing-content", className)}
    />
  );
}

/** The panel's quiet meta style: counts and limits. */
const META = "text-xs leading-6 tabular-nums text-muted-foreground";

const NOTES_WARN_AT = NOTES_MAX_LENGTH - 500;
const ITEM_WARN_AT = CHECKLIST_ITEM_MAX_LENGTH - 20;

const count = (n: number) => n.toLocaleString("en-US");

interface DetailsIndicatorProps {
  todo: Todo;
  expanded: boolean;
  /** The panel it opens. With no handler, as on the drag overlay, it only shows. */
  controls?: string;
  onToggle?: () => void;
  ref?: Ref<HTMLButtonElement>;
  className?: string;
}

/**
 * A row's quiet sign that it holds details, set after its text: the checklist's
 * `done/total`, else a notes glyph. Pressing it opens and closes the panel.
 */
export function DetailsIndicator({
  todo,
  expanded,
  controls,
  onToggle,
  ref,
  className,
}: DetailsIndicatorProps) {
  const progress = checklistProgress(todo.checklist);
  const complete = progress !== null && progress.done === progress.total;
  const look = cn(
    "inline-flex h-11 min-w-11 mouse:h-6 mouse:min-w-6 items-center justify-center rounded-sm px-1 align-top text-xs leading-6 font-normal tracking-normal normal-case tabular-nums",
    complete ? "text-purple-400/80" : "text-muted-foreground",
    className
  );
  const content = progress ? formatProgress(progress) : <DetailsGlyph className="size-3" />;

  if (!onToggle) {
    return (
      <span className={look} aria-label={describeDetails(todo)} role="img">
        {content}
      </span>
    );
  }
  return (
    <button
      ref={ref}
      type="button"
      aria-label={`Details: ${describeDetails(todo)}`}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      onClick={(e) => {
        // The text it sits in starts an edit on a click.
        e.stopPropagation();
        onToggle();
      }}
      onKeyDown={contain}
      onMouseDown={contain}
      onTouchStart={contain}
      className={cn(
        look,
        "cursor-pointer transition-colors duration-150 hover:text-white/80 aria-expanded:text-white/80",
        FOCUS_RING
      )}
    >
      {content}
    </button>
  );
}

interface DetailsPanelProps {
  id: string;
  todo: Todo;
  source: string;
  /** Put focus in the notes on opening, as when details are being added. */
  autoFocus?: boolean;
  /** Close the panel, handing focus back to what opened it. */
  onClose: () => void;
}

/**
 * A todo's notes and checklist, opened beneath its line. Presses and keys
 * stay inside, so nothing here drags the row. Escape closes it, once a field
 * has nothing of its own to undo.
 */
export function DetailsPanel({ id, todo, source, autoFocus, onClose }: DetailsPanelProps) {
  const update = useUpdateDetails(todo.id);
  const edit = (op: DetailsOp) => update.mutate({ source, op });

  return (
    <div
      id={id}
      role="group"
      aria-label="Details"
      data-details-panel=""
      onKeyDown={(e) => {
        contain(e);
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          onClose();
        }
      }}
      onPointerDown={contain}
      onMouseDown={contain}
      onTouchStart={contain}
      // Fades in; the app's reduced-motion rule makes that instant.
      className="animate-fade-in cursor-auto pr-1 pb-2 pl-13 mouse:pl-7"
    >
      <Notes
        notes={todo.notes ?? ""}
        autoFocus={autoFocus}
        onSave={(notes) => edit({ type: "notes", notes })}
      />
      <Checklist items={todo.checklist ?? []} onEdit={edit} />
    </div>
  );
}

/** A field's count against its cap, shown as the cap nears; red once past it. */
function LimitCount({ id, length, max }: { id: string; length: number; max: number }) {
  const over = length > max;
  return (
    <span id={id} className={cn(META, "shrink-0 py-2.5 mouse:py-1", over && "text-red-400")}>
      {over ? `Too long: ${count(length)} / ${count(max)}` : `${count(length)} / ${count(max)}`}
    </span>
  );
}

function moveCaretToEnd(field: HTMLTextAreaElement | HTMLInputElement | null | undefined) {
  if (!field) return;
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
}

/**
 * Notes read as markdown, their links live, and edit as text: Edit notes, or a
 * press on the text, swaps in a field, saved on leaving it. An edit too long
 * to save stays in the field, marked, rather than being dropped.
 */
function Notes({
  notes,
  autoFocus,
  onSave,
}: {
  notes: string;
  autoFocus?: boolean;
  onSave: (notes: string) => void;
}) {
  // What's being typed, or null while the saved notes show.
  const [draft, setDraft] = useState<string | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  // Where focus goes as the field and the notes swap: into the field on
  // starting, back to Edit notes on a keyed save.
  const noteCaret = useRef(0);
  const focusOnSwap = useRef<"field" | "edit" | null>(null);
  const countId = useId();
  const editing = draft !== null;
  const reading = !editing && !!notes;
  const tooLong = (draft?.length ?? 0) > NOTES_MAX_LENGTH;
  const showCount = draft !== null && draft.length >= NOTES_WARN_AT;

  useEffect(() => {
    if (autoFocus) fieldRef.current?.focus();
    // Only as the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Edit notes shows once the saved notes do, which may take a render.
  useEffect(() => {
    if (focusOnSwap.current === "field") {
      focusOnSwap.current = null;
      fieldRef.current?.focus();
      fieldRef.current?.setSelectionRange(noteCaret.current, noteCaret.current);
    } else if (focusOnSwap.current === "edit" && editRef.current) {
      focusOnSwap.current = null;
      editRef.current.focus();
    }
  }, [editing, reading]);

  function beginEdit(offset = notes.length) {
    noteCaret.current = offset;
    focusOnSwap.current = "field";
    setDraft(notes);
  }

  function commit() {
    if (draft === null || draft.length > NOTES_MAX_LENGTH) return;
    if (draft !== notes) onSave(draft);
    setDraft(null);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Escape" && draft !== null && draft !== notes) {
      // Undo the edit first; a second Escape closes the panel.
      e.preventDefault();
      setDraft(notes);
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      // Only notes that will read get Edit notes back; blank ones stay a field.
      if (!tooLong && draft?.trim()) focusOnSwap.current = "edit";
      e.currentTarget.blur();
    }
  }

  function handleTextClick(e: MouseEvent<HTMLDivElement>) {
    // A link opens as a link; a drag selects text to copy.
    if ((e.target as Element).closest("a")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    beginEdit(caretAtPoint(e.currentTarget, notes, e.clientX, e.clientY));
  }

  return (
    <div data-notes="" className="flex items-start gap-2">
      {reading ? (
        // Plain text, never a control: its links are the only stops in it.
        <div
          onClick={handleTextClick}
          className="min-w-0 flex-1 cursor-text px-1 py-2.5 mouse:py-1 text-sm leading-6 break-words whitespace-pre-wrap text-white/80"
        >
          {notes.split("\n").map((line, i) => (
            <div key={i} className="min-h-6">
              {renderMarkdown(line)}
            </div>
          ))}
        </div>
      ) : (
        <GrowingTextarea
          ref={fieldRef}
          value={draft ?? notes}
          maxLength={NOTES_MAX_LENGTH}
          placeholder="Notes"
          aria-label="Notes"
          aria-invalid={tooLong || undefined}
          aria-describedby={showCount ? countId : undefined}
          onFocus={() => {
            if (draft === null) setDraft(notes);
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={handleKeyDown}
          className={cn(FIELD, tooLong && "ring-1 ring-red-400/60")}
        />
      )}
      {showCount && <LimitCount id={countId} length={draft.length} max={NOTES_MAX_LENGTH} />}
      {reading ? (
        <button
          ref={editRef}
          type="button"
          aria-label="Edit notes"
          onClick={() => beginEdit()}
          className={cn(
            CONTROL,
            "detail-reveal text-white/55 transition-colors duration-150 hover:text-white/80 focus-visible:text-white mouse:text-white/50",
            FOCUS_RING
          )}
        >
          <Pencil className="size-3" />
        </button>
      ) : (
        // Holds Edit notes' room while the notes are edited, so nothing rewraps.
        notes && <span aria-hidden className="size-11 mouse:size-5 shrink-0" />
      )}
    </div>
  );
}

const ADD = "add";

/**
 * The checklist: tick, retext, reorder and remove subtasks, and add more
 * below. Enter moves down a field, Backspace in an empty one removes it, and
 * Alt+↑/↓ moves the subtask being edited.
 */
function Checklist({
  items,
  onEdit,
}: {
  items: readonly ChecklistItem[];
  onEdit: (op: DetailsOp) => void;
}) {
  const fields = useRef(new Map<string, HTMLTextAreaElement>());
  const addRef = useRef<HTMLInputElement>(null);
  const [newText, setNewText] = useState("");
  const addCountId = useId();
  const full = items.length >= CHECKLIST_MAX_ITEMS;

  const fieldFor = (target: string) =>
    target === ADD ? addRef.current : fields.current.get(target);

  /**
   * Focus a subtask's field, or the add field, if it shows. Never later: a
   * focus held over would land on whatever showed next, long after.
   */
  function focusField(target: string): boolean {
    const field = fieldFor(target);
    moveCaretToEnd(field);
    return !!field;
  }

  /** Where focus goes when the subtask at `index` is removed: the one before, else after, else Add. */
  function neighbourOf(index: number): string {
    return items[index - 1]?.id ?? items[index + 1]?.id ?? ADD;
  }

  function add() {
    const text = newText.trim();
    if (!text || text.length > CHECKLIST_ITEM_MAX_LENGTH || full) return;
    onEdit({ type: "add", itemId: generateId(), text });
    setNewText("");
  }

  function handleAddKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    } else if (e.key === "Escape" && newText) {
      e.preventDefault();
      setNewText("");
    }
  }

  return (
    <>
      {items.length > 0 && (
        <ul aria-label="Subtasks">
          {items.map((item, index) => (
            <Subtask
              key={item.id}
              item={item}
              index={index}
              count={items.length}
              register={(field) => {
                if (field) fields.current.set(item.id, field);
                else fields.current.delete(item.id);
              }}
              onEdit={onEdit}
              onNext={() => focusField(items[index + 1]?.id ?? ADD)}
              onRemoved={() => focusField(neighbourOf(index))}
            />
          ))}
        </ul>
      )}
      {full ? (
        <div className="flex min-h-8 items-start gap-1 mouse:gap-2">
          <span aria-hidden className="size-11 mouse:size-5 shrink-0" />
          <p className={cn(META, "px-1 py-1")}>Checklist full: {CHECKLIST_MAX_ITEMS} subtasks</p>
        </div>
      ) : (
        <div className="flex min-h-8 items-start gap-1 mouse:gap-2">
          <button
            type="button"
            aria-label="Save subtask"
            disabled={!newText.trim() || newText.trim().length > CHECKLIST_ITEM_MAX_LENGTH}
            onClick={() => {
              add();
              addRef.current?.focus();
            }}
            className={cn(CONTROL, FOCUS_RING, "text-purple-300 disabled:text-white/50")}
          >
            <Plus className="size-3.5" />
          </button>
          <input
            ref={addRef}
            type="text"
            value={newText}
            maxLength={CHECKLIST_ITEM_MAX_LENGTH}
            placeholder="Add subtask"
            aria-label="Add subtask"
            aria-describedby={newText.length >= ITEM_WARN_AT ? addCountId : undefined}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={handleAddKeyDown}
            className={FIELD}
          />
          {newText.length >= ITEM_WARN_AT && (
            <LimitCount id={addCountId} length={newText.length} max={CHECKLIST_ITEM_MAX_LENGTH} />
          )}
        </div>
      )}
    </>
  );
}

interface SubtaskProps {
  item: ChecklistItem;
  index: number;
  count: number;
  register: (field: HTMLTextAreaElement | null) => void;
  onEdit: (op: DetailsOp) => void;
  /** Enter: on to the next field, which saves this one as it leaves. False where there is none. */
  onNext: () => boolean;
  /** Removed: focus a neighbour. */
  onRemoved: () => void;
}

function Subtask({ item, index, count, register, onEdit, onNext, onRemoved }: SubtaskProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const countId = useId();
  const text = draft ?? item.text;
  const tooLong = text.length > CHECKLIST_ITEM_MAX_LENGTH;
  const showCount = draft !== null && text.length >= ITEM_WARN_AT;

  /** Save the retext, if it says something new; blank reverts. An overlong one stays, marked. */
  function commit() {
    if (draft === null || tooLong) return;
    const trimmed = draft.trim();
    if (trimmed && trimmed !== item.text) onEdit({ type: "rename", itemId: item.id, text: trimmed });
    setDraft(null);
  }

  function remove() {
    onEdit({ type: "remove", itemId: item.id });
  }

  function move(toIndex: number) {
    onEdit({ type: "move", itemId: item.id, toIndex });
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // The last subtask of a full checklist has no add field below: just leave, saving.
      if (!onNext()) e.currentTarget.blur();
    } else if (e.key === "Escape" && draft !== null && draft !== item.text) {
      e.preventDefault();
      setDraft(item.text);
    } else if (e.key === "Backspace" && text === "") {
      e.preventDefault();
      setDraft(null);
      onRemoved();
      remove();
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      // The field keeps focus and its draft as it moves; the retext saves on leaving.
      e.preventDefault();
      const to = index + (e.key === "ArrowUp" ? -1 : 1);
      if (to >= 0 && to < count) move(to);
    }
  }

  return (
    <li data-subtask="" className="flex min-h-8 items-start gap-1 mouse:gap-2">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.text}
        onClick={() => onEdit({ type: "toggle", itemId: item.id, done: !item.done })}
        className={cn(
          CONTROL,
          FOCUS_RING
        )}
      >
        <span
          className={cn(
            "flex size-3.5 items-center justify-center rounded-[3px] border transition-colors duration-150",
            item.done ? "border-[#9333ea] bg-[#9333ea]/20 text-purple-300" : "border-white/40"
          )}
        >
          {item.done && <Check className="size-2.5" strokeWidth={3} />}
        </span>
      </button>
      <GrowingTextarea
        ref={register}
        value={text}
        maxLength={CHECKLIST_ITEM_MAX_LENGTH}
        aria-label={`Subtask ${index + 1}`}
        aria-invalid={tooLong || undefined}
        aria-describedby={showCount ? countId : undefined}
        onFocus={() => {
          if (draft === null) setDraft(item.text);
        }}
        // A subtask is one line of text: a pasted break becomes a space.
        onChange={(e) => setDraft(e.target.value.replace(/\r?\n/g, " "))}
        onBlur={commit}
        onKeyDown={handleKeyDown}
        className={cn(
          FIELD,
          item.done && draft === null && "text-muted-foreground line-through",
          tooLong && "ring-1 ring-red-400/60"
        )}
      />
      {showCount && <LimitCount id={countId} length={text.length} max={CHECKLIST_ITEM_MAX_LENGTH} />}
      <SubtaskMenu
        item={item}
        index={index}
        count={count}
        onMove={move}
        onRemove={remove}
        onRemoved={onRemoved}
      />
    </li>
  );
}

function SubtaskMenu({
  item,
  index,
  count,
  onMove,
  onRemove,
  onRemoved,
}: {
  item: ChecklistItem;
  index: number;
  count: number;
  onMove: (toIndex: number) => void;
  onRemove: () => void;
  onRemoved: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Removing takes the trigger with it, so focus goes to a neighbour instead.
  const removed = useRef(false);
  const ITEM = "min-h-11 text-white/70 focus:bg-white/10 focus:text-white";

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Subtask options: ${item.text}`}
          className={cn(
            CONTROL,
            "detail-reveal text-white/55 transition-colors duration-150 hover:text-white/80 focus-visible:text-white data-[state=open]:text-white/80 mouse:text-white/50",
            FOCUS_RING
          )}
        >
          <Ellipsis className="size-3" />
        </button>
      </DropdownMenuTrigger>
      <MenuScrim open={open} onClose={() => setOpen(false)} />
      <DropdownMenuContent
        align="end"
        onPointerDownOutside={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          if (!removed.current) return;
          removed.current = false;
          e.preventDefault();
          onRemoved();
        }}
        onKeyDown={contain}
        onMouseDown={contain}
        onTouchStart={contain}
        className="border-[#1a1a1a] bg-[#0a0a0a]"
      >
        <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(index - 1)} className={ITEM}>
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={index === count - 1}
          onSelect={() => onMove(index + 1)}
          className={ITEM}
        >
          Move down
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            removed.current = true;
            onRemove();
          }}
          className="min-h-11 text-white/70 focus:bg-red-500/15 focus:text-red-300"
        >
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
