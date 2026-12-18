"use client";
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listsQuery } from "@/hooks/useTabs";
import { useCreateTodo, useDeleteTodo } from "@/hooks/useTodos";
import { formatDateKey, addDays } from "@/lib/utils";
import type { Tab } from "@/lib/types";

export type Target =
  | { type: "day"; date: string }
  | { type: "list"; tabId: string; listId: string };
export function TaskFromNote({
  text,
  noteDate,
  tabs,
  close,
  show,
}: {
  text: string;
  noteDate: string;
  tabs: Tab[];
  close: () => void;
  show: (source: Target) => void;
}) {
  const [destination, setDestination] = useState("today");
  const [date, setDate] = useState(formatDateKey(new Date()));
  const lists = useQueries({ queries: tabs.map((t) => listsQuery(t.id)) });
  const create = useCreateTodo(),
    remove = useDeleteTodo();
  const [title, setTitle] = useState(() =>
    text
      .replace(/^#{1,6} |^[-*] (?:\[[ xX]\] )?|^> /gm, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/(\*\*|__|~~|==|\*|_|`)(.+?)\1/g, "$2")
      .replace(/\s+/g, " ")
      .trim(),
  );
  const invalid = !title.trim() || title.length > 500;
  function submit() {
    const [, tabId, listId] = destination.split(":");
    const source: Target = tabId
      ? { type: "list", tabId, listId }
      : {
          type: "day",
          date:
            destination === "date"
              ? date
              : formatDateKey(
                  addDays(new Date(), destination === "today" ? 0 : 1),
                ),
        };
    const key = source.type === "day" ? "day:" + source.date : destination;
    create.mutate(
      { text: title.trim(), source, noteDate },
      {
        onSuccess: (t) => {
          close();
          const actual = t.destination ?? key;
          const [, tabId, listId] = actual.split(":");
          show(actual.startsWith("day:") ? {type:"day",date:actual.slice(4)} : {type:"list",tabId,listId});
          toast.success("Task created", {
            action: {
              label: "Undo",
              onClick: () => remove.mutate({ id: t.id, source: actual }),
            },
          });
        },
      },
    );
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value && !create.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed z-50 left-1/2 top-[15dvh] -translate-x-1/2 w-[min(420px,95vw)] rounded-xl bg-[#1c1b20] p-5 border border-white/20"
        >
          <Dialog.Title className="text-base font-semibold">
            Create task
          </Dialog.Title>
          <form
            className="mt-4 grid gap-4 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (!invalid) submit();
            }}
          >
            <label>
              Task
              <Input
                className="mt-1 h-11"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
            {title.length > 500 && (
              <p role="alert">Shorten the task to 500 characters.</p>
            )}
            <label>
              Add to
              <select
                className="block w-full h-11 px-2 mt-1 bg-black/30 border border-white/20 rounded-md"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              >
                <option value="today">Today</option>
                <option value="tomorrow">Tomorrow</option>
                <option value="date">Other date</option>
                {tabs.map((t, i) => (
                  <optgroup key={t.id} label={t.name}>
                    {lists[i]?.data?.map((l) => (
                      <option key={l.id} value={"list:" + t.id + ":" + l.id}>
                        {l.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {destination === "date" && (
              <label>
                Date
                <Input
                  className="h-11"
                  required
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                className="h-11"
                variant="ghost"
                onClick={close}
                disabled={create.isPending}
              >
                Cancel
              </Button>
              <Button className="h-11" disabled={invalid || create.isPending}>
                {create.isPending ? "Creating…" : "Create task"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
