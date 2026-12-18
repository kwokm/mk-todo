import type { Todo } from "./types";

type Disclosure = { section: string; count: number; hiddenIds: string[] };

// displayTodos already groups completed rows at the end of each section.
export function notebookRows(todos: Todo[], expanded: ReadonlySet<string>) {
  const rows: (Todo | Disclosure)[] = [];
  let section = "root";
  let group: Disclosure | undefined;
  for (const todo of todos) {
    if (todo.text.startsWith("# ")) {
      section = todo.id;
      group = undefined;
    } else if (todo.completed) {
      if (!group) {
        group = { section, count: 0, hiddenIds: [] };
        rows.push(group);
      }
      group.count++;
      if (!expanded.has(section)) {
        group.hiddenIds.push(todo.id);
        continue;
      }
    }
    rows.push(todo);
  }
  return rows;
}
