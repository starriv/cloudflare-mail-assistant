import { Clock } from "@phosphor-icons/react";
import type { StatsResponse } from "@server/dashboard/contract";
import { useTranslation } from "react-i18next";
import { Tile } from "@/components/ui/tile";
import { resolveLocale } from "@/i18n";
import { formatNumber, formatPercent, useDateFormat } from "@/lib/format";

export function QueueSummary({ stats }: { stats: StatsResponse }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const fmt = useDateFormat();
  const { queue } = stats;
  const escShare = stats.total ? formatPercent(stats.escalated / stats.total, locale) : "0%";

  return (
    <Tile size="s" tone="white" className="flex flex-col justify-between gap-4">
      <div className="flex items-center justify-between gap-2 text-[14px] font-bold text-glaze-ink">
        <span>{t("overview.queue.title")}</span>
        <Clock size={18} weight="duotone" className="text-glaze-active-icon" aria-hidden="true" />
      </div>

      <div className="flex items-baseline gap-2">
        <span className="font-glaze-display text-[44px] leading-none font-extrabold tracking-[-0.03em] text-glaze-ink tabular-nums">
          {formatNumber(queue.pending, locale)}
        </span>
        <span className="text-[13px] font-semibold text-glaze-muted">
          {t("overview.queue.unit")}
        </span>
      </div>

      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-inner bg-glaze-soft px-3.5 py-3 text-[12px]">
        <dt className="text-glaze-muted">{t("overview.queue.lastDigest")}</dt>
        <dd className="m-0 truncate text-right font-medium text-glaze-ink">
          {queue.lastDigestAt ? fmt.short(queue.lastDigestAt) : t("overview.queue.neverRun")}
        </dd>
        <dt className="text-glaze-muted">{t("overview.queue.aiReview")}</dt>
        <dd className="m-0 truncate text-right font-glaze-mono font-semibold text-glaze-ink tabular-nums">
          {formatNumber(stats.escalated, locale)} ({escShare})
        </dd>
        <dt className="text-glaze-muted">{t("overview.updatedAt", { time: "" }).trim()}</dt>
        <dd className="m-0 truncate text-right font-glaze-mono text-glaze-label">
          {fmt.time(stats.generatedAt)}
        </dd>
      </dl>
    </Tile>
  );
}
