import type { StatsResponse } from "@server/dashboard/contract";
import { cn } from "cn";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Tile } from "@/components/ui/tile";
import { resolveLocale } from "@/i18n";
import { type DayRow, dailyRows, niceScale, showDayLabel } from "@/lib/chart";
import { formatNumber, useDateFormat } from "@/lib/format";
import { actionLabel, SERIES, SERIES_COLOR } from "@/lib/labels";
import { POPUP_SURFACE } from "@/lib/motion";
import { RANGE_DAYS } from "@/lib/url-state";
import { SeriesSwatch } from "./series-swatch";

const shortDay = (day: string) => day.slice(5).replace("-", "/");

export function ChartLegend() {
  const { t } = useTranslation();
  return (
    <ul
      aria-label={t("overview.chart.legendAria")}
      className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12px] text-glaze-label"
    >
      {SERIES.map((a) => (
        <li key={a} className="inline-flex items-center gap-1.5 font-medium">
          <SeriesSwatch action={a} />
          {actionLabel(a)}
        </li>
      ))}
    </ul>
  );
}

export function DailyChart({ stats, className }: { stats: StatsResponse; className?: string }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const fmt = useDateFormat();
  const rows = useMemo(
    () => dailyRows(stats.daily, RANGE_DAYS[stats.range], stats.generatedAt, fmt.dayKey),
    [stats, fmt],
  );
  const scale = niceScale(Math.max(0, ...rows.map((r) => r.total)));
  const [active, setActive] = useState<number | null>(null);
  const tooltipId = useId();

  return (
    <Tile size="f" tone="white" className={cn("flex flex-col justify-between gap-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 font-glaze-display text-[17px] font-extrabold text-glaze-ink">
          {t("overview.chart.title")}
        </h2>
        <ChartLegend />
      </div>

      {rows.every((r) => r.total === 0) ? (
        <div className="grid h-[210px] place-items-center rounded-inner bg-glaze-soft text-[13.5px] text-glaze-subtle">
          {t("overview.chart.empty")}
        </div>
      ) : (
        <div className="grid h-[214px] grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] gap-x-2.5 pt-2">
          <div className="relative w-7" aria-hidden="true">
            {scale.ticks.map((v) => (
              <span
                key={v}
                className="absolute right-0 translate-y-1/2 font-glaze-mono text-[11px] leading-none text-glaze-subtle tabular-nums"
                style={{ bottom: `${(v / scale.max) * 100}%` }}
              >
                {formatNumber(v, locale)}
              </span>
            ))}
          </div>

          <div className="relative">
            {scale.ticks.map((v) => (
              <span
                key={v}
                aria-hidden="true"
                className="absolute inset-x-0 h-px bg-glaze-divider"
                style={{ bottom: `${(v / scale.max) * 100}%` }}
              />
            ))}
            <ol
              aria-label={t("overview.chart.barsAria")}
              className="relative m-0 flex h-full list-none items-stretch p-0"
            >
              {rows.map((r, i) => (
                <li key={r.day} className="flex min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label={`${shortDay(r.day)}: ${SERIES.map((a) => `${actionLabel(a)} ${r[a]}`).join(", ")}`}
                    aria-describedby={active === i ? tooltipId : undefined}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    onClick={() => setActive(active === i ? null : i)}
                    className="group flex h-full w-full cursor-pointer flex-col items-center justify-end rounded-[10px] px-0.5 transition-colors outline-none hover:bg-glaze-soft focus-visible:bg-glaze-active-bg focus-visible:ring-2 focus-visible:ring-glaze-accent"
                  >
                    <Bar row={r} max={scale.max} />
                  </button>
                </li>
              ))}
            </ol>
            {active !== null && rows[active] && (
              <DayTooltip
                id={tooltipId}
                row={rows[active]}
                index={active}
                count={rows.length}
                locale={locale}
              />
            )}
          </div>

          <span />
          <ol aria-hidden="true" className="m-0 flex list-none p-0 pt-2">
            {rows.map((r, i) => (
              <li
                key={r.day}
                className="min-w-0 flex-1 text-center font-glaze-mono text-[11px] whitespace-nowrap text-glaze-subtle tabular-nums"
              >
                {showDayLabel(i, rows.length) ? shortDay(r.day) : ""}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Tile>
  );
}

function Bar({ row, max }: { row: DayRow; max: number }) {
  const visible = SERIES.filter((a) => row[a] > 0);
  return (
    <span
      className="flex w-full max-w-7 flex-col-reverse gap-0.5"
      style={{ height: `${(row.total / max) * 100}%` }}
    >
      {visible.map((a, j) => (
        <span
          key={a}
          className={cn("min-h-px w-full", j === visible.length - 1 && "rounded-t-[6px]")}
          style={{ flexGrow: row[a], flexBasis: 0, backgroundColor: SERIES_COLOR[a] }}
        />
      ))}
    </span>
  );
}

function DayTooltip({
  id,
  row,
  index,
  count,
  locale,
}: {
  id: string;
  row: DayRow;
  index: number;
  count: number;
  locale: ReturnType<typeof resolveLocale>;
}) {
  const { t } = useTranslation();
  const center = ((index + 0.5) / count) * 100;
  const leftHalf = center <= 50;
  return (
    <div
      id={id}
      role="tooltip"
      className={cn(
        "pointer-events-none absolute top-0 z-20 min-w-[164px] px-3.5 py-2.5 text-[12px]",
        POPUP_SURFACE,
      )}
      style={leftHalf ? { left: `${center}%` } : { right: `${100 - center}%` }}
    >
      <div className="mb-1.5 font-glaze-display font-bold text-glaze-ink">
        {t("overview.chart.tooltipTotal", {
          day: row.day.replaceAll("-", "/"),
          count: formatNumber(row.total, locale),
        })}
      </div>
      <div className="flex flex-col gap-1">
        {SERIES.map((a) => (
          <div key={a} className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-glaze-label">
              <SeriesSwatch action={a} />
              {actionLabel(a)}
            </span>
            <span className="font-glaze-mono font-semibold text-glaze-ink tabular-nums">
              {formatNumber(row[a], locale)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
