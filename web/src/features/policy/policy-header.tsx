import { ArrowCounterClockwise, ClockCounterClockwise, Warning } from "@phosphor-icons/react";
import type { PolicyKind, VersionMeta } from "@server/dashboard/contract";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";
import { useDateFormat } from "@/lib/format";

export interface PolicyHeaderProps {
  kind: PolicyKind;
  version: VersionMeta | null;
  invalid: boolean;
  loadedFrom: string | null;
  onHistory: () => void;
  onDefaults: () => void;
  leading?: ReactNode;
  actions?: ReactNode;
}

export function PolicyHeader({
  version,
  invalid,
  loadedFrom,
  onHistory,
  onDefaults,
  leading,
  actions,
}: PolicyHeaderProps) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-tile bg-glaze-card px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5" aria-live="polite">
          {leading}
          <HueTag hue={version ? "periwinkle" : "sky"} size="sm">
            {version
              ? t("policy.activeVersion", { version: version.version })
              : t("policy.defaultConfig")}
          </HueTag>
          {version && !leading && (
            <span className="truncate text-[12.5px] text-glaze-muted">
              {fmt.short(version.createdAt)}
              {version.note ? ` · ${version.note}` : ""}
            </span>
          )}
          {loadedFrom && (
            <HueTag hue="lemon" size="sm">
              {t("policy.loadedUnsaved", { label: loadedFrom })}
            </HueTag>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <Button variant="secondary" size="sm" onClick={onHistory}>
            <ClockCounterClockwise aria-hidden="true" size={15} weight="bold" />
            {t("policy.history")}
          </Button>
          <Button variant="ghost" size="sm" onClick={onDefaults}>
            <ArrowCounterClockwise aria-hidden="true" size={15} weight="bold" />
            {t("policy.restoreDefaults")}
          </Button>
        </div>
      </div>

      {invalid && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-inner bg-glaze-warn-bg px-4 py-3 text-[13px] font-medium text-glaze-warn-fg"
        >
          <Warning aria-hidden="true" size={17} weight="fill" className="shrink-0" />
          <span>{t("policy.invalidBanner")}</span>
        </div>
      )}
    </div>
  );
}
