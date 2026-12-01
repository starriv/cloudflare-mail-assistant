import { useTranslation } from "react-i18next";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { usePendingNavigation } from "@/lib/url-state";

export function LeaveDialog() {
  const { t } = useTranslation();
  const [pending, resolve] = usePendingNavigation();
  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) resolve(false);
      }}
      title={t("policy.leaveTitle")}
      description={t("policy.leaveDesc")}
      cancelLabel={t("policy.stayBtn")}
      confirmLabel={t("policy.leaveBtn")}
      danger
      onConfirm={() => resolve(true)}
    />
  );
}
