"use client";

import { ArrowDown } from "lucide-react";
import { toast } from "sonner";
import { useRolloverCandidates, useSweepRollover } from "@/hooks/useTodos";

/**
 * Soft rollover: shown under today's heading when past days (14-day
 * lookback) hold unfinished todos. One click sweeps them to today.
 */
export function RolloverPill({ todayKey }: { todayKey: string }) {
  const { data } = useRolloverCandidates(todayKey);
  const sweep = useSweepRollover();

  const todos = data?.todos ?? [];
  if (!todos.length) return null;

  return (
    <button
      type="button"
      disabled={sweep.isPending}
      onClick={() =>
        sweep.mutate(
          { todos, toSource: `day:${todayKey}` },
          {
            onSuccess: (result) =>
              toast.success(
                `Moved ${result.moved} unfinished ${result.moved === 1 ? "todo" : "todos"} to today`
              ),
          }
        )
      }
      className="mt-1 flex items-center gap-1 rounded-sm px-1 py-0.5 text-[11px] tracking-wide text-white/40 transition-colors duration-150 hover:bg-white/5 hover:text-white disabled:opacity-40"
      aria-label={`Move ${todos.length} unfinished todos from earlier days to today`}
    >
      <ArrowDown className="size-3" />
      {todos.length} unfinished from earlier
    </button>
  );
}
