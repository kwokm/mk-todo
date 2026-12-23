"use client";

import { isEditingTask } from "@/lib/task-draft";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

export function useAgentUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    const controller = new AbortController();
    let previous: string | undefined;
    let busy = false;
    let pending = false;
    function apply() {
      if (!pending || document.hidden || client.isMutating() || isEditingTask()) return;
      pending = false;
      for (const name of ["tabs", "dayTodos", "listTodos", "search", "rollover", "daily-notes"]) {
        void client.invalidateQueries({ queryKey: [name] });
      }
      window.dispatchEvent(new Event("mk:agent-update"));
    }
    async function check() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const response = await fetch("/api/changes", { signal: controller.signal, cache:"no-store" });
        if (!response.ok) return;
        const { version } = await response.json();
        if (previous !== undefined && previous !== version) pending = true;
        previous = version;
        apply();
      } catch {
        // Offline tabs retry on the next tick or when brought forward.
      } finally {
        busy = false;
      }
    }
    void check();
    const timer = setInterval(check, 10000);
    document.addEventListener("visibilitychange", check);
    document.addEventListener("focusin", apply);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      document.removeEventListener("focusin", apply);
    };
  }, [client]);
}
