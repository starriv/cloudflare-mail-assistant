import type { Action, Category, MessageRecord } from "../domain/types";
import type { GlanceSummary } from "../glance/types";
import type { MessageQuery } from "./query";

export interface DayCount {
  day: string;
  action: Action;
  count: number;
}

export interface Stats {
  total: number;
  unread: number;
  byAction: Record<Action, number>;
  byCategory: { category: Category | null; count: number }[];
  byPath: { path: string; count: number }[];
  escalated: number;
  fallback: number;
  daily: DayCount[];
  glanceSummary: GlanceSummary;
}

export interface MessagePage {
  items: MessageRecord[];
  nextCursor: string | null;
}

export interface DeleteMessagesResult {
  deleted: number;
  rawKeys: string[];
}

export interface DashboardRepository {
  stats(since: Date, tzOffsetMinutes: number): Promise<Stats>;
  list(query: MessageQuery, since: Date): Promise<MessagePage>;
  get(id: string): Promise<MessageRecord | null>;
  delete(ids: string[]): Promise<DeleteMessagesResult>;
  ruleHits(): Promise<Record<string, number>>;
}

export function tzOffsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}
