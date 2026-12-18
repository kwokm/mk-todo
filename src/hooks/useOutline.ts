"use client";

import { createContext, useCallback, useRef } from "react";
import { toast } from "sonner";
import { CHECKLIST_ITEM_MAX_LENGTH, CHECKLIST_MAX_ITEMS } from "@/lib/details";
import type { Todo } from "@/lib/types";

export type Destination =
  | { kind: "expanded" }
  | { kind: "selected" }
  | { kind: "note" }
  | { kind: "add"; text: string };

export const OutlineContext = createContext<ReturnType<typeof useOutline> | null>(null);

export function useOutline(newLine: (text: string) => void) {
  const editors = useRef(new Map<string, (target: Destination) => void>());
  const pending = useRef<{ id: string; target: Destination } | null>(null);

  // A save can resolve one render before its permanent row mounts.
  const register = useCallback((id: string, open: (target: Destination) => void) => {
    editors.current.set(id, open);
    if (pending.current?.id === id) {
      open(pending.current.target);
      pending.current = null;
    }
    return () => { editors.current.delete(id); };
  }, []);

  function openDetails(id: string, target: Destination) {
    const open = editors.current.get(id);
    pending.current = open ? null : { id, target };
    open?.(target);
  }

  function addUnder(parent: Todo, text: string) {
    if (text.length > CHECKLIST_ITEM_MAX_LENGTH || (parent.checklist?.length ?? 0) >= CHECKLIST_MAX_ITEMS) {
      toast.error("Subtasks allow 200 characters and 50 items per task");
      return false;
    }
    if (parent.id.startsWith("temp-") || parent.text.startsWith("# ")) return false;
    openDetails(parent.id, { kind: "add", text });
    return true;
  }

  return { register, openDetails, addUnder, newLine };
}
