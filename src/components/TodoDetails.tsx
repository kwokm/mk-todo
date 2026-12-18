"use client";

import {
  useEffect,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from "react";
import { ChevronRight, Check, Pencil, Plus, GripVertical, ArrowUp, ArrowDown, X, StickyNote } from "lucide-react";
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS as DndCSS } from "@dnd-kit/utilities";
import { OutlineContext, type Destination } from "@/hooks/useOutline";
import { RowActions } from "./RowActions";
import { contain } from "@/components/MenuScrim";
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
export const DetailsGlyph = ChevronRight;

/** What a row's indicator says, spoken: its checklist's progress, else that it has notes. */
export function describeDetails(todo: Pick<Todo, "notes" | "checklist">): string {
  const progress = checklistProgress(todo.checklist);
  if (!progress) return "Notes";
  const spoken = describeProgress(progress);
  return todo.notes?.trim() ? `${spoken}, with notes` : spoken;
}

const CONTROL = "flex size-11 shrink-0 items-center justify-center rounded-sm mouse:mt-1.5 mouse:size-5";
const FOCUS_RING = "outline-none focus-visible:ring-1 focus-visible:ring-white/40";

const FIELD = "min-w-0 flex-1 bg-transparent px-1 py-2.5 mouse:py-1 text-[15px] leading-6 text-white/90 placeholder:text-white/50 outline-none focus:border-l-2 focus:border-primary focus:pl-0.5";

function plainTab(e: KeyboardEvent) {
  return e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey;
}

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
 * The chevron carries the checklist count. Headings and the drag overlay
 * use a static notes glyph in place of the separate note button.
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
    "rule-control inline-flex items-center justify-center gap-0.5 rounded-sm font-normal tracking-normal normal-case tabular-nums",
    complete ? "text-purple-400" : "text-[#bbb]",
    className
  );
  const content = (
    <>
      <DetailsGlyph className={cn("size-3", expanded && "rotate-90")} />
      {progress && formatProgress(progress)}
      {todo.notes && (!onToggle || todo.text.startsWith("# ")) && <StickyNote className="size-3" />}
    </>
  );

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
        e.stopPropagation();
        onToggle();
      }}
      onMouseDown={contain}
      onTouchStart={contain}
      className={cn(
        look,
        "cursor-pointer transition-colors duration-150 hover:text-white aria-expanded:text-white/90 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400"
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
  target: Destination;
  onTitle: () => void;
  onNotes: () => void;
  onSelect: () => void;
  /** Close the panel, handing focus back to what opened it. */
  onClose: () => void;
}

/**
 * A todo's notes and checklist, opened beneath its line. Presses and keys
 * stay inside, so nothing here drags the row. Escape dismisses the editors.
 */
export function DetailsPanel({ id, todo, source, target, onTitle, onNotes, onSelect, onClose }: DetailsPanelProps) {
  const update = useUpdateDetails(todo.id);
  const selected = target.kind !== "expanded";
  const addRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const outline = useContext(OutlineContext);
  function edit(op: DetailsOp) {
    const args = { source, op };
    if (!outline?.queueEdit(todo.id, args)) update.mutate(args);
  }

  return (
    <div
      id={id}
      ref={panelRef}
      role="group"
      aria-label="Details"
      data-details-panel=""
      onKeyDown={(e) => {
        contain(e);
        if (e.key === "Escape" && !e.nativeEvent.isComposing && !e.defaultPrevented) {
          e.preventDefault();
          onClose();
        }
      }}
      onPointerDown={contain}
      onMouseDown={contain}
      onTouchStart={contain}
      className="relative cursor-auto pl-11 mouse:pl-5"
    >
      {selected && (
        <Notes
          notes={todo.notes ?? ""}
          adding={target.kind === "note"}
          onFinish={onSelect}
          onTab={backwards => {
            if (backwards) onTitle();
            else moveCaretToEnd(addRef.current ?? panelRef.current?.querySelector<HTMLTextAreaElement>("[data-subtask] textarea"));
          }}
          onSave={(notes) => edit({ type: "notes", notes })}
        />
      )}
      <Checklist
        target={target}
        addRef={addRef}
        items={todo.checklist ?? []}
        onEdit={edit}
        onNotes={onNotes}
        onSelect={onSelect}
        onExit={outline?.newLine}
      />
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
  adding,
  onTab,
  onFinish,
  onSave,
}: {
  notes: string;
  adding: boolean;
  onTab: (backwards: boolean) => void;
  onFinish: () => void;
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

  if (adding && !editing) setDraft(notes);

  useLayoutEffect(() => {
    if (adding) moveCaretToEnd(fieldRef.current);
  }, [adding]);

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
    onFinish();
    if (draft !== notes) onSave(draft);
    setDraft(null);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (plainTab(e)) {
      e.preventDefault();
      onTab(e.shiftKey);
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      // A blank note stays a field, so it has no Edit button to focus.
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
    <div data-notes="" className="flex items-start gap-2 pl-2 pr-1">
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
          className={cn(FIELD, "text-sm text-white/80", tooLong && "ring-1 ring-red-400/60")}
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

/** One draft line, normally at the end. Enter on an existing row positions
 * it just below that row, without committing a blank item to the server. */
function Checklist({
  items, target, addRef, onEdit, onNotes, onSelect, onExit,
}: {
  items: readonly ChecklistItem[];
  target: Destination;
  addRef: React.RefObject<HTMLInputElement | null>;
  onEdit: (op: DetailsOp) => void;
  onNotes: () => void;
  onSelect: () => void;
  onExit?: (text: string) => void;
}) {
  const selected = target.kind !== "expanded";
  const fields = useRef(new Map<string, HTMLTextAreaElement>());
  const focusNew = useRef(false);
  const [newText, setNewText] = useState("");
  const [after, setAfter] = useState<string>();
  const [lastTarget, setLastTarget] = useState<Destination | null>(null);
  const addCountId = useId();
  const full = items.length >= CHECKLIST_MAX_ITEMS;
  const sensors = useSensors(useSensor(PointerSensor, {activationConstraint: {distance: 5}}));

  if (target !== lastTarget) {
    setLastTarget(target);
    if (target.kind === "add") {
      setAfter(undefined);
      setNewText(target.text);
    }
  }

  useLayoutEffect(() => {
    if (target.kind === "add" || focusNew.current) {
      focusNew.current = false;
      moveCaretToEnd(addRef.current);
    }
  }, [target, addRef]);

  function focusField(id?: string) {
    moveCaretToEnd(id ? fields.current.get(id) : addRef.current);
  }

  function add(continueEditing = false) {
    const text = newText.trim();
    if (!text || text.length > CHECKLIST_ITEM_MAX_LENGTH || full) return;
    const itemId = generateId();
    onEdit({type:"add", itemId, text, after});
    setNewText("");
    setAfter(continueEditing && after ? itemId : undefined);
  }

  function handleAddKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (newText.trim()) add(true);
      else if (onExit) onExit("");
      else e.currentTarget.blur();
    } else if (plainTab(e) && e.shiftKey) {
      e.preventDefault();
      onNotes();
    }
  }

  const rows = items.map((item, index) => (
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
      onPrevious={() => index ? focusField(items[index - 1].id) : onNotes()}
      onNext={() => {
        if (full && index === items.length - 1) return false;
        if (full) focusField(items[index + 1].id);
        else {
          setAfter(index < items.length - 1 ? item.id : undefined);
          if (selected) focusField();
          else {
            focusNew.current = true;
            onSelect();
          }
        }
        return true;
      }}
      onRemoved={() => focusField(items[index - 1]?.id ?? items[index + 1]?.id)}
    />
  ));
  const index = items.findIndex(item => item.id === after);
  if (selected) rows.splice(index < 0 ? rows.length : index + 1, 0,
    <li key=":new" className="flex min-h-8 items-start gap-x-1 px-1 text-white/60">
      {full ? (
        <p className={cn(META, "flex-1 px-1 py-1")}>Checklist full: {CHECKLIST_MAX_ITEMS} subtasks</p>
      ) : (
        <>
          <button
            type="button"
            aria-label="Save subtask"
            disabled={!newText.trim() || newText.trim().length > CHECKLIST_ITEM_MAX_LENGTH}
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              add(true);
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
            onBlur={() => {
              add();
              setAfter(undefined);
            }}
            className={FIELD}
          />
          {newText.length >= ITEM_WARN_AT && (
            <LimitCount id={addCountId} length={newText.length} max={CHECKLIST_ITEM_MAX_LENGTH} />
          )}
        </>
      )}
    </li>
  );

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      onDragEnd={({active, over}) => {
        if (!over || active.id === over.id) return;
        const toIndex = items.findIndex(item => item.id === over.id);
        if (toIndex >= 0) onEdit({type:"move", itemId:String(active.id), toIndex});
      }}>
      <SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
        <ul aria-label="Subtasks">{rows}</ul>
      </SortableContext>
    </DndContext>
  );
}

interface SubtaskProps {
  item: ChecklistItem;
  index: number;
  count: number;
  register: (field: HTMLTextAreaElement | null) => void;
  onEdit: (op: DetailsOp) => void;
  onPrevious: () => void;
  onNext: () => boolean;
  /** Removed: focus a neighbour. */
  onRemoved: () => void;
}

function Subtask({ item, index, count, register, onEdit, onNext, onRemoved, onPrevious }: SubtaskProps) {
  const {attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging} =
    useSortable({id:item.id, disabled:count < 2});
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
    if (e.nativeEvent.isComposing) return;
    if (plainTab(e) && e.shiftKey) {
      e.preventDefault();
      onPrevious();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // The last subtask of a full checklist has no add field below: just leave, saving.
      if (!onNext()) e.currentTarget.blur();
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
    <li ref={setNodeRef} data-subtask=""
      style={{transform:DndCSS.Transform.toString(transform), transition}}
      className={cn("relative flex min-h-8 items-start gap-x-1 px-1 hover:bg-[#111] focus-within:bg-white/[0.02] @max-[336px]:pointer-coarse:flex-wrap", isDragging && "z-10 bg-[#222]")}>
      {count > 1 && (
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
          tabIndex={-1} aria-label={`Drag subtask ${index + 1}`}
          className={cn(CONTROL, "detail-reveal touch-none cursor-grab text-white/50 active:cursor-grabbing absolute -left-11 mouse:-left-5")}>
          <GripVertical className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.text}
        onClick={() => onEdit({ type: "toggle", itemId: item.id, done: !item.done })}
        className={cn(
          CONTROL, FOCUS_RING,
          item.done ? "text-primary" : "detail-reveal text-white/60 hover:text-white"
        )}
      >
        <Check className="size-3" />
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
      <RowActions className="text-white/60 @max-[336px]:pointer-coarse:w-full @max-[336px]:pointer-coarse:justify-end">
        <button type="button" disabled={index === 0} aria-label={`Move subtask ${index + 1} up`}
          title="Move up" className={cn(CONTROL, FOCUS_RING, "hover:text-white disabled:opacity-30")}
          onClick={() => move(index - 1)}>
          <ArrowUp className="size-3" />
        </button>
        <button type="button" disabled={index === count - 1} aria-label={`Move subtask ${index + 1} down`}
          title="Move down" className={cn(CONTROL, FOCUS_RING, "hover:text-white disabled:opacity-30")}
          onClick={() => move(index + 1)}>
          <ArrowDown className="size-3" />
        </button>
        <button type="button" aria-label={`Delete subtask ${index + 1}`} title="Delete subtask"
          className={cn(CONTROL, FOCUS_RING, "hover:text-red-400")}
          onClick={() => {
            onRemoved();
            remove();
          }}>
          <X className="size-3" />
        </button>
      </RowActions>
    </li>
  );
}
