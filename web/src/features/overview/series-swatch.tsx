import type { Action } from "@server/domain/types";
import { SERIES_COLOR } from "@/lib/labels";

export function SeriesSwatch({ action }: { action: Action }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: SERIES_COLOR[action] }}
    />
  );
}
