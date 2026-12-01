import type {
  DeleteMessagesResponse,
  DetailDto,
  MessagesResponse,
} from "@server/dashboard/contract";
import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { Filters } from "@/lib/url-state";
import { http } from "../core/http";
import { policyKeys } from "./policy";
import { statsKeys } from "./stats";

export const messagesApi = {
  list: (filters: Filters, cursor: string | null, signal?: AbortSignal) =>
    http.get<MessagesResponse>("/messages", {
      params: {
        range: filters.range,
        q: filters.q || undefined,
        action: filters.action || undefined,
        category: filters.category || undefined,
        escalated: filters.escalated ? "1" : undefined,
        cursor: cursor ?? undefined,
      },
      signal,
    }),
  detail: (id: string, signal?: AbortSignal) =>
    http.get<DetailDto>(`/messages/${encodeURIComponent(id)}`, { signal }),
  deleteOne: (id: string) =>
    http.delete<DeleteMessagesResponse>(`/messages/${encodeURIComponent(id)}`),
  deleteMany: (ids: string[]) => http.post<DeleteMessagesResponse>("/messages/delete", { ids }),
  rawUrl: (id: string) => http.url(`/messages/${encodeURIComponent(id)}/raw`),
};

export const messageKeys = {
  all: ["messages"] as const,
  lists: () => [...messageKeys.all, "list"] as const,
  list: (filters: Filters) => [...messageKeys.lists(), filters] as const,
  details: () => [...messageKeys.all, "detail"] as const,
  detail: (id: string) => [...messageKeys.details(), id] as const,
};

export const messageQueries = {
  list: (filters: Filters) =>
    infiniteQueryOptions({
      queryKey: messageKeys.list(filters),
      queryFn: ({ pageParam, signal }) => messagesApi.list(filters, pageParam, signal),
      initialPageParam: null as string | null,
      getNextPageParam: (last) => last.nextCursor,
      placeholderData: keepPreviousData,
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: messageKeys.detail(id),
      queryFn: ({ signal }) => messagesApi.detail(id, signal),
    }),
};

export function useMessages(filters: Filters, enabled = true) {
  return useInfiniteQuery({
    ...messageQueries.list(filters),
    enabled,
  });
}

export function useMessage(id: string) {
  return useQuery({
    ...messageQueries.detail(id),
    enabled: id !== "",
  });
}

export function useDeleteMessages() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      ids.length === 1 && ids[0] ? messagesApi.deleteOne(ids[0]) : messagesApi.deleteMany(ids),
    onSuccess: (_res, ids) => {
      for (const id of ids) {
        client.removeQueries({ queryKey: messageKeys.detail(id) });
      }
      void client.invalidateQueries({ queryKey: messageKeys.lists() });
      void client.invalidateQueries({ queryKey: statsKeys.all });
      void client.invalidateQueries({ queryKey: policyKeys.rules() });
    },
  });
}
