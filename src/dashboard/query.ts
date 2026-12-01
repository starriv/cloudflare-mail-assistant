import { z } from "zod";
import { ACTIONS, CATEGORIES } from "../domain/types";

export const RANGES = { "1d": 1, "7d": 7, "30d": 30 } as const;
export type RangeKey = keyof typeof RANGES;

const RangeSchema = z.enum(Object.keys(RANGES) as [RangeKey, ...RangeKey[]]).catch("7d");

export interface StatsQuery {
  range: RangeKey;
}

export interface MessageQuery {
  range: RangeKey;
  action?: (typeof ACTIONS)[number];
  category?: (typeof CATEGORIES)[number];
  escalated?: boolean;
  q?: string;
  cursor?: { receivedAt: string; id: string };
  limit: number;
}

const MessageQuerySchema = z.object({
  range: RangeSchema,
  action: z.enum(ACTIONS).optional().catch(undefined),
  category: z.enum(CATEGORIES).optional().catch(undefined),
  escalated: z
    .enum(["1", "0"])
    .optional()
    .catch(undefined)
    .transform((v) => (v === undefined ? undefined : v === "1")),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .catch(undefined)
    .transform((v) => v || undefined),
  cursor: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => {
      if (!v) return undefined;
      const i = v.lastIndexOf("|");
      if (i <= 0) return undefined;
      const receivedAt = v.slice(0, i);
      const id = v.slice(i + 1);
      return Number.isNaN(Date.parse(receivedAt)) || !id ? undefined : { receivedAt, id };
    }),
  limit: z.coerce.number().int().min(1).max(100).catch(50),
});

function toObject(params: URLSearchParams): Record<string, string> {
  return Object.fromEntries(params.entries());
}

export function parseStatsQuery(params: URLSearchParams): StatsQuery {
  return { range: RangeSchema.parse(params.get("range") ?? undefined) };
}

export function parseMessageQuery(params: URLSearchParams): MessageQuery {
  const q = MessageQuerySchema.parse(toObject(params));
  const out: MessageQuery = { range: q.range, limit: q.limit };
  if (q.action) out.action = q.action;
  if (q.category) out.category = q.category;
  if (q.escalated !== undefined) out.escalated = q.escalated;
  if (q.q) out.q = q.q;
  if (q.cursor) out.cursor = q.cursor;
  return out;
}

export function rangeStart(range: RangeKey, now: Date): Date {
  return new Date(now.getTime() - RANGES[range] * 86_400_000);
}

export function encodeCursor(c: { receivedAt: string; id: string }): string {
  return `${c.receivedAt}|${c.id}`;
}
