import { ArrowSquareOut } from "@phosphor-icons/react";
import type { GlanceSourcePreview } from "@server/api/contract";
import { useTranslation } from "react-i18next";

export function GlanceSourceButton({
  source,
  onOpenMessage,
  showUnread,
  standalone,
}: {
  source: GlanceSourcePreview;
  onOpenMessage: (id: string) => void;
  showUnread?: boolean;
  standalone?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={() => onOpenMessage(source.id)}
      title={source.subject || t("common.noSubject")}
      className="glaze-focus inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full bg-glaze-card px-2.5 py-1 text-xs text-glaze-ink transition-colors enabled-hover:bg-glaze-line pointer-coarse:min-h-10"
    >
      {standalone && (
        <ArrowSquareOut size={12} weight="bold" aria-hidden="true" className="shrink-0" />
      )}
      {showUnread && !source.isRead && (
        <span className="size-1.5 shrink-0 rounded-full bg-glaze-accent" aria-hidden="true" />
      )}
      <span className="truncate">
        {source.subject || t(standalone ? "glance.viewMail" : "common.noSubject")}
      </span>
    </button>
  );
}
