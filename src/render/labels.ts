import type { Action, AuthStatus, Category, Importance } from "../domain/types";
import type { Tone } from "./ui/tokens";

export const CATEGORY_LABEL: Record<Category, string> = {
  verification: "验证码",
  action_required: "待处理",
  personal: "个人",
  transaction: "交易",
  notification: "通知",
  newsletter: "订阅",
  promotion: "推广",
  spam: "垃圾",
  phishing: "钓鱼",
};

export const CATEGORY_ORDER: Category[] = [
  "action_required",
  "personal",
  "verification",
  "transaction",
  "notification",
  "newsletter",
  "promotion",
  "spam",
  "phishing",
];

export const IMPORTANCE_LABEL: Record<Importance, string> = {
  high: "高",
  normal: "中",
  low: "低",
};

export const ACTION_LABEL: Record<Action, string> = {
  forward: "即时推送",
  digest: "收进日报",
  quarantine: "已隔离",
};

export function authLabel(s: AuthStatus): string {
  switch (s) {
    case "pass":
      return "通过";
    case "fail":
      return "失败";
    case "softfail":
      return "软失败";
    case "none":
      return "无";
    case "unknown":
      return "未知";
    default:
      return s;
  }
}

export const CATEGORY_TONE: Record<Category, Tone> = {
  verification: "info",
  action_required: "warning",
  personal: "info",
  transaction: "success",
  notification: "neutral",
  newsletter: "neutral",
  promotion: "neutral",
  spam: "danger",
  phishing: "danger",
};

export const IMPORTANCE_TONE: Record<Importance, Tone> = {
  high: "warning",
  normal: "neutral",
  low: "neutral",
};

export function authTone(s: AuthStatus): Tone {
  if (s === "pass") return "success";
  if (s === "fail" || s === "softfail") return "danger";
  return "neutral";
}

export function resolvedByLabel(resolvedBy: string | undefined): string {
  switch (resolvedBy) {
    case "clairic":
      return "Clairic 判定";
    case "llm":
      return "通用模型判定";
    case "clairic+llm":
      return "Clairic 初判，通用模型复核";
    default:
      return "AI 判定";
  }
}
