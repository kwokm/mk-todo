export type Priority = 1 | 2 | 3 | 4 | 5;
export type TaskChanges = Partial<Pick<Todo, "text" | "completed" | "priority" | "focused" | "notes" | "checklist">>;

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Todo {
  notes?: string;
  checklist?: ChecklistItem[];
  id: string;
  text: string;
  completed: boolean;
  completedAt?: string;
  priority?: Priority | null;
  focused?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Tab {
  id: string;
  name: string;
  sortOrder: number;
}

export interface TodoList {
  id: string;
  tabId: string;
  name: string;
  sortOrder: number;
}

export interface DayTodosResponse {
  date: string;
  todos: Todo[];
}

export interface ListTodosResponse {
  listId: string;
  tabId: string;
  todos: Todo[];
}
