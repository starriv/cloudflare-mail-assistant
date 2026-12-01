import type { PolicyKind } from "./schema";

export interface VersionMeta {
  version: number;
  createdBy: string;
  createdAt: string;
  note: string;
}

export interface StoredVersion extends VersionMeta {
  data: unknown;
}

export interface PolicyStore {
  latest(kind: PolicyKind): Promise<StoredVersion | null>;
  get(kind: PolicyKind, version: number): Promise<StoredVersion | null>;
  list(kind: PolicyKind, limit: number): Promise<VersionMeta[]>;
  append(
    kind: PolicyKind,
    data: unknown,
    meta: { createdBy: string; createdAt: string; note: string; baseVersion: number },
  ): Promise<number | "conflict">;
}
