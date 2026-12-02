import { useTranslation } from "react-i18next";
import appIconDark from "@/assets/app-icon-dark.png";
import appIconLight from "@/assets/app-icon-light.png";
import { useTheme } from "@/lib/theme";

export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  const { resolved } = useTheme();
  const iconSrc = resolved === "dark" ? appIconDark : appIconLight;

  return (
    <div className="flex items-center gap-2.5">
      <img
        src={iconSrc}
        alt={collapsed ? t("brand.name") : ""}
        width={36}
        height={36}
        decoding="async"
        draggable={false}
        className="h-9 w-9 shrink-0 rounded-[10px] object-contain select-none"
      />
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
