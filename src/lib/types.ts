export type Priority = 1 | 2 | "fun" | 3 | 4 | 5;
export type TaskChanges = Partial<Pick<Todo, "text" | "completed" | "priority" | "focused" | "next" | "notes" | "checklist" | "time" | "noteDate">> & { destination?: string };

export type TaskOptionsPatch = Pick<TaskChanges, "priority" | "focused" | "next" | "time" | "destination">;
export type CreateTask = (text: string, tempId?: string, options?: TaskOptionsPatch) => Promise<Todo>;

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Todo {
  time?: string | null;
  noteDate?: string | null;
  notes?: string;
  checklist?: ChecklistItem[];
  id: string;
  text: string;
  completed: boolean;
  completedAt?: string;
  priority?: Priority | null;
  focused?: boolean;
  next?: boolean;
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
