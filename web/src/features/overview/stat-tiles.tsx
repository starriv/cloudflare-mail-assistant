import {
  ArrowRight,
  EnvelopeSimple,
  EnvelopeSimpleOpen,
  Sparkle,
  Tray,
} from "@phosphor-icons/react";
import type { StatsResponse } from "@server/dashboard/contract";
import { cn } from "cn";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { resolveLocale } from "@/i18n";
import { formatNumber } from "@/lib/format";
import { onOverviewLink, overviewMailUrl } from "./overview-mail";

const metricClass =
  "@container group/metric flex h-full min-w-0 flex-col justify-center gap-2 rounded-inner px-3 py-3 sm:px-4 sm:py-3.5";

export function StatTiles({ stats }: { stats: StatsResponse | undefined }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const scopeId = useId();
  const metrics = [
    {
      label: t("mailbox.unread"),
      icon: EnvelopeSimple,
      count: stats?.unread,
      filter: { readStatus: "unread" },
    },
    {
      label: t("mailbox.read"),
      icon: EnvelopeSimpleOpen,
      count: stats && stats.total - stats.unread,
      filter: { readStatus: "read" },
    },
    {
      label: t("overview.kpi.forward"),
      icon: Sparkle,
      count: stats?.byAction.forward,
      filter: { outcome: "forward" },
    },
    { label: t("overview.kpi.total"), icon: Tray, count: stats?.total, filter: {} },
  ] as const;

  return (
    <nav
      aria-label={t("overview.kpi.label")}
      aria-describedby={scopeId}
      className="@container rounded-tile border border-glaze-pill bg-glaze-card p-2 sm:p-2.5"
    >
      <span id={scopeId} className="sr-only">
        {t("overview.kpi.scope")}
      </span>
      <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1 p-0 @min-[580px]:grid-cols-4">
        {metrics.map(({ label, icon: Icon, count, filter }, i) => {
          const value = count === undefined ? "—" : formatNumber(count, locale);
          const content = (
            <>
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-glaze-muted">
                <Icon size={17} aria-hidden="true" />
                {label}
                {stats && (
                  <ArrowRight
                    aria-hidden="true"
                    size={15}
                    className="ms-auto text-glaze-label opacity-0 transition-opacity group-hover/metric:opacity-100 group-focus-visible/metric:opacity-100 pointer-coarse:opacity-60"
                  />
                )}
              </span>
              <span
                className="font-glaze-display text-[28px] leading-none font-bold tracking-[-0.025em] text-glaze-ink tabular-nums sm:text-[32px]"
                style={
                  value.length > 4 ? { fontSize: `min(2rem, ${145 / value.length}cqi)` } : undefined
                }
              >
                {value}
              </span>
            </>
          );
          return (
            <li key={label} className="relative min-w-0">
              {i !== 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-y-3 -start-2 w-px bg-glaze-divider",
                    i === 2 && "hidden @min-[580px]:block",
                  )}
                />
              )}
              {stats ? (
                <a
                  href={overviewMailUrl(stats.range, filter)}
                  onClick={onOverviewLink}
                  className={cn(
                    metricClass,
                    "glaze-focus no-underline transition-colors hover:bg-glaze-soft focus-visible:bg-glaze-soft active:bg-glaze-pill",
                  )}
                >
                  {content}
                </a>
              ) : (
                <div className={metricClass}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
