import type { ApiTokenMeta, CreatedApiToken } from "@server/api/contract";
import type { ApiScope } from "@server/domain/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { http } from "../core/http";

export interface CreateTokenPayload {
  name: string;
  scopes: ApiScope[];
  devicePublicKey: string;
  expiresAt?: string | null;
}

export const tokensKeys = {
  all: ["tokens"] as const,
  list: () => [...tokensKeys.all, "list"] as const,
};

export const tokensApi = {
  list: (signal?: AbortSignal) => http.get<{ items: ApiTokenMeta[] }>("/tokens", { signal }),
  create: (payload: CreateTokenPayload) => http.post<CreatedApiToken>("/tokens", payload),
  revoke: (id: string) => http.delete<{ revoked: boolean }>(`/tokens/${encodeURIComponent(id)}`),
};

export function useApiTokens(enabled = true) {
  return useQuery({
    queryKey: tokensKeys.list(),
    queryFn: ({ signal }) => tokensApi.list(signal),
    enabled,
  });
}

export function useCreateApiToken() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTokenPayload) => tokensApi.create(payload),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: tokensKeys.all });
    },
  });
}

export function useRevokeApiToken() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => tokensApi.revoke(id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: tokensKeys.all });
    },
  });
}
