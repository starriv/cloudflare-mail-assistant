import { ArrowUpRight } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { resolveLocale } from "@/i18n";
import { formatNumber, formatPercent } from "@/lib/format";
import { HUE_PALETTES, type Hue } from "@/lib/tokens";
import { onOverviewLink } from "./overview-mail";

export interface BreakdownItem {
  key: string;
  href?: string;
  label: string;
  count: number;
  hue?: Hue;
}

export function BreakdownList({ items, total }: { items: BreakdownItem[]; total: number }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  if (!items.length) {
    return <p className="m-0 py-4 text-[13.5px] text-glaze-subtle">{t("common.none")}</p>;
  }
  return (
    <ul className="-mx-2.5 -my-1.5 flex list-none flex-col p-0">
      {items.map(({ key, href, label, count, hue }) => {
        const share = total > 0 ? count / total : 0;
        const row = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className="inline-flex min-w-0 items-center gap-1 text-[13.5px] font-medium text-glaze-ink [overflow-wrap:anywhere]">
                {label}
                {href && <ArrowUpRight className="shrink-0" size={13} aria-hidden="true" />}
              </span>
              <span className="shrink-0 font-glaze-mono text-[12px] font-semibold text-glaze-label tabular-nums">
                <span className="mr-2 font-normal text-glaze-subtle">
                  {formatPercent(share, locale)}
                </span>{" "}
                {formatNumber(count, locale)}
              </span>
            </span>
            <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-glaze-pill">
              <span
                className="block h-full rounded-full"
                style={{
                  width: `${share * 100}%`,
                  backgroundColor: HUE_PALETTES[hue ?? "periwinkle"][500],
                }}
              />
            </span>
          </>
        );
        return (
          <li key={key}>
            {href ? (
              <a
                href={href}
                onClick={onOverviewLink}
                className="glaze-focus flex flex-col gap-1.5 rounded-item px-2.5 py-1.5 no-underline transition-colors hover:bg-glaze-soft focus-visible:bg-glaze-soft active:bg-glaze-pill"
              >
                {row}
              </a>
            ) : (
              <div className="flex flex-col gap-1.5 px-2.5 py-1.5">{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
