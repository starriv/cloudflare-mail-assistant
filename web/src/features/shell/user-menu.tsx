import { ArrowsClockwise, CaretUpDown, ShieldCheck, SignOut } from "@phosphor-icons/react";
import { cn } from "cn";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMe } from "@/api";
import { Menu } from "@/components/action-menu";
import { AlertDialog } from "@/components/dialogs";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { setUnreadBadge, showUpdate, useAppStatus } from "@/lib/pwa";
import { signOut } from "@/lib/session";
import { discardUnsavedWork, hasUnsavedWork } from "@/lib/unsaved-work";

function endSession() {
  void setUnreadBadge(0).finally(signOut);
}

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const me = useMe();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const { offline, update, dismissed } = useAppStatus();
  const email = me.data?.email ?? "";
  const shortName = email.split("@")[0] || t("header.authenticated");
  const initial = Array.from(shortName)[0]?.toUpperCase() ?? "U";

  return (
    <>
      <Menu
        align="end"
        side={compact ? "right" : "bottom"}
        items={[
          {
            id: "identity",
            label: email ? t("header.accessIdentity", { email }) : t("header.loadingIdentity"),
            icon: <ShieldCheck size={15} weight="duotone" />,
            disabled: true,
          },
          ...(update && dismissed
            ? [
                {
                  id: "update",
                  label: t("pwa.newVersion"),
                  icon: <ArrowsClockwise size={15} weight="bold" />,
                  onSelect: showUpdate,
                },
              ]
            : []),
          {
            id: "logout",
            label: t("header.logout"),
            icon: <SignOut size={15} weight="bold" />,
            danger: true,
            separatorBefore: true,
            disabled: offline,
            onSelect: () => {
              if (hasUnsavedWork()) setConfirmSignOut(true);
              else endSession();
            },
          },
        ]}
        trigger={
          <button
            type="button"
            title={email ? t("header.accountMenuFor", { email }) : t("header.accountMenu")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-2 rounded-full bg-glaze-soft text-glaze-ink transition-colors outline-none hover:bg-glaze-soft-hover focus-visible:ring-2 focus-visible:ring-glaze-accent data-popup-open:bg-glaze-soft-hover",
              compact ? "h-9 w-9 justify-center p-0" : "h-9 justify-center px-1 lg:pr-2.5",
            )}
          >
            <span className="sr-only">{t("header.accountMenu")} </span>
            <span aria-hidden="true">
              <Avatar hue="periwinkle" size="sm">
                <AvatarFallback>{initial}</AvatarFallback>
              </Avatar>
            </span>
            {!compact && (
              <>
                <span className="sr-only lg:not-sr-only lg:max-w-28 lg:truncate lg:text-[12.5px] lg:font-semibold">
                  {shortName}
                  {email && <span className="sr-only">{email.slice(shortName.length)}</span>}
                </span>
                <CaretUpDown
                  size={12}
                  weight="bold"
                  className="hidden text-glaze-subtle lg:inline"
                  aria-hidden="true"
                />
              </>
            )}
          </button>
        }
      />
      <AlertDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        title={t("policy.leaveTitle")}
        description={t("policy.leaveDesc")}
        cancelLabel={t("policy.stayBtn")}
        confirmLabel={t("policy.leaveBtn")}
        onConfirm={() => {
          discardUnsavedWork();
          endSession();
        }}
      />
    </>
  );
}
