import { z } from "zod";

export const WebhookSecret = z
  .string()
  .trim()
  .max(256)
  .regex(/^whsec_[A-Za-z0-9+/]{20,}={0,2}$/)
  .refine((s) => {
    try {
      return atob(s.slice(6)).length >= 16;
    } catch {
      return false;
    }
  });

export const OutboundUpdate = z
  .object({
    provider: z.enum(["cloudflare", "resend"]),
    apiKey: z
      .string()
      .trim()
      .max(256)
      .regex(/^re_[!-~]+$/)
      .optional(),
    webhookSecret: WebhookSecret.optional(),
    clearWebhook: z.boolean().optional(),
    baseVersion: z.number().int().nonnegative(),
    clearKey: z.boolean().optional(),
  })
  .strict()
  .refine((v) => (v.provider === "resend" ? !v.clearKey : !v.apiKey && !v.webhookSecret))
  .refine((v) => !(v.clearWebhook && v.webhookSecret));

export type OutboundUpdate = z.infer<typeof OutboundUpdate>;
export type OutboundProvider = OutboundUpdate["provider"];

export interface OutboundStatus {
  provider: OutboundProvider | null;
  keySource: "worker" | "dashboard" | "missing" | "unreadable";
  webhookSource: OutboundStatus["keySource"];
  canStoreKey: boolean;
  version: number;
}

export const ResendResult = z.enum([
  "connected",
  "local",
  "cancelled",
  "expired",
  "permission",
  "domain",
  "hook",
  "limit",
  "conflict",
  "migration",
  "failed",
  "cleanup",
]);
export type ResendResult = z.infer<typeof ResendResult>;

export function isLoopback(hostname: string) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}
