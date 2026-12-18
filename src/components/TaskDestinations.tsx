"use client";

import { createContext, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { listsQuery } from "@/hooks/useTabs";
import { listSlug, scheduleCommand, type ListTarget } from "@/lib/schedule";
import type { Tab } from "@/lib/types";

export const ListTargets = createContext<ListTarget[]>([]);
export const OpenDailyNote = createContext<((date: string) => void) | null>(null);

export function TaskDestinations({ tabs, children }: { tabs: Tab[]; children: ReactNode }) {
  const results = useQueries({ queries: tabs.map(tab => listsQuery(tab.id)) });
  const all = results.flatMap((result, i) => (result.data ?? []).map(list => ({
    name: list.name, destination: `list:${tabs[i].id}:${list.id}`,
  })));
  // Never offer a shortcut that resolves to a date, time, or another list.
  const today = new Date();
  const targets = all.filter(item => {
    const slug = listSlug(item.name);
    return slug && !scheduleCommand("@" + slug, today, []) &&
      all.filter(l => listSlug(l.name) === slug).length === 1;
  });
  return <ListTargets.Provider value={targets}>{children}</ListTargets.Provider>;
}
