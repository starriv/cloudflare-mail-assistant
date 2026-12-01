import { QueryClient } from "@tanstack/react-query";
import { isRetryableApiError } from "./errors";

export const MAX_QUERY_RETRIES = 2;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: (failureCount, error) =>
          isRetryableApiError(error) && failureCount < MAX_QUERY_RETRIES,
      },
    },
  });
}

export const queryClient = createQueryClient();
