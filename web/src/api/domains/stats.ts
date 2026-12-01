import type { RangeKey, StatsResponse } from "@server/dashboard/contract";
import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";
import { http } from "../core/http";

export const statsApi = {
  get: (range: RangeKey, signal?: AbortSignal) =>
    http.get<StatsResponse>("/stats", { params: { range }, signal }),
};

export const statsKeys = {
  all: ["stats"] as const,
  range: (range: RangeKey) => [...statsKeys.all, range] as const,
};

export const statsQueries = {
  byRange: (range: RangeKey) =>
    queryOptions({
      queryKey: statsKeys.range(range),
      queryFn: ({ signal }) => statsApi.get(range, signal),
      placeholderData: keepPreviousData,
    }),
};

export function useStats(range: RangeKey, enabled = true) {
  return useQuery({
    ...statsQueries.byRange(range),
    enabled,
  });
}
