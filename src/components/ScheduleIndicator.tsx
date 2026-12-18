"use client";

import { useState } from "react";
import { Button } from "./ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { timeLabel } from "@/lib/schedule";
import type { TaskChanges, Todo } from "@/lib/types";

export function ScheduleIndicator({ todo, change }: { todo: Todo; change: (patch: TaskChanges) => void }) {
  const [open, setOpen] = useState(false);
  if (!todo.time) return null;
  const label = timeLabel(todo.time);
  function save(patch: TaskChanges) {
    setOpen(false);
    change(patch);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} title={label} disabled={todo.id.startsWith("temp-")}
          className="rule-control flex items-center gap-1 rounded-sm whitespace-nowrap text-sky-200 tabular-nums hover:text-white focus-visible:outline-2 focus-visible:outline-purple-400">
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Schedule" className="w-56 border-white/15 bg-[#101010] p-2 text-sm text-white"
        onKeyDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
        <form className="flex items-center gap-1" onSubmit={e => {
          e.preventDefault();
          const time = new FormData(e.currentTarget).get("time");
          if (time) save({ time: String(time) });
        }}>
          <input aria-label="Time" name="time" type="time" required defaultValue={todo.time}
            className="h-11 min-w-0 flex-1 rounded bg-white/5 px-2 [color-scheme:dark] focus-visible:outline-purple-400" />
          <Button className="h-11" variant="ghost">Set</Button>
        </form>
        <Button variant="ghost" className="h-11 w-full justify-start" onClick={() => save({time:null})}>Remove time</Button>
      </PopoverContent>
    </Popover>
  );
}
