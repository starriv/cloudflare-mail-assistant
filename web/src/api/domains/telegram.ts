import type {
  TelegramChatsResponse,
  TelegramStatusResponse,
  TelegramTestResponse,
} from "@server/dashboard/contract";
import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { http } from "../core/http";

export const telegramApi = {
  status: (signal?: AbortSignal) => http.get<TelegramStatusResponse>("/telegram", { signal }),
  chats: () => http.get<TelegramChatsResponse>("/telegram/chats"),
  test: () => http.post<TelegramTestResponse>("/telegram/test", {}),
};

export const telegramKeys = {
  all: ["telegram"] as const,
  status: () => [...telegramKeys.all, "status"] as const,
};

export const telegramQueries = {
  status: () =>
    queryOptions({
      queryKey: telegramKeys.status(),
      queryFn: ({ signal }) => telegramApi.status(signal),
      refetchOnWindowFocus: false,
      retry: false,
    }),
};

export function useTelegramStatus() {
  return useQuery(telegramQueries.status());
}

export function useTelegramChats() {
  return useMutation({
    mutationFn: () => telegramApi.chats(),
  });
}

export function useTelegramTest() {
  return useMutation({
    mutationFn: () => telegramApi.test(),
  });
}
