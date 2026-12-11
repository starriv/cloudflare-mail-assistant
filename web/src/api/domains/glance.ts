import type {
  GlanceRefreshRequest,
  GlanceResponse,
  PatchGlanceTodoRequest,
  PatchGlanceTodoResponse,
} from "@server/api/contract";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { http } from "../core/http";
import { mailboxKeys } from "./mailbox";
import { statsKeys } from "./stats";

export const glanceApi = {
  get: (signal?: AbortSignal) => http.get<GlanceResponse>("/mailbox/glance", { signal }),
  refresh: (body: GlanceRefreshRequest = {}) =>
    http.post<GlanceResponse>("/mailbox/glance/refresh", body),
  patchTodo: (id: string, body: PatchGlanceTodoRequest) =>
    http.patch<PatchGlanceTodoResponse>(`/mailbox/glance/todos/${encodeURIComponent(id)}`, body),
};

export const glanceKeys = {
  all: ["glance"] as const,
  detail: () => [...glanceKeys.all, "detail"] as const,
};

export const glanceQueries = {
  detail: () =>
    queryOptions({
      queryKey: glanceKeys.detail(),
      queryFn: ({ signal }) => glanceApi.get(signal),
      refetchInterval: (query) => (query.state.data?.state.status === "running" ? 2500 : false),
    }),
};

export function useGlance(enabled = true) {
  return useQuery({
    ...glanceQueries.detail(),
    enabled,
  });
}

export function useRefreshGlance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: GlanceRefreshRequest = {}) => glanceApi.refresh(body),
    onSuccess: (data) => {
      client.setQueryData(glanceKeys.detail(), data);
      void client.invalidateQueries({ queryKey: statsKeys.all });
    },
  });
}

export function usePatchGlanceTodo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & PatchGlanceTodoRequest) =>
      glanceApi.patchTodo(id, body),
    onSuccess: (_res, vars) => {
      void client.invalidateQueries({ queryKey: glanceKeys.all });
      void client.invalidateQueries({ queryKey: statsKeys.all });
      if (vars.markMessagesRead) {
        void client.invalidateQueries({ queryKey: mailboxKeys.all });
      }
    },
  });
}
