import { Sparkle } from "@phosphor-icons/react";
import type { GlanceReport } from "@server/api/contract";
import { useTranslation } from "react-i18next";
import { HueTag } from "@/components/ui/hue-tag";
import { PRESS_CLASS } from "@/lib/motion";

export interface GlanceSummaryBannerProps {
  report: GlanceReport;
  onJumpSection?: (section: "important" | "normal" | "low") => void;
}

export function GlanceSummaryBanner({ report, onJumpSection }: GlanceSummaryBannerProps) {
  const { t } = useTranslation();
  const importantCount = report.importantItems.length;
  const normalCount = report.normalItems.length;
  const lowCount = report.lowPriorityGroups.reduce((sum, g) => sum + g.count, 0);
  const hasPills = importantCount > 0 || normalCount > 0 || lowCount > 0;

  const overview = report.overview.trim();
  if (!overview && !hasPills) return null;

  return (
    <section
      aria-label={t("glance.overviewTitle")}
      className="flex flex-col gap-3 rounded-tile bg-(--glaze-periwinkle-50) px-5 py-4"
    >
      {overview && (
        <div className="flex items-start gap-2.5">
          <Sparkle
            size={16}
            weight="fill"
            className="mt-1 shrink-0 text-(--glaze-periwinkle-700)"
            aria-hidden="true"
          />
          <p className="m-0 text-[14.5px] leading-relaxed font-medium text-(--glaze-periwinkle-900)">
            {overview}
          </p>
        </div>
      )}

      {hasPills && (
        <div
          className={
            overview
              ? "flex flex-wrap items-center gap-2 pl-6.5"
              : "flex flex-wrap items-center gap-2"
          }
        >
          {importantCount > 0 && (
            <button
              type="button"
              onClick={() => onJumpSection?.("important")}
              className={`inline-flex cursor-pointer items-center border-0 bg-transparent p-0 ${PRESS_CLASS}`}
            >
              <HueTag hue="coral" size="sm">
                {t("glance.counts.important", { count: importantCount })}
              </HueTag>
            </button>
          )}

          {normalCount > 0 && (
            <button
              type="button"
              onClick={() => onJumpSection?.("normal")}
              className={`inline-flex cursor-pointer items-center border-0 bg-transparent p-0 ${PRESS_CLASS}`}
            >
              <HueTag hue="sky" size="sm">
                {t("glance.counts.normal", { count: normalCount })}
              </HueTag>
            </button>
          )}

          {lowCount > 0 && (
            <button
              type="button"
              onClick={() => onJumpSection?.("low")}
              className={`inline-flex cursor-pointer items-center border-0 bg-transparent p-0 ${PRESS_CLASS}`}
            >
              <HueTag hue="periwinkle" tone="neutral" size="sm">
                {t("glance.counts.low", { count: lowCount })}
              </HueTag>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
