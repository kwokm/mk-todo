"use client";

import { useState, type ReactNode } from "react";
import { closestCenter, DndContext } from "@dnd-kit/core";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { arrayMove, horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRowDragSensors } from "@/hooks/useRowDragSensors";
import type { Tab } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialogRoot,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

interface TabBarProps {
  tabs: Tab[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onReorderTabs: (tabIds: string[]) => void;
  onCreateTab: () => void;
  onUpdateTab: (id: string, name: string) => void;
  onDeleteTab: (id: string) => void;
  /** Rendered at the right end of the bar (e.g. list scroll controls). */
  actions?: ReactNode;
}

const focusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400";

function SortableTab({ tab, active, onSelect, onRename, onDelete, onMove }: {
  tab: Tab;
  active: boolean;
  onSelect: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onMove: (offset: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id: tab.id, disabled: draft !== null });

  return (
    <div ref={setNodeRef} data-category={tab.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "group/tab relative flex shrink-0 items-center motion-reduce:transition-none!",
        active && "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#9333ea]",
        isDragging && "z-10 rounded-sm bg-[#242424] shadow-md",
      )}>
      {draft !== null ? (
        <input autoFocus aria-label="Rename tab" value={draft} onFocus={e => e.currentTarget.select()}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setDraft(null);
          }}
          onBlur={() => {
            if (draft.trim() && draft.trim() !== tab.name) onRename(draft.trim());
            setDraft(null);
          }}
          className={cn("h-11 mouse:h-9 w-28 bg-transparent px-2 text-center text-xs font-medium uppercase tracking-wide text-white", focusRing)}
        />
      ) : (
        <button type="button" ref={setActivatorNodeRef} {...listeners}
          aria-current={active || undefined}
          aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
          onClick={onSelect}
          onDoubleClick={() => setDraft(tab.name)}
          onKeyDown={e => {
            if (!e.altKey || e.metaKey || e.ctrlKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
            e.preventDefault();
            const button = e.currentTarget;
            onMove(e.key === "ArrowLeft" ? -1 : 1);
            requestAnimationFrame(() => {
              button.focus({ preventScroll: true });
              button.scrollIntoView?.({ inline: "nearest", block: "nearest" });
            });
          }}
          className={cn(
            "min-h-11 mouse:min-h-9 min-w-11 touch-manipulation select-none px-1 mouse:px-3 text-xs font-medium uppercase tracking-wide [-webkit-touch-callout:none] motion-safe:transition-colors active:cursor-grabbing",
            focusRing, active || isDragging ? "text-white" : "text-muted-foreground hover:text-white",
          )}>
          {tab.name}
        </button>
      )}
      <button type="button" onClick={onDelete} aria-label={`Delete ${tab.name} tab`}
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-sm text-white/55 hover:text-red-400 mouse:mr-1 mouse:size-4 mouse:text-transparent mouse:group-hover/tab:text-white/60 mouse:focus-visible:text-white",
          focusRing,
        )}>
        <X className="size-2.5" />
      </button>
    </div>
  );
}

export function TabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onReorderTabs,
  onCreateTab,
  onUpdateTab,
  onDeleteTab,
  actions,
}: TabBarProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const tabToDelete = tabs.find(t => t.id === confirmDeleteId);
  const sensors = useRowDragSensors();
  const ids = tabs.map(tab => tab.id);
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    onReorderTabs(arrayMove(ids, from, to));
  }

  return (
    <>
      <div className="flex shrink-0 items-center mouse:gap-1 overflow-x-auto bg-[#0a0a0a] px-2 mouse:px-3 scrollbar-none">
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToHorizontalAxis]}
          onDragEnd={({ active, over }) => {
            if (over) move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
          }}>
          <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
            {tabs.map((tab, index) => (
              <SortableTab key={tab.id} tab={tab} active={tab.id === activeTabId}
                onSelect={() => onSelectTab(tab.id)}
                onRename={name => onUpdateTab(tab.id, name)}
                onDelete={() => setConfirmDeleteId(tab.id)}
                onMove={offset => move(index, index + offset)}
              />
            ))}
          </SortableContext>
        </DndContext>

        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onCreateTab}
          className="size-11 shrink-0 text-muted-foreground hover:text-white mouse:size-6"
          aria-label="Add tab"
        >
          <Plus className="size-3.5" />
        </Button>

        {actions && (
          <div className="ml-auto flex shrink-0 items-center pl-2 pr-1">
            {actions}
          </div>
        )}
      </div>

      <AlertDialogRoot
        open={!!confirmDeleteId}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete tab</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &ldquo;{tabToDelete?.name}&rdquo;? All lists and todos in this tab will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                if (confirmDeleteId) onDeleteTab(confirmDeleteId);
                setConfirmDeleteId(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialogRoot>
    </>
  );
}
