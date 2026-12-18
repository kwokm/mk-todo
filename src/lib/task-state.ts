import type { Priority, TaskChanges, Todo } from "./types";

export const priorities = [
  { level: 1, label: "Urgent", shortcut: "!1" },
  { level: 2, label: "High", shortcut: "!2" },
  { level: 3, label: "Medium", shortcut: "!3" },
  { level: 4, label: "Low", shortcut: "!4" },
  { level: 5, label: "Lowest", shortcut: "!5" },
] as const;

// Standalone markers only. Skip inline code and Markdown links entirely.
export function parseTitle(value: string): TaskChanges & { text: string } {
  const title = value.trim();
  if (title.startsWith("# ")) return { text: title };
  const changes: TaskChanges = {};
  const text = title.replace(
    /`[^`]*`|\[[^\]]*\]\([^)]*\)|(?:^|\s)!(now|[1-5])(?=\s|$)/gi,
    (match, marker?: string) => {
      if (!marker) return match;
      if (marker.toLowerCase() === "now") changes.focused = true;
      else changes.priority = Number(marker) as Priority;
      return "";
    }
  ).trim();
  return { text, ...changes };
}

export function editTitle(todo: Todo) {
  return [todo.priority && `!${todo.priority}`, todo.focused && "!now", todo.text]
    .filter(Boolean).join(" ");
}

// A removed marker is an explicit clear in the editor. API title edits
// without markers leave the task's existing states alone.
export function titleChanges(todo: Todo, value: string): TaskChanges {
  if (value.trim() === editTitle(todo)) return {};
  const { text, priority = null, focused = false } = parseTitle(value);
  const changes: TaskChanges = {};
  if (!text) return changes;
  if (todo.text !== text) changes.text = text;
  if ((todo.priority ?? null) !== priority) changes.priority = priority;
  if (!!todo.focused !== focused) changes.focused = focused;
  return changes;
}

/** Project the saved manual order without moving any section boundaries. */
export function displayTodos<T extends Todo>(todos: T[], source?: string): T[] {
  const day = source?.startsWith("day:");
  const result: T[] = [];
  const section: T[] = [];
  function flush() {
    section.sort((a, b) => {
      if (day && (a.completed || b.completed)) {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        // Older checks have no timestamp. Keep their relative manual order.
        return (b.completedAt ?? "").localeCompare(a.completedAt ?? "");
      }
      return (a.priority ?? 6) - (b.priority ?? 6);
    });
    result.push(...section);
    section.length = 0;
  }
  for (const todo of todos) {
    if (todo.text.startsWith("# ")) {
      flush();
      result.push(todo);
    } else if (todo.focused && !todo.completed) {
      result.unshift(todo);
    } else {
      section.push(todo);
    }
  }
  flush();
  return result;
}
