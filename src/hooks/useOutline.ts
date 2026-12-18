"use client";

import { createContext, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { editWhileCreating, type UpdateDetailsArgs } from "./useUpdateDetails";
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
  const client = useQueryClient();
  const creating = useRef(new Map<string, Promise<Todo>>());
  const [keys, setKeys] = useState(new Map<string, string>());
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

  function startDetails(tempId: string, saved: Promise<Todo>, target: Destination) {
    creating.current.set(tempId, saved);
    openDetails(tempId, target);
    void saved.then(task => {
      // Preserve the inputs, selection and focus across the id change.
      setKeys(old => new Map(old).set(task.id, tempId));
    }, () => {
      creating.current.delete(tempId);
      if (pending.current?.id === tempId) pending.current = null;
    });
  }

  // The promise can settle before React commits the new id. Until then,
  // events from the old editor still have to go through the save queue.
  useLayoutEffect(() => {
    for (const [id, tempId] of keys) {
      if (editors.current.has(id)) creating.current.delete(tempId);
    }
  }, [keys]);

  function queueEdit(id: string, args: UpdateDetailsArgs) {
    const saved = creating.current.get(id);
    if (!saved) return false;
    editWhileCreating(client, id, saved, args);
    return true;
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

  return { register, startDetails, queueEdit, keys, addUnder, newLine };
}
