import { Info } from "@phosphor-icons/react";
import type * as React from "react";
import { Popover } from "@/components/ui/popover";

export function InfoTip({
  label = "说明",
  children,
}: {
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <Popover
      side="top"
      align="center"
      className="w-72 p-4 text-[13px] leading-5 text-glaze-label"
      trigger={
        <button
          type="button"
          aria-label={label}
          className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-glaze-subtle transition-colors outline-none hover:bg-glaze-pill hover:text-glaze-ink focus-visible:ring-2 focus-visible:ring-glaze-accent"
        >
          <Info size={14} weight="bold" aria-hidden="true" />
        </button>
      }
    >
      {children}
    </Popover>
  );
}
