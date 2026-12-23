import { scheduleCommand, type ListTarget } from "./schedule";
import type { Priority, TaskChanges, Todo } from "./types";

export const priorities = [
  { level: 1, label: "Urgent", shortcut: "!1" },
  { level: 2, label: "High", shortcut: "!2" },
  { level: "fun", label: "Personal enrichment", shortcut: "!fun" },
  { level: 3, label: "Medium", shortcut: "!3" },
  { level: 4, label: "Low", shortcut: "!4" },
  { level: 5, label: "Lowest", shortcut: "!5" },
] as const;

const ranks = new Map<Priority, number>(priorities.map(({level}, index) => [level, index]));
function rank(priority: Todo["priority"]) {
  return priority == null ? priorities.length : ranks.get(priority) ?? priorities.length;
}

// Standalone markers only. Skip inline code and Markdown links entirely.
export function parseTitle(value: string, today = new Date(), lists: ListTarget[] = []): TaskChanges & { text: string } {
  const title = value.trim();
  if (title.startsWith("# ")) return { text: title };
  const changes: TaskChanges = {};
  const text = title.replace(
    /`[^`]*`|\[[^\]]*\]\([^)]*\)|(?:^|\s)(!\w+|@\S+)(?=\s|$)/g,
    (match, marker?: string) => {
      if (!marker) return match;
      if (marker.startsWith("!")) {
        const shortcut = marker.toLowerCase();
        if (shortcut === "!now" || shortcut === "!next") {
          delete changes.focused;
          delete changes.next;
          changes[shortcut === "!now" ? "focused" : "next"] = true;
        } else if (shortcut === "!0") changes.priority = null;
        else {
          const priority = priorities.find(p => p.shortcut === shortcut);
          if (!priority) return match;
          changes.priority = priority.level;
        }
      } else {
        const command = scheduleCommand(marker, today, lists);
        if (!command) return match;
        Object.assign(changes, command);
      }
      return "";
    }
  ).trim();
  return { text, ...changes };
}

// A picker selection takes precedence over typed shortcuts and existing pins.
export function applyOptions<T extends TaskChanges>(task: T, changes?: TaskChanges) {
  const updated = { ...task, ...changes };
  if (changes?.focused && task.next) updated.next = false;
  if (changes?.next && task.focused) updated.focused = false;
  return updated;
}

// Shortcuts are commands, never prefixes reconstructed from saved state.
export function titleChanges(todo: Todo, value: string, lists: ListTarget[] = []): TaskChanges {
  if (value.trim() === todo.text) return {};
  const changes = parseTitle(value, new Date(), lists);
  if (!changes.text) return {};
  return Object.fromEntries(Object.entries(changes).filter(([field, next]) =>
    next !== todo[field as keyof Todo]
  ));
}

/** Project the saved manual order without moving any section boundaries. */
export function displayTodos<T extends Todo>(todos: T[]): T[] {
  const pinned: T[] = [];
  const result: T[] = [];
  const section: T[] = [];
  function flush() {
    section.sort((a, b) => {
      if (a.completed || b.completed) {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        // Older checks have no timestamp. Keep their relative manual order.
        return (b.completedAt ?? "").localeCompare(a.completedAt ?? "");
      }
      if (a.time || b.time) {
        if (!a.time || !b.time) return a.time ? 1 : -1;
        if (a.time !== b.time) return a.time.localeCompare(b.time);
      }
      return rank(a.priority) - rank(b.priority);
    });
    result.push(...section);
    section.length = 0;
  }
  for (const todo of todos) {
    if (todo.text.startsWith("# ")) {
      flush();
      result.push(todo);
    } else if (!todo.completed && (todo.focused || todo.next)) {
      if (todo.focused) pinned.unshift(todo);
      else pinned.push(todo);
    } else {
      section.push(todo);
    }
  }
  flush();
  return pinned.length ? [...pinned, ...result] : result;
}
