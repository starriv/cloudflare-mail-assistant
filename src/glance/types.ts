import type { Action, Category, KeyInfo, StoredAction } from "../domain/types";

export type GlanceStatus = "idle" | "running" | "ready" | "error";
export type GlanceUrgency = "urgent" | "action" | "info";
export type GlanceTodoPriority = "high" | "medium";
export type GlanceTodoStatus = "open" | "done" | "dismissed";
export type GlanceTriggerReason = "email" | "manual";

export interface GlanceSourcePreview {
  id: string;
  subject: string;
  fromAddress: string;
  fromName: string | null;
  receivedAt: string;
  isRead: boolean;
  action: StoredAction;
}

export interface GlanceImportantItem {
  id: string;
  title: string;
  summary: string;
  urgency: GlanceUrgency;
  tag: string;
  messageIds: string[];
  threadIds: string[];
  senderSummary: string;
  keyInfo: KeyInfo;
}

export interface GlanceNormalItem {
  id: string;
  title: string;
  summary: string;
  category: Category;
  messageIds: string[];
  senderSummary: string;
  keyInfo: KeyInfo;
}

export interface GlanceLowPriorityGroup {
  category: Category;
  label: string;
  count: number;
  summary: string;
  messageIds: string[];
}

export interface GlanceReport {
  overview: string;
  importantItems: GlanceImportantItem[];
  normalItems: GlanceNormalItem[];
  lowPriorityGroups: GlanceLowPriorityGroup[];
}

export interface GlanceStateRecord {
  id: string;
  status: GlanceStatus;
  windowHours: number;
  windowMaxMessages: number;
  windowStart: string;
  windowEnd: string;
  sourceCount: number;
  focusCount: number;
  normalCount: number;
  sourceSignature: string;
  latestMessageAt: string | null;
  triggerReason: GlanceTriggerReason;
  triggerMessageId: string | null;
  report: GlanceReport | null;
  lastError: string | null;
  generation: number;
  updatedAt: string;
  lastSucceededAt: string | null;
}

export interface GlanceTodoRecord {
  id: string;
  fingerprint: string;
  title: string;
  detail: string;
  priority: GlanceTodoPriority;
  dueAt: string | null;
  status: GlanceTodoStatus;
  sourceMessageIds: string[];
  sourceThreadIds: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface GlanceTodoDto extends GlanceTodoRecord {
  sources: GlanceSourcePreview[];
}

export interface GlanceStateDto {
  status: GlanceStatus;
  windowHours: number;
  windowMaxMessages: number;
  windowStart: string;
  windowEnd: string;
  sourceCount: number;
  focusCount: number;
  normalCount: number;
  latestMessageAt: string | null;
  triggerReason: GlanceTriggerReason;
  triggerMessageId: string | null;
  report: GlanceReport | null;
  lastError: string | null;
  generation: number;
  updatedAt: string;
  lastSucceededAt: string | null;
}

export interface GlanceConfigDto {
  enabled: boolean;
  windowHours: number;
  maxMessages: number;
}

export interface GlanceResponse {
  state: GlanceStateDto;
  todos: GlanceTodoDto[];
  sources: Record<string, GlanceSourcePreview>;
  config: GlanceConfigDto;
}

export interface GlanceSummary {
  enabled: boolean;
  status: GlanceStatus;
  windowHours: number;
  windowMaxMessages: number;
  unreadInWindow: number;
  openTodos: number;
  importantCount: number;
  lastSucceededAt: string | null;
  updatedAt: string | null;
  lastError: string | null;
}

export interface GlanceTodoDraft {
  fingerprint: string;
  title: string;
  detail: string;
  priority: GlanceTodoPriority;
  dueAt: string | null;
  sourceMessageIds: string[];
  sourceThreadIds: string[];
}

export interface GlanceRefreshRequest {
  windowHours?: number;
}

export interface PatchGlanceTodoRequest {
  status: GlanceTodoStatus;
  markMessagesRead?: boolean;
}

export interface PatchGlanceTodoResponse {
  todo: GlanceTodoDto;
  markedReadCount: number;
}

export const GLANCE_WINDOW_ACTIONS: readonly Action[] = ["forward", "inbox"];
