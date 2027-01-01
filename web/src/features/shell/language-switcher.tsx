import { Check, Translate } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Menu } from "@/components/action-menu";
import { LOCALE_LABELS, LOCALE_SHORT, resolveLocale, SUPPORTED_LOCALES, setLocale } from "@/i18n";

export function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const current = resolveLocale(i18n.language);

  return (
    <Menu
      align="end"
      side="bottom"
      items={SUPPORTED_LOCALES.map((loc) => ({
        id: loc,
        label: LOCALE_LABELS[loc],
        icon:
          loc === current ? (
            <Check size={14} weight="bold" className="text-glaze-active-icon" />
          ) : (
            <span className="inline-block w-[14px]" />
          ),
        onSelect: () => setLocale(loc),
      }))}
      trigger={
        <button
          type="button"
          aria-label={`${t("header.language")} · ${LOCALE_SHORT[current]}`}
          title={t("header.language")}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-glaze-soft px-2.5 text-[12px] font-semibold text-glaze-label transition-colors outline-none hover:bg-glaze-soft-hover hover:text-glaze-ink focus-visible:ring-2 focus-visible:ring-glaze-accent data-popup-open:bg-glaze-soft-hover data-popup-open:text-glaze-ink"
        >
          <Translate size={16} weight="duotone" aria-hidden="true" />
          <span className="hidden min-[360px]:inline">{LOCALE_SHORT[current]}</span>
        </button>
      }
    />
  );
}
