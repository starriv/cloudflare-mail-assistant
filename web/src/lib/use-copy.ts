import { useTranslation } from "react-i18next";
import { useToast } from "@/components/ui/toast";

export function useCopy() {
  const { t } = useTranslation();
  const toast = useToast();

  return async (value: string, title: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title, status: "normal" });
    } catch {
      toast({ title: t("common.copyFailed"), status: "error" });
    }
  };
}
