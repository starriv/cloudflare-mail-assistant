import type { PolicyKind } from "./schema";

export interface PolicyMeta {
  updatedBy: string;
  updatedAt: string;
}

export interface StoredPolicy extends PolicyMeta {
  data: unknown;
}

export interface PolicyStore {
  get(kind: PolicyKind): Promise<StoredPolicy | null>;
  /**
   * 乐观并发写入：`expectedUpdatedAt` 为 null 表示期望尚无记录，
   * 否则只有当前 updated_at 与之相等时才覆盖。返回 false 表示有人先保存了。
   */
  put(
    kind: PolicyKind,
    data: unknown,
    meta: PolicyMeta,
    expectedUpdatedAt: string | null,
  ): Promise<boolean>;
}
