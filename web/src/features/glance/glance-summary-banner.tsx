import { Sparkle } from "@phosphor-icons/react";
import type { GlanceReport } from "@server/api/contract";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";

export interface GlanceSummaryBannerProps {
  report: GlanceReport;
  onJumpSection?: (section: "important" | "normal" | "low") => void;
}

export function GlanceSummaryBanner({ report, onJumpSection }: GlanceSummaryBannerProps) {
  const { t } = useTranslation();
  const groups = [
    { section: "important", count: report.importantItems.length, hue: "coral" },
    { section: "normal", count: report.normalItems.length, hue: "sky" },
    {
      section: "low",
      count: report.lowPriorityGroups.reduce((sum, g) => sum + g.count, 0),
      hue: "periwinkle",
    },
  ] as const;
  const visible = groups.filter(({ count }) => count > 0);

  const overview = report.overview.trim();
  if (!overview && visible.length === 0) return null;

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

      {visible.length > 0 && (
        <div
          className={
            overview
              ? "flex flex-wrap items-center gap-2 pl-6.5"
              : "flex flex-wrap items-center gap-2"
          }
        >
          {visible.map(({ section, count, hue }) => {
            const label = t(`glance.counts.${section}`, { count });
            return onJumpSection ? (
              <Button
                key={section}
                type="button"
                variant={section === "low" ? "secondary" : "soft"}
                hue={hue}
                size="sm"
                onClick={() => onJumpSection(section)}
                className="pointer-coarse:h-10"
              >
                {label}
              </Button>
            ) : (
              <HueTag
                key={section}
                hue={hue}
                tone={section === "low" ? "neutral" : "soft"}
                size="sm"
              >
                {label}
              </HueTag>
            );
          })}
        </div>
      )}
    </section>
  );
}
