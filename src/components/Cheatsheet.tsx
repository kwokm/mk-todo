"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, CircleHelp, GripVertical, StickyNote, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { priorities } from "@/lib/task-state";
import { priorityColors, SunsetStar } from "./TaskOptions";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 border-b border-white/10 pb-2 font-medium text-white">{title}</h3>
      {children}
    </section>
  );
}

function Row({ children, keys }: { children: ReactNode; keys: string[] }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3 py-1">
      <span>{children}</span>
      <span className="flex shrink-0 gap-1">
        {keys.map(key => (
          <kbd key={key} className="min-w-6 rounded border border-white/10 bg-white/5 px-1.5 text-center font-sans text-xs leading-5 text-white/90">
            {key}
          </kbd>
        ))}
      </span>
    </div>
  );
}

function Guide() {
  const apple = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = apple ? "⌘" : "Ctrl";
  return (
    <div className="grid gap-6 p-5 pt-4 text-sm leading-5 text-white/75 sm:grid-cols-2 sm:gap-x-8 sm:p-6 sm:pt-4">
      <Section title="Notes & subtasks">
        <p className="mb-2">
          Use <ChevronRight aria-label="the chevron" className="inline size-4" /> to expand or collapse a task. Click <StickyNote aria-label="the note icon" className="inline size-3.5" /> on the task to edit its notes.
        </p>
        <Row keys={["Tab"]}>Title → notes → Add subtask</Row>
        <Row keys={["Shift", "Tab"]}>Go back one field</Row>
        <Row keys={["Enter"]}>Insert the next subtask</Row>
        <Row keys={[apple ? "⌥" : "Alt", "↑ / ↓"]}>
          <span className="md:hidden">Hold and drag to reorder</span>
          <span className="hidden md:inline">Reorder or drag <GripVertical aria-label="the grip" className="inline size-4" /></span>
        </Row>
        <Row keys={["Esc"]}>Cancel the edit and close details</Row>
        <Row keys={[mod, "Enter"]}>Save a note</Row>
      </Section>

      <Section title="Priority & focus">
        <p className="mb-2">Type <span className="text-white">!</span> for options, as in <span className="text-white">Book flights <span style={{ color: priorityColors[2] }}>!2</span></span>. Shortcuts disappear on save. Select any checked option again to clear it. Type !0 to clear priority.</p>
        <div className="flex min-h-8 items-center justify-between">
          Pin one task to the top of its column
          <span className="text-purple-300">!now</span>
        </div>
        <div className="flex min-h-8 items-center justify-between">
          Pin one task below the current focus
          <span className="text-[#ff8788]">!next</span>
        </div>
        {priorities.map(({ level, label, shortcut }) => (
          <div className="flex min-h-8 items-center justify-between" key={level}>
            {label}
            <span className="inline-flex items-center gap-1" style={{ color: priorityColors[level] }}>
              {level === "fun" && <SunsetStar />}
              {shortcut}
            </span>
          </div>
        ))}
      </Section>

      <Section title="Find & move">
        <Row keys={["N"]}>New task for today</Row>
        <Row keys={[mod, "K"]}>Search tasks, lists, dates and notes</Row>
        <Row keys={[mod, "F"]}>Find in open daily notes</Row>
        <Row keys={[mod, "← / →"]}>Move a hovered task by a day</Row>
        <Row keys={[apple ? "⌥" : "Alt", "← / →"]}>Move a focused category</Row>
        <Row keys={["?"]}>Open this cheatsheet</Row>
        <p className="mt-2">Search for <span className="text-white">Dec 16</span> or <span className="text-white">12/16</span> to jump to a day, even when it’s empty.</p>
      </Section>

      <Section title="Scheduling">
        <Row keys={["@tom", "@tomo"]}>Tomorrow</Row>
        <Row keys={["@yday"]}>Yesterday</Row>
        <Row keys={["@fri", "@dec19", "@+3"]}>Move to a day</Row>
        <Row keys={["@7pm", "@16:00"]}>Time without an alert</Row>
        <Row keys={["@16", "@1630"]}>4 PM or 4:30 PM</Row>
        <Row keys={["@off"]}>Remove time</Row>
        <Row keys={["@"]}>Choose a list or day</Row>
      </Section>

      <Section title="Formatting">
        <Row keys={["# Heading"]}>Start a section</Row>
        <Row keys={["**bold**"]}><strong>Bold</strong></Row>
        <Row keys={["*italic*"]}><em>Italic</em></Row>
        <Row keys={["~~done~~"]}><s>Strikethrough</s></Row>
        <Row keys={["`code`"]}>Inline code</Row>
        <Row keys={["[title](url)"]}>Link</Row>
      </Section>
    </div>
  );
}

export function Cheatsheet() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function showHelp(event: KeyboardEvent) {
      if (event.key !== "?" || event.defaultPrevented || event.isComposing ||
          event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable || target.closest('input, textarea, [role="textbox"], [role="dialog"], [role="menu"]')
      )) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", showHelp);
    return () => window.removeEventListener("keydown", showHelp);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" className="size-11 text-white/60 hover:text-white"
          aria-label="Cheatsheet" title="Cheatsheet (?)" aria-keyshortcuts="?">
          <CircleHelp className="size-4" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          onKeyDown={event => event.stopPropagation()}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(46rem,calc(100vw-1.5rem))] -translate-1/2 flex-col overflow-hidden rounded-xl border border-white/15 bg-[#141414] shadow-2xl"
        >
          <div className="flex shrink-0 items-center justify-between pt-2 pr-2 pl-5 sm:pl-6">
            <Dialog.Title className="text-lg font-medium text-white">Cheatsheet</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close cheatsheet" className="size-11 text-white/65 hover:text-white">
                <X className="size-4" />
              </Button>
            </Dialog.Close>
          </div>
          <div tabIndex={0} role="region" aria-label="Task shortcuts"
            className="overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-400">
            <Guide />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
