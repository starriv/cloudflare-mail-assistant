import { Moon, Sun } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useTheme } from "@/lib/theme";

export function ThemeToggle() {
  const { t } = useTranslation();
  const { resolved, preference, toggle } = useTheme();
  const isDark = resolved === "dark";
  const nextLabel = isDark ? t("header.themeToLight") : t("header.themeToDark");
  const tip =
    preference === "system"
      ? `${nextLabel}${t("header.themeSystemSuffix")}`
      : `${nextLabel}${t("header.themeManualSuffix")}`;

  return (
    <Tooltip content={tip} side="bottom">
      <Button
        variant="ghost"
        size="icon"
        aria-label={nextLabel}
        onClick={toggle}
        className="h-9 w-9"
      >
        {isDark ? (
          <Sun size={17} weight="duotone" aria-hidden="true" />
        ) : (
          <Moon size={17} weight="duotone" aria-hidden="true" />
        )}
      </Button>
    </Tooltip>
  );
}
