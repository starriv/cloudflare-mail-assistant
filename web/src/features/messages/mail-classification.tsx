import {
  Bell,
  ChatText,
  Key,
  Newspaper,
  Prohibit,
  Receipt,
  ShieldWarning,
  Tag,
  UserCircle,
} from "@phosphor-icons/react";
import type { Category, StoredAction } from "@server/domain/types";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { categoryHue } from "@/lib/labels";
import { HUE_PALETTES } from "@/lib/tokens";

const CATEGORY_ICONS = {
  verification: Key,
  action_required: ChatText,
  personal: UserCircle,
  transaction: Receipt,
  notification: Bell,
  newsletter: Newspaper,
  promotion: Tag,
  spam: Prohibit,
  phishing: ShieldWarning,
} satisfies Record<Category, typeof Key>;

export function MailCategory({
  category,
  withIcon = false,
}: {
  category: Category | null;
  withIcon?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = category ? CATEGORY_ICONS[category] : Tag;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-medium text-glaze-label",
        (category === "spam" || category === "phishing") && "text-glaze-danger-fg",
      )}
      style={
        withIcon && category && category !== "action_required"
          ? { color: HUE_PALETTES[categoryHue(category)][700] }
          : undefined
      }
    >
      {withIcon && <Icon size={17} weight="duotone" aria-hidden="true" className="shrink-0" />}
      {t(`domain.categories.${category ?? "unclassified"}`)}
    </span>
  );
}

export function MailOutcome({ action }: { action: StoredAction }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-glaze-muted",
        action === "quarantine" && "font-medium text-glaze-danger-fg",
      )}
    >
      {action === "quarantine" && <ShieldWarning size={15} weight="bold" aria-hidden="true" />}
      {t(`domain.actions.${action}`)}
    </span>
  );
}
