import type { Action, AuthStatus, Category, StoredAction } from "@server/domain/types";
import { CATEGORY_ORDER } from "@server/render/labels";
import i18n from "@/i18n";
import { HUE_PALETTES, type Hue, type Status } from "@/lib/tokens";

export { CATEGORY_ORDER };

export const SERIES: readonly Action[] = ["forward", "digest", "quarantine"];

export const ACTION_STATUS: Record<Action, Status> = {
  forward: "info",
  digest: "normal",
  quarantine: "error",
};

export const STORED_ACTION_STATUS: Record<StoredAction, Status> = {
  forward: "info",
  digest: "normal",
  quarantine: "error",
  sent: "normal",
};

export const ACTION_HUE: Record<Action, Hue> = {
  forward: "sky",
  digest: "peach",
  quarantine: "coral",
};

export const SERIES_COLOR: Record<Action, string> = {
  forward: HUE_PALETTES.sky[500],
  digest: HUE_PALETTES.peach[500],
  quarantine: HUE_PALETTES.coral[500],
};

export const CATEGORY_HUE: Record<Category, Hue> = {
  verification: "periwinkle",
  action_required: "peach",
  personal: "sky",
  transaction: "mint",
  notification: "aqua",
  newsletter: "lilac",
  promotion: "lemon",
  spam: "rose",
  phishing: "coral",
};

export function authStatusTone(s: AuthStatus): Status {
  if (s === "pass") return "normal";
  if (s === "fail" || s === "softfail") return "error";
  return "disabled";
}

const PATH_HUE: Record<string, Hue> = {
  clairic: "aqua",
  "clairic+llm": "periwinkle",
  llm: "lilac",
  rule: "mint",
  fallback: "peach",
  user: "sky",
  unknown: "lemon",
};

const KNOWN_PATHS = new Set([
  "clairic",
  "clairic+llm",
  "llm",
  "rule",
  "fallback",
  "user",
  "unknown",
]);

export function pathLabel(path: string): string {
  if (KNOWN_PATHS.has(path)) {
    return i18n.t(`domain.paths.${path as "clairic"}`);
  }
  return path;
}

export function pathHue(path: string): Hue {
  return PATH_HUE[path] ?? "sky";
}

export function categoryLabel(c: Category | null): string {
  return c ? i18n.t(`domain.categories.${c}`) : i18n.t("domain.categories.unclassified");
}

export function categoryHue(c: Category): Hue {
  return CATEGORY_HUE[c] ?? "sky";
}

export function actionLabel(a: Action): string {
  return i18n.t(`domain.actions.${a}`);
}

export function storedActionLabel(a: StoredAction): string {
  return i18n.t(`domain.actions.${a}`);
}

export function authLabel(s: AuthStatus): string {
  return i18n.t(`domain.auth.${s}`);
}
