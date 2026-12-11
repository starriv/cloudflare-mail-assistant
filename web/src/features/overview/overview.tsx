import type { StatsResponse } from "@server/dashboard/contract";
import { useTranslation } from "react-i18next";
import { Grid } from "@/components/ui/grid";
import { Tile } from "@/components/ui/tile";
import { categoryHue, categoryLabel, pathHue, pathLabel } from "@/lib/labels";
import { BreakdownList } from "./breakdown-list";
import { DailyChart } from "./daily-chart";
import { GlanceStatusCard } from "./glance-status-card";

export function OverviewPanels({ stats }: { stats: StatsResponse }) {
  const { t } = useTranslation();

  return (
    <Grid>
      <DailyChart stats={stats} className="col-span-full lg:col-span-3" />

      <GlanceStatusCard stats={stats} />

      <Tile size="w" tone="white" className="flex flex-col justify-start gap-4">
        <h2 className="m-0 font-glaze-display text-[16.5px] font-extrabold text-glaze-ink">
          {t("overview.byCategory")}
        </h2>
        <BreakdownList
          items={stats.byCategory.map((c) => ({
            key: c.category ?? "none",
            label: categoryLabel(c.category),
            count: c.count,
            hue: c.category ? categoryHue(c.category) : "sky",
          }))}
        />
      </Tile>

      <Tile size="w" tone="white" className="flex flex-col justify-start gap-4">
        <h2 className="m-0 font-glaze-display text-[16.5px] font-extrabold text-glaze-ink">
          {t("overview.byPath")}
        </h2>
        <BreakdownList
          items={stats.byPath.map((p) => ({
            key: p.path,
            label: pathLabel(p.path),
            count: p.count,
            hue: pathHue(p.path),
          }))}
        />
      </Tile>
    </Grid>
  );
}
