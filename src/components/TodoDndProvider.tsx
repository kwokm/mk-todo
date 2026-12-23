"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useQueryClient } from "@tanstack/react-query";
import type { Todo, DayTodosResponse, ListTodosResponse } from "@/lib/types";
import {
  sourceToQueryKey,
  useMoveTodo,
  useReorderTodo,
} from "@/hooks/useTodos";
import { TodoItem } from "@/components/TodoItem";

/**
 * Shared drag context for every todo column it wraps. A todo dragged within
 * its column reorders it; a todo dropped on another column moves it there,
 * inserted at the drop position.
 */
export function TodoDndProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const moveTodo = useMoveTodo();
  const reorderTodo = useReorderTodo();
  const [activeTodo, setActiveTodo] = useState<Todo | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveTodo((event.active.data.current?.todo as Todo) ?? null);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveTodo(null);
    const { active, over } = event;
    if (!over) return;
    // A just-created todo keeps its temp id until the server responds;
    // sending that id to move/reorder would write a ghost member to Redis.
    if (String(active.id).startsWith("temp-")) return;

    const fromSource = active.data.current?.source as string | undefined;
    if (!fromSource) return;

    const overData = over.data.current;
    const toSource = (overData?.source as string | undefined) ?? String(over.id);

    if (toSource === fromSource) {
      if (active.id === over.id) return;
      const snapshot = queryClient.getQueryData<
        DayTodosResponse | ListTodosResponse
      >(sourceToQueryKey(fromSource));
      const todos = snapshot?.todos ?? [];
      const oldIndex = todos.findIndex((t) => t.id === active.id);
      const newIndex = todos.findIndex((t) => t.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return;
      // Pinned rows may actually belong under a different heading.
      if ([todos[oldIndex], todos[newIndex]].some(t => t.focused || t.next)) return;

      const todoIds = arrayMove(todos, oldIndex, newIndex).map((t) => t.id);
      if (todoIds.some((id) => id.startsWith("temp-"))) return;

      reorderTodo.mutate({ source: fromSource, todoIds });
    } else {
      // The rendered positions include priority sorting and both pins.
      // Resolve the drop against the manual sequence used by Redis.
      const target = queryClient.getQueryData<DayTodosResponse | ListTodosResponse>(
        sourceToQueryKey(toSource)
      );
      const overIndex = target?.todos.findIndex((t) => t.id === over.id) ?? -1;
      moveTodo.mutate({
        todoId: String(active.id),
        fromSource,
        toSource,
        toIndex: (overData?.todo?.focused || overData?.todo?.next) ? 0 : overIndex >= 0 ? overIndex : undefined,
      });
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveTodo(null)}
    >
      {children}
      {typeof document !== "undefined" &&
        createPortal(
          <DragOverlay>
            {activeTodo && (
              <div className="cursor-grabbing rounded-sm bg-[#1a1a1a] opacity-95 shadow-lg shadow-black/50 ring-1 ring-[#9333ea]/40">
                <TodoItem
                  todo={activeTodo}
                  onUpdate={() => {}}
                  onDelete={() => {}}
                />
              </div>
            )}
          </DragOverlay>,
          document.body
        )}
    </DndContext>
  );
}
