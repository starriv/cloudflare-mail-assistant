import type { InboundMailboxView } from "@server/api/contract";
import type { StatsResponse } from "@server/dashboard/contract";
import { useTranslation } from "react-i18next";
import { KpiStripCard, type KpiStripMetric } from "@/components/cards/kpi-strip-card";
import { Tile } from "@/components/ui/tile";
import { resolveLocale } from "@/i18n";
import { formatNumber, formatPercent } from "@/lib/format";
import { navigate, PAGE_PATH, serializeMailboxState } from "@/lib/url-state";

export function StatTiles({ stats }: { stats: StatsResponse | undefined }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);

  if (!stats) {
    const placeholders = [
      t("overview.kpi.total"),
      t("overview.kpi.forward"),
      t("overview.kpi.inbox"),
      t("overview.kpi.quarantine"),
    ];
    return (
      <Tile size="f" tone="white" padding="compact">
        <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
          {placeholders.map((label, i) => (
            <div key={label} className={i > 0 ? "lg:border-l lg:border-glaze-divider lg:pl-6" : ""}>
              <span className="text-[13px] font-medium text-glaze-muted">{label}</span>
              <div className="mt-2 font-glaze-display text-[34px] leading-none font-extrabold text-glaze-border">
                —
              </div>
            </div>
          ))}
        </div>
      </Tile>
    );
  }

  const openMessages = (view: InboundMailboxView) =>
    navigate(
      `${PAGE_PATH.messages}${serializeMailboxState({
        view,
        q: "",
        category: "",
        hasKeyInfo: "",
        unreadOnly: false,
        id: "",
      })}`,
    );

  const share = (n: number) => (stats.total ? formatPercent(n / stats.total, locale) : "0%");
  const metrics: KpiStripMetric[] = [
    {
      label: t("overview.kpi.total"),
      value: formatNumber(stats.total, locale),
      delta: stats.escalated
        ? t("overview.kpi.reviewedCount", { count: formatNumber(stats.escalated, locale) })
        : t("overview.kpi.allNormal"),
      status: stats.fallback > 0 ? "warning" : "info",
      sub: stats.fallback
        ? t("overview.kpi.fallbackNote", { count: formatNumber(stats.fallback, locale) })
        : "",
      onClick: () => openMessages("all"),
    },
    {
      label: t("overview.kpi.forward"),
      value: formatNumber(stats.byAction.forward, locale),
      delta: share(stats.byAction.forward),
      status: "info",
      sub: "",
      onClick: () => openMessages("focus"),
    },
    {
      label: t("overview.kpi.inbox"),
      value: formatNumber(stats.byAction.inbox, locale),
      delta: share(stats.byAction.inbox),
      status: "normal",
      sub: "",
      onClick: () => openMessages("inbox"),
    },
    {
      label: t("overview.kpi.quarantine"),
      value: formatNumber(stats.byAction.quarantine, locale),
      delta: share(stats.byAction.quarantine),
      status: stats.byAction.quarantine > 0 ? "warning" : "disabled",
      sub: "",
      onClick: () => openMessages("quarantine"),
    },
  ];

  return <KpiStripCard metrics={metrics} tone="white" />;
}
