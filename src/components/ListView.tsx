"use client";

import type { RefObject } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { ListColumn } from "@/components/ListColumn";
import { useLists, useCreateList, useUpdateList, useDeleteList, useReorderLists } from "@/hooks/useTabs";
import {
  useListTodos,
  useCreateTodo,
  useUpdateTodo,
  useDeleteTodo,
} from "@/hooks/useTodos";
import type { TodoList } from "@/lib/types";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

function ListColumnContainer({
  list,
  emptyLines,
  onUpdateListName,
  onDeleteList,
  onMoveList,
  isFirst,
  isLast,
}: {
  list: TodoList;
  emptyLines?: number;
  onUpdateListName: (name: string) => void;
  onDeleteList: () => void;
  onMoveList: (direction: -1 | 1) => void;
  isFirst: boolean;
  isLast: boolean;
}) {
  const { data, isLoading, isError } = useListTodos(list.tabId, list.id);
  const todos = data?.todos ?? [];
  const createTodo = useCreateTodo();
  const updateTodo = useUpdateTodo();
  const deleteTodo = useDeleteTodo();

  if (isLoading) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="shrink-0 px-5 pt-4 pb-3">
          <div className="h-5 w-32 animate-pulse rounded bg-white/10" />
        </div>
        <div className="notebook-lines flex-1 px-2 pt-1">
          {[1, 2].map((i) => (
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
    <ListColumn
      list={list}
      todos={todos}
      containerId={`list:${list.tabId}:${list.id}`}
      emptyLines={emptyLines}
      onCreateTodo={(text, tempId, options) =>
        createTodo.mutateAsync({
          text, tempId, options,
          source: { type: "list", tabId: list.tabId, listId: list.id },
        })
      }
      onUpdateTodo={(id, updates) => updateTodo.mutate({ id, source: `list:${list.tabId}:${list.id}`, ...updates })}
      onDeleteTodo={(id) =>
        deleteTodo.mutate({ id, source: `list:${list.tabId}:${list.id}` })
      }
      onUpdateListName={onUpdateListName}
      onDeleteList={onDeleteList}
      onMoveList={onMoveList}
      isFirst={isFirst}
      isLast={isLast}
    />
  );
}

/**
 * Chevron controls for paging the list row horizontally — mirrors the
 * TopBar's day-navigation anatomy. Rendered in the TabBar's actions slot;
 * `targetRef` points at ListView's scroll container.
 */
export function ListScrollControls({
  targetRef,
}: {
  targetRef: RefObject<HTMLDivElement | null>;
}) {
  function scrollByColumns(count: number) {
    const el = targetRef.current;
    if (!el) return;
    const first = el.firstElementChild as HTMLElement | null;
    const column = first ? first.offsetWidth + 16 : el.clientWidth / 5;
    el.scrollBy({ left: column * count, behavior: "smooth" });
  }

  function scrollByPage(direction: 1 | -1) {
    const el = targetRef.current;
    if (!el) return;
    const first = el.firstElementChild as HTMLElement | null;
    const column = first ? first.offsetWidth + 16 : el.clientWidth / 5;
    const visible = Math.max(1, Math.round(el.clientWidth / column));
    scrollByColumns(visible * direction);
  }

  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => scrollByPage(-1)}
        className="text-white/50 hover:text-white"
        aria-label="Previous lists page"
      >
        <ChevronsLeft className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => scrollByColumns(-1)}
        className="text-white/50 hover:text-white"
        aria-label="Previous list"
      >
        <ChevronLeft className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => scrollByColumns(1)}
        className="text-white/50 hover:text-white"
        aria-label="Next list"
      >
        <ChevronRight className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => scrollByPage(1)}
        className="text-white/50 hover:text-white"
        aria-label="Next lists page"
      >
        <ChevronsRight className="size-4" />
      </Button>
    </div>
  );
}

interface ListViewProps {
  activeTabId: string;
  /** "stacked" — vertical (mobile bottom sheet); "columns" — horizontal row. */
  variant: "stacked" | "columns";
  scrollRef?: RefObject<HTMLDivElement | null>;
}

export function ListView({ activeTabId, variant, scrollRef }: ListViewProps) {
  const { data: lists = [], isLoading, isError } = useLists(activeTabId);
  const createList = useCreateList();
  const updateList = useUpdateList();
  const deleteList = useDeleteList();
  const reorderLists = useReorderLists();

  function handleMoveList(index: number, direction: -1 | 1) {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= lists.length) return;
    const reordered = [...lists];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(newIndex, 0, moved);
    reorderLists.mutate({
      tabId: activeTabId,
      listIds: reordered.map((l) => l.id),
    });
  }

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-4 w-24 animate-pulse rounded bg-white/5" />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-xs text-red-400/70">Failed to load lists</p>
      </div>
    );
  }

  const addListButton = (
    <Button
      variant="ghost"
      size="icon-xs"
      onClick={() => createList.mutate({ tabId: activeTabId, name: "New List" })}
      className="shrink-0 text-muted-foreground hover:text-white"
      aria-label="Add list"
    >
      <Plus className="size-3.5" />
    </Button>
  );

  if (lists.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
        <p>No lists yet</p>
        {addListButton}
      </div>
    );
  }

  if (variant === "stacked") {
    return (
      <div key={activeTabId} className="animate-fade-in h-full">
        <div className="flex flex-col gap-4 overflow-y-auto px-2">
          {lists.map((list, index) => (
            <div key={list.id}>
              <ListColumnContainer
                list={list}
                emptyLines={1}
                onUpdateListName={(name) =>
                  updateList.mutate({ tabId: activeTabId, listId: list.id, name })
                }
                onDeleteList={() =>
                  deleteList.mutate({ tabId: activeTabId, listId: list.id })
                }
                onMoveList={(dir) => handleMoveList(index, dir)}
                isFirst={index === 0}
                isLast={index === lists.length - 1}
              />
            </div>
          ))}
          <div className="flex justify-center py-2">
            {addListButton}
          </div>
        </div>
      </div>
    );
  }

  // Columns: horizontal row fixed to the calendar's rhythm
  // (3 visible on tablet, 5 on desktop), extras scroll.
  return (
    <div key={activeTabId} className="animate-fade-in h-full">
      <div
        ref={scrollRef}
        className="flex h-full gap-4 overflow-x-auto scrollbar-fade px-2"
      >
        {lists.map((list, index) => (
          <div
            key={list.id}
            className="flex h-full w-full shrink-0 flex-col @min-[500px]:w-[calc((100%-1rem)/2)] @min-[768px]:w-[calc((100%-2rem)/3)] @min-[1024px]:w-[calc((100%-4rem)/5)]"
          >
            <ListColumnContainer
              list={list}
              onUpdateListName={(name) =>
                updateList.mutate({ tabId: activeTabId, listId: list.id, name })
              }
              onDeleteList={() =>
                deleteList.mutate({ tabId: activeTabId, listId: list.id })
              }
              onMoveList={(dir) => handleMoveList(index, dir)}
              isFirst={index === 0}
              isLast={index === lists.length - 1}
            />
          </div>
        ))}
        <div className="flex shrink-0 items-start pt-5">
          {addListButton}
        </div>
      </div>
    </div>
  );
}
