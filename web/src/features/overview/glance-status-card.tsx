import { Sparkle } from "@phosphor-icons/react";
import type { StatsResponse } from "@server/dashboard/contract";
import { useTranslation } from "react-i18next";
import { Tile } from "@/components/ui/tile";
import { formatGlanceRange } from "@/features/glance/format-range";
import { resolveLocale } from "@/i18n";
import { formatNumber, formatPercent, useDateFormat } from "@/lib/format";
import { PAGE_PATH } from "@/lib/url-state";
import { onOverviewLink } from "./overview-mail";

export function GlanceStatusCard({ stats }: { stats: StatsResponse }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const fmt = useDateFormat();
  const { glanceSummary } = stats;
  const destination = glanceSummary.openTodos
    ? `${PAGE_PATH.glance}?panel=todos`
    : PAGE_PATH.glance;
  const escShare = stats.total ? formatPercent(stats.escalated / stats.total, locale) : "0%";

  return (
    <Tile size="s" tone="white" className="flex flex-col justify-between gap-4">
      <div className="flex items-center justify-between gap-2 text-[14px] font-bold text-glaze-ink">
        <a
          href={destination}
          onClick={onOverviewLink}
          className="text-inherit no-underline outline-none after:absolute after:inset-0 after:rounded-tile after:transition-colors hover:after:bg-glaze-ink/[0.035] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-glaze-accent active:after:bg-glaze-ink/[0.06]"
        >
          {t("overview.glanceCard.title")}
        </a>
        <Sparkle size={18} weight="duotone" className="text-glaze-active-icon" aria-hidden="true" />
      </div>

      <div className="flex items-baseline gap-2">
        <span className="font-glaze-display text-[44px] leading-none font-extrabold tracking-[-0.03em] text-glaze-ink tabular-nums">
          {formatNumber(glanceSummary.openTodos, locale)}
        </span>
        <span className="text-[13px] font-semibold text-glaze-muted">
          {t("overview.glanceCard.unit")}
        </span>
      </div>

      <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 rounded-inner bg-glaze-soft px-3.5 py-3 text-[12px]">
        <dt className="text-glaze-muted">
          {t("overview.glanceCard.windowUnread", {
            range: formatGlanceRange(glanceSummary.windowHours, t),
          })}
        </dt>
        <dd className="m-0 truncate text-right font-glaze-mono font-semibold text-glaze-ink tabular-nums">
          {formatNumber(glanceSummary.unreadInWindow, locale)}
          {glanceSummary.unreadInWindow >= glanceSummary.windowMaxMessages ? "+" : ""}
        </dd>
        <dt className="text-glaze-muted">{t("overview.glanceCard.lastGlance")}</dt>
        <dd className="m-0 truncate text-right font-medium text-glaze-ink">
          {glanceSummary.lastSucceededAt
            ? fmt.short(glanceSummary.lastSucceededAt)
            : t("overview.glanceCard.neverRun")}
        </dd>
        <dt className="text-glaze-muted">{t("overview.glanceCard.aiReview")}</dt>
        <dd className="m-0 truncate text-right font-glaze-mono font-semibold text-glaze-ink tabular-nums">
          {formatNumber(stats.escalated, locale)} ({escShare})
        </dd>
      </dl>
    </Tile>
  );
}
