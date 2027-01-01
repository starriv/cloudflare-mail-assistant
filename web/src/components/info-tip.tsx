import { Info } from "@phosphor-icons/react";
import type * as React from "react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function InfoTip({ label, children }: { label?: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={label ?? t("common.info")}
            className="glaze-hit-area inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-glaze-subtle [--glaze-hit-size:32px] transition-colors outline-none hover:bg-glaze-pill hover:text-glaze-ink focus-visible:ring-2 focus-visible:ring-glaze-accent data-popup-open:bg-glaze-pill data-popup-open:text-glaze-ink"
          >
            <Info size={14} weight="bold" aria-hidden="true" />
          </button>
        }
      />
      <PopoverContent
        side="top"
        align="center"
        className="w-72 max-w-[calc(100vw-24px)] p-4 text-sm text-glaze-n700"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
