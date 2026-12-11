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
  const lowCount = report.lowPriorityGroups.reduce((sum, g) => sum + g.count, 0);

  return (
    <section
      aria-label={t("glance.overviewTitle")}
      className="flex flex-col gap-3.5 rounded-tile bg-(--glaze-periwinkle-50) p-5 sm:p-6"
    >
      <div className="flex items-center gap-2 text-[13px] font-bold text-(--glaze-periwinkle-700)">
        <Sparkle size={16} weight="fill" aria-hidden="true" />
        <span>{t("glance.overviewTitle")}</span>
      </div>

      <p className="m-0 text-[14.5px] leading-relaxed font-medium text-(--glaze-periwinkle-900)">
        {report.overview}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onJumpSection?.("important")}
          className={`inline-flex cursor-pointer items-center border-0 bg-transparent p-0 ${PRESS_CLASS}`}
        >
          <HueTag hue="coral" size="sm">
            {t("glance.counts.important", { count: report.importantItems.length })}
          </HueTag>
        </button>

        <button
          type="button"
          onClick={() => onJumpSection?.("normal")}
          className={`inline-flex cursor-pointer items-center border-0 bg-transparent p-0 ${PRESS_CLASS}`}
        >
          <HueTag hue="sky" size="sm">
            {t("glance.counts.normal", { count: report.normalItems.length })}
          </HueTag>
        </button>

        <button
          type="button"
          onClick={() => onJumpSection?.("low")}
          className={`inline-flex cursor-pointer items-center border-0 bg-transparent p-0 ${PRESS_CLASS}`}
        >
          <HueTag hue="periwinkle" tone="neutral" size="sm">
            {t("glance.counts.low", { count: lowCount })}
          </HueTag>
        </button>
      </div>
    </section>
  );
}
