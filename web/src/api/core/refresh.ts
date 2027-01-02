import type { QueryClient, QueryKey } from "@tanstack/react-query";

// Invalidation normally cancels an older refetch, but joins an initial request
// with no cached data. That request can still represent the state before a write.
export function refreshQueries(client: QueryClient, queryKey: QueryKey) {
  void client.cancelQueries({
    queryKey,
    predicate: (query) => query.state.data === undefined && query.state.fetchStatus !== "idle",
  });
  return client.invalidateQueries({ queryKey });
}
