"use client";

import { useContext } from "react";
import { ListTargets } from "@/components/TaskDestinations";
import { useQuery, useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { generateId } from "@/lib/utils";
import type { ListTarget } from "@/lib/schedule";
import { applyOptions, parseTitle } from "@/lib/task-state";
import type {
  TaskChanges,
  TaskOptionsPatch,
  Todo,
  DayTodosResponse,
  ListTodosResponse,
} from "@/lib/types";

export function useDayTodos(date: string) {
  return useQuery<DayTodosResponse>({
    queryKey: ["dayTodos", date],
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const res = await fetch(`/api/todos/day/${date}?order=manual`);
      if (!res.ok) throw new Error("Failed to fetch day todos");
      return res.json();
    },
  });
}

export function useListTodos(tabId: string, listId: string) {
  return useQuery<ListTodosResponse>({
    queryKey: ["listTodos", tabId, listId],
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const res = await fetch(`/api/todos/list/${tabId}/${listId}?order=manual`);
      if (!res.ok) throw new Error("Failed to fetch list todos");
      return res.json();
    },
  });
}

// Release the previous owner of just the pin being assigned.
function releasePin(client: ReturnType<typeof useQueryClient>, id: string, changes: TaskChanges) {
  const pin = changes.focused ? "focused" : changes.next ? "next" : null;
  if (!pin) return [];
  const changed: QueryKey[] = [];
  for (const name of ["dayTodos", "listTodos", "rollover"]) {
    for (const [key, data] of client.getQueriesData<{ todos: Todo[] }>({ queryKey: [name] })) {
      if (!data?.todos?.some(t => t[pin] && t.id !== id)) continue;
      changed.push(key);
      client.setQueryData(key, {
        ...data,
        todos: data.todos.map(t => t[pin] && t.id !== id ? { ...t, [pin]: false } : t),
      });
    }
  }
  return changed;
}

export function optimisticTask(text: string, id = `temp-${generateId()}`, lists: ListTarget[] = []): Todo {
  const now = new Date().toISOString();
  return { id, ...parseTitle(text, new Date(), lists), completed: false, createdAt: now, updatedAt: now };
}

type SavedTask = Todo & { destination?: string };

function refreshSchedule(client: ReturnType<typeof useQueryClient>, task: SavedTask, source: string, lists: {name:string;destination:string}[]) {
  if (task.destination && task.destination !== source) {
    const label = lists.find(l => l.destination === task.destination)?.name ?? task.destination.slice(4);
    toast.success("Scheduled in " + label);
    invalidateTodos(client, sourceToQueryKey(task.destination));
  }
}

type CreateTodoArgs = {
  options?: TaskOptionsPatch;
  noteDate?: string;
  text: string;
  tempId?: string;
  source:
    | { type: "day"; date: string }
    | { type: "list"; tabId: string; listId: string };
};

type CreateTodoContext = {
  queryKey: QueryKey;
  snapshot: DayTodosResponse | ListTodosResponse | undefined;
  tempId: string;
  released: QueryKey[];
};

export function useCreateTodo() {
  const lists = useContext(ListTargets);
  const queryClient = useQueryClient();

  return useMutation<SavedTask, Error, CreateTodoArgs, CreateTodoContext>({
    mutationFn: async ({ text, source, noteDate, options }) => {
      const url =
        source.type === "day"
          ? `/api/todos/day/${source.date}`
          : `/api/todos/list/${source.tabId}/${source.listId}`;

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...applyOptions(parseTitle(text, new Date(), lists), options), noteDate }),
      });
      if (!res.ok) throw new Error("Failed to create todo");
      return res.json();
    },
    onMutate: async ({ text, source, tempId: requestedId, options }) => {
      const queryKey =
        source.type === "day"
          ? ["dayTodos", source.date]
          : ["listTodos", source.tabId, source.listId];

      await queryClient.cancelQueries({ queryKey });

      const snapshot = queryClient.getQueryData<
        DayTodosResponse | ListTodosResponse
      >(queryKey);

      const optimisticTodo = applyOptions(optimisticTask(text, requestedId, lists), options);
      const tempId = optimisticTodo.id;
      const released = releasePin(queryClient, tempId, optimisticTodo);

      queryClient.setQueryData<TodosCache>(queryKey, old => old && ({
        ...old,
        todos: [...old.todos, optimisticTodo],
      }));

      return { queryKey, snapshot, tempId, released };
    },
    onSuccess: (todo, {source}, { queryKey, tempId }) => {
      const key = source.type === "day" ? "day:" + source.date : `list:${source.tabId}:${source.listId}`;
      refreshSchedule(queryClient, todo, key, lists);
      // An immediate Tab or Shift+Enter needs the permanent row identity.
      queryClient.setQueryData<TodosCache>(queryKey, old => old && ({
        ...old,
        todos: todo.destination && todo.destination !== key
          ? old.todos.filter(t => t.id !== tempId)
          : old.todos.map(t => t.id === tempId ? todo : t),
      }));
    },
    onError: (_err, _vars, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData(context.queryKey, context.snapshot);
      }
      toast.error("Failed to create todo");
    },
    onSettled: (_data, _err, _vars, context) => {
      if (context?.queryKey) {
        invalidateTodos(queryClient, context.queryKey, ...(context.released ?? []));
      }
    },
  });
}

type UpdateTodoArgs = Omit<TaskChanges, "notes" | "checklist"> & {
  id: string;
  source: string;
};

type ScopedContext = {
  released?: QueryKey[];
  queryKey: QueryKey;
  snapshot: DayTodosResponse | ListTodosResponse | undefined;
};

export function sourceToQueryKey(source: string): QueryKey {
  if (source.startsWith("day:")) {
    return ["dayTodos", source.slice(4)];
  }
  const parts = source.slice(5).split(":");
  return ["listTodos", parts[0], parts[1]];
}

/**
 * Refetch the given todo caches. Editing a past day can change what rolls
 * over, so also refetch every rollover preview dated after that day.
 */
export function invalidateTodos(
  queryClient: ReturnType<typeof useQueryClient>,
  ...queryKeys: QueryKey[]
) {
  queryClient.invalidateQueries({ queryKey: ["search"] });
  const refreshed = Promise.all(queryKeys.map(queryKey => queryClient.invalidateQueries({ queryKey })));
  const days = queryKeys
    .filter((key) => key[0] === "dayTodos")
    .map((key) => key[1] as string);
  if (!days.length) return refreshed;
  queryClient.invalidateQueries({
    queryKey: ["rollover"],
    predicate: ({ queryKey: [, today] }) =>
      typeof today === "string" && days.some((day) => day < today),
  });
  return refreshed;
}

function optimisticUpdate(todo: Todo, changes: TaskChanges): Todo {
  const updated = applyOptions(todo, changes);
  const heading = changes.text?.startsWith("# ");
  if (heading || changes.completed) {
    updated.focused = false;
    updated.next = false;
  }
  if (heading) {
    updated.priority = null;
    updated.time = null;
  }
  if (changes.completed && !todo.completed) {
    updated.completedAt = new Date().toISOString();
  } else if (changes.completed === false) {
    delete updated.completedAt;
  }
  return updated;
}

export function useUpdateTodo() {
  const lists = useContext(ListTargets);
  const queryClient = useQueryClient();

  return useMutation<SavedTask, Error, UpdateTodoArgs, ScopedContext>({
    mutationFn: async ({ id, ...changes }) => {
      const res = await fetch(`/api/todos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      if (!res.ok) throw new Error("Failed to update todo");
      return res.json();
    },
    onSuccess: (todo, {source}) => refreshSchedule(queryClient, todo, source, lists),
    onMutate: async ({ id, source, ...updates }) => {
      const queryKey = sourceToQueryKey(source);
      await queryClient.cancelQueries({ queryKey });

      const snapshot = queryClient.getQueryData<
        DayTodosResponse | ListTodosResponse
      >(queryKey);

      const released = releasePin(queryClient, id, updates);
      queryClient.setQueryData<TodosCache>(queryKey, old => old && ({
        ...old,
        todos: old.todos.map(t => t.id === id ? optimisticUpdate(t, updates) : t),
      }));
      return { queryKey, snapshot, released };
    },
    onError: (_err, _vars, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData(context.queryKey, context.snapshot);
      }
      toast.error("Failed to update todo");
    },
    onSettled: (_data, _err, _vars, context) => {
      if (context?.queryKey) {
        invalidateTodos(queryClient, context.queryKey, ...(context.released ?? []));
      }
    },
  });
}

type DeleteTodoArgs = {
  id: string;
  source: string;
};

export function useDeleteTodo() {
  const queryClient = useQueryClient();

  return useMutation<{ success: boolean; undo?: string }, Error, DeleteTodoArgs, ScopedContext>({
    mutationFn: async ({ id, source }) => {
      const res = await fetch(`/api/todos/${id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source }),
      });
      if (!res.ok) throw new Error("Failed to delete todo");
      return res.json();
    },
    onMutate: async ({ id, source }) => {
      const queryKey = sourceToQueryKey(source);
      await queryClient.cancelQueries({ queryKey });

      const snapshot = queryClient.getQueryData<
        DayTodosResponse | ListTodosResponse
      >(queryKey);

      if (snapshot) {
        queryClient.setQueryData(queryKey, {
          ...snapshot,
          todos: snapshot.todos.filter((t) => t.id !== id),
        });
      }

      return { queryKey, snapshot };
    },
    onSuccess: ({ undo }, { id }, { queryKey, snapshot }) => {
      if (!undo) return;
      offerUndo(queryClient, "Task deleted", undo, [[queryKey, snapshot]], [id], 1);
    },
    onError: (_err, { id }, context) => {
      if (context?.snapshot) {
        restoreRows(queryClient, [[context.queryKey, context.snapshot]], new Set([id]));
      }
      toast.error("Failed to delete todo");
    },
    onSettled: (_data, _err, _vars, context) => {
      if (context?.queryKey) {
        invalidateTodos(queryClient, context.queryKey);
      }
    },
  });
}

type MoveTodoArgs = {
  todoId: string;
  fromSource: string;
  toSource: string;
  /** Insert position in the destination; omitted = append to end. */
  toIndex?: number;
};

type MoveTodoContext = {
  fromQueryKey: QueryKey;
  toQueryKey: QueryKey;
  fromSnapshot: DayTodosResponse | ListTodosResponse | undefined;
  toSnapshot: DayTodosResponse | ListTodosResponse | undefined;
};

export function useMoveTodo() {
  const queryClient = useQueryClient();

  return useMutation<{ success: boolean }, Error, MoveTodoArgs, MoveTodoContext>({
    mutationFn: async ({ todoId, fromSource, toSource, toIndex }) => {
      // onMutate has already inserted the todo at toIndex in the destination
      // cache, so its id order is exactly what the server should persist.
      let toIds: string[] | undefined;
      if (toIndex !== undefined) {
        const target = queryClient.getQueryData<
          DayTodosResponse | ListTodosResponse
        >(sourceToQueryKey(toSource));
        const ids = target?.todos
          .map((t) => t.id)
          .filter((id) => !id.startsWith("temp-"));
        if (ids?.includes(todoId)) toIds = ids;
      }

      const res = await fetch("/api/todos/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ todoId, fromSource, toSource, toIds }),
      });
      if (!res.ok) throw new Error("Failed to move todo");
      return res.json();
    },
    onMutate: async ({ todoId, fromSource, toSource, toIndex }) => {
      const fromQueryKey = sourceToQueryKey(fromSource);
      const toQueryKey = sourceToQueryKey(toSource);

      await queryClient.cancelQueries({ queryKey: fromQueryKey });
      await queryClient.cancelQueries({ queryKey: toQueryKey });

      const fromSnapshot = queryClient.getQueryData<DayTodosResponse | ListTodosResponse>(fromQueryKey);
      const toSnapshot = queryClient.getQueryData<DayTodosResponse | ListTodosResponse>(toQueryKey);

      // Find the todo being moved
      const todo = fromSnapshot?.todos.find((t) => t.id === todoId);

      if (fromSnapshot) {
        queryClient.setQueryData(fromQueryKey, {
          ...fromSnapshot,
          todos: fromSnapshot.todos.filter((t) => t.id !== todoId),
        });
      }

      if (toSnapshot && todo) {
        const todos = [...toSnapshot.todos];
        todos.splice(toIndex ?? todos.length, 0, todo);
        queryClient.setQueryData(toQueryKey, { ...toSnapshot, todos });
      }

      return { fromQueryKey, toQueryKey, fromSnapshot, toSnapshot };
    },
    onError: (_err, _vars, context) => {
      if (context) {
        if (context.fromSnapshot) {
          queryClient.setQueryData(context.fromQueryKey, context.fromSnapshot);
        }
        if (context.toSnapshot) {
          queryClient.setQueryData(context.toQueryKey, context.toSnapshot);
        }
      }
      toast.error("Failed to move todo");
    },
    onSettled: (_data, _err, _vars, context) => {
      if (context) {
        invalidateTodos(queryClient, context.fromQueryKey, context.toQueryKey);
      }
    },
  });
}

export type RolloverTodo = Todo & { fromSource: string };

type RolloverResponse = { todos: RolloverTodo[] };
type TodosCache = DayTodosResponse | ListTodosResponse;
type CacheSnapshot = [QueryKey, TodosCache | RolloverResponse | undefined][];

/** Reinsert only the affected rows, leaving unrelated edits made since intact. */
function restoreRows(
  client: ReturnType<typeof useQueryClient>,
  snapshot: CacheSnapshot,
  ids: Set<string>
) {
  for (const [key, before] of snapshot) {
    if (!before) continue;
    client.setQueryData<{ todos: Todo[] }>(key, (current) => {
      if (!current) return current;
      const todos = current.todos.filter((t) => !ids.has(t.id));
      before.todos.forEach((todo, index) => {
        if (ids.has(todo.id)) todos.splice(index, 0, todo);
      });
      return { ...current, todos };
    });
  }
}

function offerUndo(
  client: ReturnType<typeof useQueryClient>,
  message: string,
  token: string,
  snapshot: CacheSnapshot,
  ids: string[],
  count: number
) {
  let fired = false;
  toast.success(message, {
    duration: 6000,
    action: {
      label: "Undo",
      onClick: async () => {
        if (fired) return;
        fired = true;
        const keys = snapshot.map(([key]) => key);
        await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
        // When only part of a stale preview moved, let the server tell us
        // which rows belong where instead of guessing from the original set.
        const affected = new Set(ids);
        const rollback: CacheSnapshot = keys.map((key) => [key, client.getQueryData(key)]);
        if (count === ids.length) restoreRows(client, snapshot, affected);
        try {
          const response = await fetch("/api/todos/undo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
          });
          if (!response.ok) throw response;
          const { restored } = await response.json();
          if (restored < count) toast.info("Some tasks changed elsewhere");
        } catch (error) {
          if (count === ids.length) restoreRows(client, rollback, affected);
          toast.error(error instanceof Response && error.status === 410 ? "Undo expired" : "Could not undo");
        } finally {
          invalidateTodos(client, ...keys.filter(([name]) => name !== "rollover"));
        }
      },
    },
  });
}

/** Incomplete todos from the days before `todayKey` (14-day lookback). */
export function useRolloverCandidates(todayKey: string) {
  return useQuery<RolloverResponse>({
    queryKey: ["rollover", todayKey],
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const res = await fetch(`/api/todos/rollover?before=${todayKey}`);
      if (!res.ok) throw new Error("Failed to fetch rollover candidates");
      return res.json();
    },
  });
}

/** Drop `ids` from every cached rollover preview. */
function removeFromRollover(
  queryClient: ReturnType<typeof useQueryClient>,
  ids: Set<string>
) {
  queryClient.setQueriesData<RolloverResponse>({ queryKey: ["rollover"] }, (old) =>
    old ? { todos: old.todos.filter((t) => !ids.has(t.id)) } : old
  );
}

/** Put `todo` back into every cached rollover preview, in day order. */
function restoreToRollover(
  queryClient: ReturnType<typeof useQueryClient>,
  todo: RolloverTodo
) {
  queryClient.setQueriesData<RolloverResponse>({ queryKey: ["rollover"] }, (old) => {
    if (!old || old.todos.some((t) => t.id === todo.id)) return old;
    const todos = [...old.todos];
    const at = todos.findIndex((t) => t.fromSource > todo.fromSource);
    todos.splice(at === -1 ? todos.length : at, 0, { ...todo, completed: false, focused: false, next: false });
    return { todos };
  });
}

/**
 * Sweep any subset of rollover candidates into `toSource`. Optimistic: the
 * rows leave the preview and their old days, and land at the end of the
 * destination at once; everything rolls back if the server refuses.
 */
export function useSweepRollover() {
  const queryClient = useQueryClient();

  return useMutation<
    { success: boolean; moved: number; undo?: string },
    Error,
    { todos: RolloverTodo[]; toSource: string },
    CacheSnapshot
  >({
    mutationFn: async ({ todos, toSource }) => {
      const res = await fetch("/api/todos/rollover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moves: todos.map((t) => ({ todoId: t.id, fromSource: t.fromSource })),
          toSource,
        }),
      });
      if (!res.ok) throw new Error("Failed to roll todos over");
      return res.json();
    },
    onMutate: async ({ todos, toSource }) => {
      const ids = new Set(todos.map((t) => t.id));
      const fromKeys = [...new Set(todos.map((t) => t.fromSource))].map(sourceToQueryKey);
      const toKey = sourceToQueryKey(toSource);

      await Promise.all(
        [["rollover"], toKey, ...fromKeys].map((queryKey) =>
          queryClient.cancelQueries({ queryKey })
        )
      );

      const snapshot: CacheSnapshot = [
        ...queryClient.getQueriesData<RolloverResponse>({ queryKey: ["rollover"] }),
        ...[toKey, ...fromKeys].map(
          (key): CacheSnapshot[number] => [key, queryClient.getQueryData<TodosCache>(key)]
        ),
      ];

      removeFromRollover(queryClient, ids);
      for (const key of fromKeys) {
        queryClient.setQueryData<TodosCache>(key, (old) =>
          old ? { ...old, todos: old.todos.filter((t) => !ids.has(t.id)) } : old
        );
      }
      queryClient.setQueryData<TodosCache>(toKey, (old) => {
        if (!old) return old;
        const present = new Set(old.todos.map((t) => t.id));
        const arriving = todos
          .filter((t) => !present.has(t.id))
          .map(({ id, text, completed, createdAt, updatedAt, priority, focused, next, notes, checklist, time, noteDate }): Todo => ({
            id, text, completed, createdAt, updatedAt, priority, focused, next, notes, checklist, time, noteDate,
          }));
        return { ...old, todos: [...old.todos, ...arriving] };
      });

      return snapshot;
    },
    onSuccess: ({ moved, undo }, { todos }, snapshot) => {
      if (!moved) {
        toast.info("Already completed, moved, or deleted elsewhere");
        return;
      }
      const message = `Moved ${moved} unfinished ${moved === 1 ? "todo" : "todos"} to today`;
      if (undo) {
        offerUndo(queryClient, message, undo, snapshot, todos.map((t) => t.id), moved);
      } else {
        toast.success(message);
      }
    },
    onError: (_err, { todos }, snapshot) => {
      if (snapshot) restoreRows(queryClient, snapshot, new Set(todos.map((t) => t.id)));
      toast.error("Failed to roll todos over");
    },
    onSettled: (_data, _err, { todos, toSource }) => {
      queryClient.invalidateQueries({ queryKey: ["search"] });
      const affected = new Set(todos.map((t) => t.fromSource));
      affected.add(toSource);
      for (const source of affected) {
        queryClient.invalidateQueries({ queryKey: sourceToQueryKey(source) });
      }
      queryClient.invalidateQueries({ queryKey: ["rollover"] });
    },
  });
}

/**
 * Check a rollover candidate off (or back on) where it lives. The preview
 * drops or regains the row at once, so the pill count never lags.
 */
export function useCompleteRolloverTodo() {
  const queryClient = useQueryClient();

  return useMutation<
    Todo,
    Error,
    { todo: RolloverTodo; completed: boolean },
    CacheSnapshot
  >({
    mutationFn: async ({ todo, completed }) => {
      const res = await fetch(`/api/todos/${todo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed, fromSource: todo.fromSource }),
      });
      if (!res.ok) throw new Error("Failed to update todo");
      return res.json();
    },
    onMutate: async ({ todo, completed }) => {
      const dayKey = sourceToQueryKey(todo.fromSource);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ["rollover"] }),
        queryClient.cancelQueries({ queryKey: dayKey }),
      ]);

      const snapshot: CacheSnapshot = [
        ...queryClient.getQueriesData<RolloverResponse>({ queryKey: ["rollover"] }),
        [dayKey, queryClient.getQueryData(dayKey)],
      ];

      if (completed) removeFromRollover(queryClient, new Set([todo.id]));
      else restoreToRollover(queryClient, todo);
      queryClient.setQueryData<TodosCache>(dayKey, (old) =>
        old
          ? {
              ...old,
              todos: old.todos.map((t) => (t.id === todo.id ? optimisticUpdate(t, { completed }) : t)),
            }
          : old
      );

      return snapshot;
    },
    onError: (_err, { todo }, snapshot) => {
      if (snapshot) restoreRows(queryClient, snapshot, new Set([todo.id]));
      toast.error("Failed to update todo");
    },
    onSettled: (_data, _err, { todo }) => {
      queryClient.invalidateQueries({ queryKey: ["search"] });
      queryClient.invalidateQueries({ queryKey: sourceToQueryKey(todo.fromSource) });
      queryClient.invalidateQueries({ queryKey: ["rollover"] });
    },
  });
}

type ReorderTodoArgs = {
  source: string;
  todoIds: string[];
};

export function useReorderTodo() {
  const queryClient = useQueryClient();

  return useMutation<{ success: boolean }, Error, ReorderTodoArgs, ScopedContext>({
    mutationFn: async ({ source, todoIds }) => {
      const res = await fetch("/api/todos/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, todoIds }),
      });
      if (!res.ok) throw new Error("Failed to reorder todos");
      return res.json();
    },
    onMutate: async ({ source, todoIds }) => {
      const queryKey = sourceToQueryKey(source);
      await queryClient.cancelQueries({ queryKey });

      const snapshot = queryClient.getQueryData<
        DayTodosResponse | ListTodosResponse
      >(queryKey);

      if (snapshot) {
        const todoMap = new Map(snapshot.todos.map((t) => [t.id, t]));
        const reordered = todoIds
          .map((id) => todoMap.get(id))
          .filter(Boolean) as Todo[];

        queryClient.setQueryData(queryKey, {
          ...snapshot,
          todos: reordered,
        });
      }

      return { queryKey, snapshot };
    },
    onError: (_err, _vars, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData(context.queryKey, context.snapshot);
      }
      toast.error("Failed to reorder todos");
    },
    onSettled: (_data, _err, _vars, context) => {
      if (context?.queryKey) {
        invalidateTodos(queryClient, context.queryKey);
      }
    },
  });
}
