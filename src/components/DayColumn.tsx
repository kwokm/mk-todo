"use client";

import type { TaskChanges, Todo } from "@/lib/types";
import { getDayLabel, getDateLabel, isToday, formatDateKey, cn } from "@/lib/utils";
import { NotebookColumn } from "@/components/NotebookColumn";
import { RolloverPill } from "@/components/RolloverPill";

interface DayColumnProps {
  date: Date;
  todos: Todo[];
  containerId: string;
  onCreateTodo: (text: string, tempId?: string) => Promise<Todo>;
  onUpdateTodo: (id: string, updates: TaskChanges) => void;
  onDeleteTodo: (id: string) => void;
}

export function DayColumn({
  date,
  todos,
  containerId,
  onCreateTodo,
  onUpdateTodo,
  onDeleteTodo,
}: DayColumnProps) {
  const today = isToday(date);

  const header = (
    <div className="shrink-0 px-5 pt-4 pb-3">
      <p className="text-[10px] uppercase leading-tight tracking-wider text-muted-foreground">
        {getDateLabel(date)}
      </p>
      <p
        className={cn(
          "font-heading text-2xl font-bold uppercase leading-tight",
          today ? "text-[#9333ea]" : "text-white"
        )}
      >
        {getDayLabel(date)}
      </p>
      {today && <RolloverPill todayKey={formatDateKey(date)} />}
    </div>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <NotebookColumn
        header={header}
        todos={todos}
        containerId={containerId}
        notebookClassName="flex-1 overflow-y-auto overflow-x-hidden scrollbar-fade"
        onCreateTodo={onCreateTodo}
        onUpdateTodo={onUpdateTodo}
        onDeleteTodo={onDeleteTodo}
      />
    </div>
  );
}
