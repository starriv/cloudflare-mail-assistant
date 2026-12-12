import type {
  PolicyKind,
  RulesResponse,
  SaveRequest,
  SaveResponse,
  SettingsResponse,
  TestRunRequest,
  TestRunResponse,
} from "@server/dashboard/contract";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { http } from "../core/http";
import { glanceKeys } from "./glance-keys";
import { statsKeys } from "./stats";

export const policyApi = {
  settings: (signal?: AbortSignal) => http.get<SettingsResponse>("/settings", { signal }),
  rules: (signal?: AbortSignal) => http.get<RulesResponse>("/rules", { signal }),
  save: (kind: PolicyKind, body: SaveRequest) => http.put<SaveResponse>(`/${kind}`, body),
  testRun: (body: TestRunRequest) => http.post<TestRunResponse>("/rules/test", body),
};

export const policyKeys = {
  all: ["policy"] as const,
  detail: (kind: PolicyKind) => [...policyKeys.all, kind] as const,
  settings: () => policyKeys.detail("settings"),
  rules: () => policyKeys.detail("rules"),
};

export const policyQueries = {
  settings: () =>
    queryOptions({
      queryKey: policyKeys.settings(),
      queryFn: ({ signal }) => policyApi.settings(signal),
      refetchOnWindowFocus: false,
      staleTime: Number.POSITIVE_INFINITY,
    }),
  rules: () =>
    queryOptions({
      queryKey: policyKeys.rules(),
      queryFn: ({ signal }) => policyApi.rules(signal),
      refetchOnWindowFocus: false,
      staleTime: Number.POSITIVE_INFINITY,
    }),
};

export function useSettings() {
  return useQuery(policyQueries.settings());
}

/** 仅订阅已缓存的 settings，不主动发起网络请求 */
export function useCachedSettings() {
  return useQuery({
    ...policyQueries.settings(),
    enabled: false,
  });
}

export function useRules() {
  return useQuery(policyQueries.rules());
}

export function useSavePolicy(kind: PolicyKind) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveRequest) => policyApi.save(kind, body),
    onSuccess: () => {
      if (kind === "settings") {
        void client.invalidateQueries({ queryKey: glanceKeys.all });
        void client.invalidateQueries({ queryKey: statsKeys.all });
      }
      return client.invalidateQueries({ queryKey: policyKeys.detail(kind) });
    },
  });
}

export function useReloadPolicy(kind: PolicyKind) {
  const client = useQueryClient();
  return useCallback(
    () => client.invalidateQueries({ queryKey: policyKeys.detail(kind) }),
    [client, kind],
  );
}

export function useTestRun() {
  return useMutation({
    mutationFn: (body: TestRunRequest) => policyApi.testRun(body),
  });
}
