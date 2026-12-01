import { useTranslation } from "react-i18next";
import { Progress } from "@/components/ui/progress";
import { resolveLocale } from "@/i18n";
import { formatNumber } from "@/lib/format";
import type { Hue } from "@/lib/tokens";

export interface BreakdownItem {
  key: string;
  label: string;
  count: number;
  hue?: Hue;
}

export function BreakdownList({ items }: { items: BreakdownItem[] }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  if (!items.length) {
    return <p className="m-0 py-4 text-[13.5px] text-glaze-subtle">{t("common.none")}</p>;
  }
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {items.map((i) => (
        <li key={i.key} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate text-[13.5px] font-medium text-glaze-ink">{i.label}</span>
            <span className="font-glaze-mono text-[12px] font-semibold text-glaze-label tabular-nums">
              {formatNumber(i.count, locale)}
            </span>
          </div>
          <Progress
            value={Math.max(2, Math.round((i.count / max) * 100))}
            hue={i.hue ?? "periwinkle"}
            height="sm"
          />
        </li>
      ))}
    </ul>
  );
}
