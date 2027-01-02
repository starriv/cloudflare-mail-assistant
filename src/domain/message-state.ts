import type { FollowUpStatus, MessageRecord } from "./types";

type Snoozable = Pick<
  MessageRecord,
  "direction" | "action" | "archivedAt" | "deletedAt" | "snoozedUntil"
>;

export function canSnooze(r: Snoozable): boolean {
  return (
    (r.direction ?? "inbound") === "inbound" &&
    (r.action === "forward" || r.action === "inbox") &&
    !r.archivedAt &&
    !r.deletedAt
  );
}

export function activeSnooze(r: Snoozable, now = Date.now()): string | null {
  if (!r.snoozedUntil || !canSnooze(r)) return null;
  const until = Date.parse(r.snoozedUntil);
  return until > now ? new Date(until).toISOString() : null;
}

// 仅在新邮件没有跟进状态时才使用分类建议。用户清除后的 none 也必须保留。
export function followUpStatus(r: MessageRecord): FollowUpStatus {
  if (r.direction === "outbound" || r.deletedAt) return "none";
  return r.followUp ?? (r.category === "action_required" && canSnooze(r) ? "pending" : "none");
}

export const FOLLOW_UP_TRANSITIONS = {
  follow_up: { from: ["none"], to: "pending" },
  reopen_follow_up: { from: ["done"], to: "pending" },
  complete_follow_up: { from: ["pending"], to: "done" },
  clear_follow_up: { from: ["pending", "done"], to: "none" },
} as const satisfies Record<string, { from: readonly FollowUpStatus[]; to: FollowUpStatus }>;

export type ExpectedFollowUps = Readonly<
  Record<string, (typeof FOLLOW_UP_TRANSITIONS.clear_follow_up.from)[number]>
>;
