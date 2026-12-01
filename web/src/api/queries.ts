import type { PolicyKind, RangeKey, SaveRequest, TestRunRequest } from "@server/dashboard/contract";
import {
  keepPreviousData,
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { Filters } from "@/lib/url-state";
import { ApiError, api } from "./client";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: (count, err) =>
        !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

export const keys = {
  me: ["me"] as const,
  stats: (range: RangeKey) => ["stats", range] as const,
  messages: (filters: Filters) => ["messages", filters] as const,
  message: (id: string) => ["message", id] as const,
  policy: (kind: PolicyKind) => ["policy", kind] as const,
};

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: ({ signal }) => api.me(signal),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function useStats(range: RangeKey, enabled = true) {
  return useQuery({
    queryKey: keys.stats(range),
    queryFn: ({ signal }) => api.stats(range, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMessages(filters: Filters, enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.messages(filters),
    queryFn: ({ pageParam, signal }) => api.messages(filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMessage(id: string) {
  return useQuery({
    queryKey: keys.message(id),
    queryFn: ({ signal }) => api.message(id, signal),
    enabled: id !== "",
  });
}

export function useDeleteMessages() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      ids.length === 1 && ids[0] ? api.deleteMessage(ids[0]) : api.deleteMessages(ids),
    onSuccess: (_res, ids) => {
      for (const id of ids) client.removeQueries({ queryKey: keys.message(id) });
      void client.invalidateQueries({ queryKey: ["messages"] });
      void client.invalidateQueries({ queryKey: ["stats"] });
      void client.invalidateQueries({ queryKey: ["policy", "rules"] });
    },
  });
}

export function useSettings() {
  return useQuery({
    queryKey: keys.policy("settings"),
    queryFn: ({ signal }) => api.settings(signal),
    refetchOnWindowFocus: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useRules() {
  return useQuery({
    queryKey: keys.policy("rules"),
    queryFn: ({ signal }) => api.rules(signal),
    refetchOnWindowFocus: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useSavePolicy(kind: PolicyKind) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveRequest) => api.save(kind, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ["policy", kind] }),
  });
}

export function useTestRun() {
  return useMutation({ mutationFn: (body: TestRunRequest) => api.testRun(body) });
}

export function useTelegramStatus() {
  return useQuery({
    queryKey: ["telegram", "status"],
    queryFn: ({ signal }) => api.telegramStatus(signal),
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useTelegramChats() {
  return useMutation({ mutationFn: () => api.telegramChats() });
}

export function useTelegramTest() {
  return useMutation({ mutationFn: (kind: "summary" | "digest") => api.telegramTest(kind) });
}
