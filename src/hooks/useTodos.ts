"use client";

import { useQuery, useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  Todo,
  DayTodosResponse,
  ListTodosResponse,
} from "@/lib/types";

export function useDayTodos(date: string) {
  return useQuery<DayTodosResponse>({
    queryKey: ["dayTodos", date],
    queryFn: async () => {
      const res = await fetch(`/api/todos/day/${date}`);
      if (!res.ok) throw new Error("Failed to fetch day todos");
      return res.json();
    },
  });
}

export function useListTodos(tabId: string, listId: string) {
  return useQuery<ListTodosResponse>({
    queryKey: ["listTodos", tabId, listId],
    queryFn: async () => {
      const res = await fetch(`/api/todos/list/${tabId}/${listId}`);
      if (!res.ok) throw new Error("Failed to fetch list todos");
      return res.json();
    },
  });
}

type CreateTodoArgs = {
  text: string;
  source:
    | { type: "day"; date: string }
    | { type: "list"; tabId: string; listId: string };
};

type CreateTodoContext = {
  queryKey: QueryKey;
  snapshot: DayTodosResponse | ListTodosResponse | undefined;
  tempId: string;
};

export function useCreateTodo() {
  const queryClient = useQueryClient();

  return useMutation<Todo, Error, CreateTodoArgs, CreateTodoContext>({
    mutationFn: async ({ text, source }) => {
      const url =
        source.type === "day"
          ? `/api/todos/day/${source.date}`
          : `/api/todos/list/${source.tabId}/${source.listId}`;

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error("Failed to create todo");
      return res.json();
    },
    onMutate: async ({ text, source }) => {
      const queryKey =
        source.type === "day"
          ? ["dayTodos", source.date]
          : ["listTodos", source.tabId, source.listId];

      await queryClient.cancelQueries({ queryKey });

      const snapshot = queryClient.getQueryData<
        DayTodosResponse | ListTodosResponse
      >(queryKey);

      const tempId = `temp-${Date.now()}`;
      const now = new Date().toISOString();
      const optimisticTodo: Todo = {
        id: tempId,
        text,
        completed: false,
        createdAt: now,
        updatedAt: now,
      };

      if (snapshot) {
        queryClient.setQueryData(queryKey, {
          ...snapshot,
          todos: [...snapshot.todos, optimisticTodo],
        });
      }

      return { queryKey, snapshot, tempId };
    },
    onError: (_err, _vars, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData(context.queryKey, context.snapshot);
      }
      toast.error("Failed to create todo");
    },
    onSettled: (_data, _err, _vars, context) => {
      if (context?.queryKey) {
        invalidateTodos(queryClient, context.queryKey);
      }
    },
  });
}

type UpdateTodoArgs = {
  id: string;
  source: string;
  text?: string;
  completed?: boolean;
};

type ScopedContext = {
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
function invalidateTodos(
  queryClient: ReturnType<typeof useQueryClient>,
  ...queryKeys: QueryKey[]
) {
  for (const queryKey of queryKeys) {
    queryClient.invalidateQueries({ queryKey });
  }
  const days = queryKeys
    .filter((key) => key[0] === "dayTodos")
    .map((key) => key[1] as string);
  if (!days.length) return;
  queryClient.invalidateQueries({
    queryKey: ["rollover"],
    predicate: ({ queryKey: [, today] }) =>
      typeof today === "string" && days.some((day) => day < today),
  });
}

export function useUpdateTodo() {
  const queryClient = useQueryClient();

  return useMutation<Todo, Error, UpdateTodoArgs, ScopedContext>({
    mutationFn: async ({ id, text, completed }) => {
      const res = await fetch(`/api/todos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, completed }),
      });
      if (!res.ok) throw new Error("Failed to update todo");
      return res.json();
    },
    onMutate: async ({ id, source, ...updates }) => {
      const queryKey = sourceToQueryKey(source);
      await queryClient.cancelQueries({ queryKey });

      const snapshot = queryClient.getQueryData<
        DayTodosResponse | ListTodosResponse
      >(queryKey);

      if (snapshot) {
        queryClient.setQueryData(queryKey, {
          ...snapshot,
          todos: snapshot.todos.map((t) =>
            t.id === id ? { ...t, ...updates } : t
          ),
        });
      }

      return { queryKey, snapshot };
    },
    onError: (_err, _vars, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData(context.queryKey, context.snapshot);
      }
      toast.error("Failed to update todo");
    },
    onSettled: (_data, _err, _vars, context) => {
      if (context?.queryKey) {
        invalidateTodos(queryClient, context.queryKey);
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

  return useMutation<{ success: boolean }, Error, DeleteTodoArgs, ScopedContext>({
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
    onError: (_err, _vars, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData(context.queryKey, context.snapshot);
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

/** Incomplete todos from the days before `todayKey` (14-day lookback). */
export function useRolloverCandidates(todayKey: string) {
  return useQuery<{ todos: RolloverTodo[] }>({
    queryKey: ["rollover", todayKey],
    queryFn: async () => {
      const res = await fetch(`/api/todos/rollover?before=${todayKey}`);
      if (!res.ok) throw new Error("Failed to fetch rollover candidates");
      return res.json();
    },
  });
}

export function useSweepRollover() {
  const queryClient = useQueryClient();

  return useMutation<
    { success: boolean; moved: number },
    Error,
    { todos: RolloverTodo[]; toSource: string }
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
    onSuccess: (_data, { todos, toSource }) => {
      const affected = new Set(todos.map((t) => t.fromSource));
      affected.add(toSource);
      for (const source of affected) {
        queryClient.invalidateQueries({ queryKey: sourceToQueryKey(source) });
      }
      queryClient.invalidateQueries({ queryKey: ["rollover"] });
    },
    onError: () => {
      toast.error("Failed to roll todos over");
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
