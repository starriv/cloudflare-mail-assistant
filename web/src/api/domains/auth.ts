import type { MeResponse } from "@server/dashboard/contract";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { http } from "../core/http";

export const authApi = {
  me: (signal?: AbortSignal) => http.get<MeResponse>("/me", { signal }),
};

export const authKeys = {
  all: ["auth"] as const,
  me: () => [...authKeys.all, "me"] as const,
};

export const authQueries = {
  me: () =>
    queryOptions({
      queryKey: authKeys.me(),
      queryFn: ({ signal }) => authApi.me(signal),
      staleTime: Number.POSITIVE_INFINITY,
      retry: false,
    }),
};

export function useMe() {
  return useQuery(authQueries.me());
}
