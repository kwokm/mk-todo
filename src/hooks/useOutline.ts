"use client";

import { createContext, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CHECKLIST_ITEM_MAX_LENGTH, CHECKLIST_MAX_ITEMS, hasDetails } from "@/lib/details";
import { parseTitle } from "@/lib/task-state";
import type { ChecklistItem, Todo } from "@/lib/types";
import { invalidateTodos, sourceToQueryKey } from "./useTodos";
import { hasPendingDetails } from "./useUpdateDetails";

export type Destination =
  | { kind: "title" }
  | { kind: "note" }
  | { kind: "add"; text: string }
  | { kind: "item"; id: string };

export const OutlineContext = createContext<ReturnType<typeof useOutline> | null>(null);

export function useOutline(source: string, rows: Todo[], newLine: (text: string) => void) {
  const client = useQueryClient();
  const editors = useRef(new Map<string, (target: Destination) => void>());
  const [request, setRequest] = useState<{id: string; target: Destination} | null>(null);
  const busy = useRef(false);
  const [moving, setMoving] = useState<string | null>(null);

  // A just-created or promoted row only has an editor after the cache refresh.
  useLayoutEffect(() => {
    if (!request) return;
    const open = editors.current.get(request.id);
    if (!open) return;
    open(request.target);
    setRequest(null);
  }, [rows, request]);

  function parentOf(id?: string) {
    const index = id ? rows.findIndex(t => t.id === id) : rows.length;
    const parent = rows[index - 1];
    return parent && !parent.text.startsWith("# ") ? parent : undefined;
  }

  function addUnder(parent: Todo, text: string) {
    if (text.length > CHECKLIST_ITEM_MAX_LENGTH || (parent.checklist?.length ?? 0) >= CHECKLIST_MAX_ITEMS) {
      toast.error("Subtasks allow 200 characters and 50 items per task");
      return false;
    }
    if (parent.id.startsWith("temp-")) return false;
    setRequest({id:parent.id, target:{kind:"add",text}});
    return true;
  }

  async function move(action: "indent" | "promote", parent: Todo, id: string, originalText: string, text: string) {
    if (busy.current) return;
    if (hasPendingDetails(client, parent.id) || hasPendingDetails(client, id) || parent.id.startsWith("temp-")) {
      toast.info("Finish saving before moving this task");
      return;
    }
    if (!text.trim() || text.length > CHECKLIST_ITEM_MAX_LENGTH || text.trim().startsWith("# ")) {
      toast.error("Use a plain title of 1–200 characters");
      return;
    }
    busy.current = true;
    setMoving(action === "indent" ? id : parent.id);
    const queryKey = sourceToQueryKey(source);
    let destination: { id: string; target: Destination } | undefined;
    try {
      const res = await fetch("/api/todos/outline", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, source, parentId:parent.id, id, originalText, text }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Could not move task");
        return;
      }
      destination = action === "indent"
        ? { id: parent.id, target: { kind: "item", id } }
        : { id: data.taskId, target: { kind: "title" } };
    } catch {
      toast.error("Check the task before trying the move again");
    } finally {
      await invalidateTodos(client, queryKey);
      if (destination) setRequest(destination);
      busy.current = false;
      setMoving(null);
    }
  }

  function indent(todo: Todo, text: string) {
    const parent = parentOf(todo.id);
    if (!parent) return;
    const parsed = parseTitle(text);
    if (hasDetails(todo) || todo.priority || todo.focused || parsed.priority || parsed.focused) {
      toast.info("Only tasks without details, priority or focus can be indented");
      return;
    }
    return move("indent", parent, todo.id, todo.text, parsed.text);
  }

  function promote(parent: Todo, item: ChecklistItem, text: string) {
    return move("promote", parent, item.id, item.text, text);
  }

  return {editors, setRequest, parentOf, addUnder, moving, indent, promote, newLine};
}
