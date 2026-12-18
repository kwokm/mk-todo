"use client";

import { useState, useCallback } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { TodoItem } from "./TodoItem";
import { priorityColors } from "./TaskOptions";
import type { TaskChanges, Todo } from "@/lib/types";
import { cn } from "@/lib/utils";

interface SortableTodoItemProps {
  todo: Todo;
  source: string;
  onUpdate: (id: string, updates: TaskChanges) => void;
  onDelete: (id: string) => void;
}

export function SortableTodoItem({ todo, source, onUpdate, onDelete }: SortableTodoItemProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [animated, setAnimated] = useState(false);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: todo.id, data: { source, todo } });

  // While dragging, the DragOverlay is the moving visual — the original row
  // stays in place as a ghost, so skip the pointer-follow transform.
  const style: React.CSSProperties & { "--priority-color"?: string } = {
    "--priority-color": todo.priority ? priorityColors[todo.priority] : undefined,
    transform: isDragging ? undefined : CSS.Transform.toString(transform),
    transition,
    touchAction: "manipulation",
  };

  const handleDelete = useCallback((id: string) => {
    setIsDeleting(true);
    setTimeout(() => onDelete(id), 200);
  }, [onDelete]);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        todo.priority && "priority-rule",
        !animated && "animate-fade-slide-in",
        isDeleting && "animate-collapse-out",
        isDragging && "opacity-30",
      )}
      onAnimationEnd={(e) => {
        if (e.animationName === "fadeSlideIn") {
          setAnimated(true);
        }
      }}
      {...attributes}
      {...listeners}
    >
      <TodoItem
        todo={todo}
        source={source}
        onUpdate={onUpdate}
        onDelete={handleDelete}
      />
    </div>
  );
}
