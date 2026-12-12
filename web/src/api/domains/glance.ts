import type {
  GlanceRefreshRequest,
  GlanceResponse,
  PatchGlanceTodoRequest,
  PatchGlanceTodoResponse,
} from "@server/api/contract";
import {
  mutationOptions,
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { http } from "../core/http";
import { glanceKeys } from "./glance-keys";
import { mailboxKeys } from "./mailbox";
import { statsKeys } from "./stats";

export const glanceApi = {
  get: (signal?: AbortSignal) => http.get<GlanceResponse>("/mailbox/glance", { signal }),
  refresh: (body: GlanceRefreshRequest = {}) =>
    http.post<GlanceResponse>("/mailbox/glance/refresh", body),
  patchTodo: (id: string, body: PatchGlanceTodoRequest) =>
    http.patch<PatchGlanceTodoResponse>(`/mailbox/glance/todos/${encodeURIComponent(id)}`, body),
};

export { glanceKeys };

export const glanceQueries = {
  detail: () =>
    queryOptions({
      queryKey: glanceKeys.detail(),
      queryFn: async ({ signal, client, queryKey }) => {
        const result = await glanceApi.get(signal);
        const previous = client.getQueryData<GlanceResponse>(queryKey);
        if (
          !signal.aborted &&
          previous?.state.status === "running" &&
          result.state.status !== "running"
        ) {
          void client.invalidateQueries({ queryKey: statsKeys.all });
        }
        return result;
      },
      refetchInterval: (query) => (query.state.data?.state.status === "running" ? 2500 : false),
    }),
};

export function useGlance(enabled = true) {
  return useQuery({
    ...glanceQueries.detail(),
    enabled,
  });
}

export function refreshGlanceOptions(client: QueryClient) {
  const queryKey = glanceKeys.detail();
  return mutationOptions({
    mutationKey: glanceKeys.refresh(),
    mutationFn: (body: GlanceRefreshRequest = {}) => glanceApi.refresh(body),
    onMutate: () => client.getQueryState(queryKey)?.dataUpdateCount,
    onSettled: (data, _error, _body, before) => {
      void client.invalidateQueries({ queryKey: statsKeys.all });
      const current = client.getQueryState(queryKey);
      // 整理期间可能已经修改待办或邮件。发生并发读写时，以重新读取的状态为准。
      if (
        !data ||
        !current ||
        current.fetchStatus !== "idle" ||
        current.isInvalidated ||
        current.dataUpdateCount !== before
      ) {
        return client.invalidateQueries({ queryKey });
      }
      client.setQueryData(queryKey, data);
    },
  });
}

export function useRefreshGlance() {
  return useMutation(refreshGlanceOptions(useQueryClient()));
}

export function patchGlanceTodoOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id, ...body }: { id: string } & PatchGlanceTodoRequest) =>
      glanceApi.patchTodo(id, body),
    onSettled: (res, _error, vars) => {
      if (res) {
        client.setQueryData<GlanceResponse>(
          glanceKeys.detail(),
          (prev) =>
            prev && {
              ...prev,
              todos: prev.todos.map((todo) => (todo.id === res.todo.id ? res.todo : todo)),
            },
        );
      }
      void client.invalidateQueries({ queryKey: statsKeys.all });
      if (vars.markMessagesRead) {
        void client.invalidateQueries({ queryKey: mailboxKeys.all });
      }
      return client.invalidateQueries({ queryKey: glanceKeys.all });
    },
  });
}

export function usePatchGlanceTodo() {
  return useMutation(patchGlanceTodoOptions(useQueryClient()));
}
