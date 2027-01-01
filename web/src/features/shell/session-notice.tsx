import { useTranslation } from "react-i18next";
import { PAGE_PATH } from "@/lib/url-state";

export function SessionNotice({ role = "status" }: { role?: "status" | "alert" }) {
  const { t } = useTranslation();
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
      <span role={role}>{t("errors.session.held")}</span>
      <a
        href={PAGE_PATH.messages}
        target="_blank"
        rel="noreferrer"
        className="glaze-focus inline-flex min-h-11 items-center rounded-item font-semibold underline underline-offset-4 hover:decoration-2"
      >
        {t("pwa.signIn")}
      </a>
    </span>
  );
}
