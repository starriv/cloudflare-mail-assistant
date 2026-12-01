import { CaretUpDown, ShieldCheck, SignOut } from "@phosphor-icons/react";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { useMe } from "@/api/queries";
import { Avatar } from "@/components/ui/avatar";
import { Menu } from "@/components/ui/menu";

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const me = useMe();
  const email = me.data?.email ?? "";
  const shortName = email.split("@")[0] || t("header.authenticated");
  const initial = Array.from(shortName)[0]?.toUpperCase() ?? "U";
  const logoutUrl = me.data?.logoutUrl ?? "/cdn-cgi/access/logout";

  return (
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
        {
          id: "logout",
          label: t("header.logout"),
          icon: <SignOut size={15} weight="bold" />,
          danger: true,
          separatorBefore: true,
          onSelect: () => window.location.assign(logoutUrl),
        },
      ]}
      trigger={
        <button
          type="button"
          aria-label={email ? t("header.accountMenuFor", { email }) : t("header.accountMenu")}
          className={cn(
            "inline-flex cursor-pointer items-center gap-2 rounded-full bg-glaze-soft text-glaze-ink transition-colors outline-none hover:bg-glaze-soft-hover focus-visible:ring-2 focus-visible:ring-glaze-accent",
            compact ? "h-9 w-9 justify-center p-0" : "h-9 pr-2.5 pl-1",
          )}
        >
          <Avatar fallback={initial} hue="periwinkle" size="sm" />
          {!compact && (
            <>
              <span className="hidden max-w-28 truncate text-[12.5px] font-semibold sm:inline">
                {shortName}
              </span>
              <CaretUpDown
                size={12}
                weight="bold"
                className="hidden text-glaze-subtle sm:inline"
                aria-hidden="true"
              />
            </>
          )}
        </button>
      }
    />
  );
}
