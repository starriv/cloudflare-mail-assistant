import { Tray } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { IconTile } from "@/components/ui/icon-tile";

export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2.5">
      <IconTile hue="periwinkle" size="sm" radius="app" className="shrink-0">
        <Tray size={18} weight="duotone" aria-hidden="true" />
      </IconTile>
      {!collapsed && (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-glaze-display text-[15px] leading-tight font-extrabold text-glaze-ink">
            {t("brand.name")}
          </span>
          <span className="truncate text-[11px] font-medium text-glaze-subtle">
            {t("brand.subtitle")}
          </span>
        </div>
      )}
    </div>
  );
}
