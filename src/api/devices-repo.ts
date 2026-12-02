import { DEVICE_PLATFORMS, type DevicePlatform, type DeviceRecord } from "../domain/types";

export interface UpsertDeviceInput {
  id?: string;
  platform: DevicePlatform;
  token: string;
  label?: string;
  enabled?: boolean;
}

export interface DevicesRepository {
  list(): Promise<DeviceRecord[]>;
  upsert(input: UpsertDeviceInput, now: Date): Promise<DeviceRecord>;
  delete(id: string): Promise<boolean>;
}

interface DeviceRow {
  id: string;
  platform: string;
  token: string;
  label: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export class D1DevicesRepository implements DevicesRepository {
  constructor(
    private readonly db: D1Database,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  async list(): Promise<DeviceRecord[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM devices ORDER BY updated_at DESC")
      .all<DeviceRow>();
    return results.map(toDevice);
  }

  async upsert(input: UpsertDeviceInput, now: Date): Promise<DeviceRecord> {
    const iso = now.toISOString();
    const existing = input.id
      ? await this.db
          .prepare("SELECT * FROM devices WHERE id = ?")
          .bind(input.id)
          .first<DeviceRow>()
      : await this.db
          .prepare("SELECT * FROM devices WHERE platform = ? AND token = ?")
          .bind(input.platform, input.token)
          .first<DeviceRow>();

    if (existing) {
      const label = input.label ?? existing.label;
      const enabled = input.enabled ?? Boolean(existing.enabled);
      await this.db
        .prepare(
          "UPDATE devices SET platform = ?, token = ?, label = ?, enabled = ?, updated_at = ? WHERE id = ?",
        )
        .bind(input.platform, input.token, label, enabled ? 1 : 0, iso, existing.id)
        .run();
      return {
        id: existing.id,
        platform: input.platform,
        token: input.token,
        label,
        enabled,
        createdAt: existing.created_at,
        updatedAt: iso,
      };
    }

    const id = input.id || this.newId();
    const label = input.label ?? "";
    const enabled = input.enabled ?? true;
    await this.db
      .prepare(
        `INSERT INTO devices (id, platform, token, label, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, input.platform, input.token, label, enabled ? 1 : 0, iso, iso)
      .run();
    return {
      id,
      platform: input.platform,
      token: input.token,
      label,
      enabled,
      createdAt: iso,
      updatedAt: iso,
    };
  }

  async delete(id: string): Promise<boolean> {
    const res = await this.db.prepare("DELETE FROM devices WHERE id = ?").bind(id).run();
    return (res.meta.changes ?? 0) > 0;
  }
}

function toDevice(row: DeviceRow): DeviceRecord {
  const platform = (DEVICE_PLATFORMS as readonly string[]).includes(row.platform)
    ? (row.platform as DevicePlatform)
    : "webhook";
  return {
    id: row.id,
    platform,
    token: row.token,
    label: row.label,
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
