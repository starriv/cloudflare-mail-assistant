import type { TFunction } from "i18next";

export function formatGlanceRange(hours: number, t: TFunction): string {
  if (hours >= 48 && hours % 24 === 0) {
    return t("glance.windowPresetDays", { days: hours / 24 });
  }
  return t("glance.windowPreset", { hours });
}
