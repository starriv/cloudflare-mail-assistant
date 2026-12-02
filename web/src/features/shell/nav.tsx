import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import { Funnel, GearSix, PaperPlaneTilt, SquaresFour, Tray } from "@phosphor-icons/react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useDrafts, useMailboxCounts } from "@/api";
import { CountBadge } from "@/components/ui/count-badge";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { navigate, PAGE_PATH, type Page } from "@/lib/url-state";

export const NAV_ITEMS: {
  page: Page;
  icon: PhosphorIcon;
}[] = [
  { page: "overview", icon: SquaresFour },
  { page: "messages", icon: Tray },
  { page: "sent", icon: PaperPlaneTilt },
  { page: "rules", icon: Funnel },
  { page: "settings", icon: GearSix },
];

function onNav(e: MouseEvent<HTMLElement>, to: string, after?: () => void) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return;
  }
  e.preventDefault();
  navigate(to);
  after?.();
}

export function NavList({ current }: { current: Page }) {
  const { t } = useTranslation();
  const { setOpenMobile } = useSidebar();
  const counts = useMailboxCounts();
  const drafts = useDrafts();
  const inboxBadge = counts.data?.focusUnread ?? 0;
  const outboxBadge = drafts.data?.items.length ?? 0;

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{t("nav.group")}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {NAV_ITEMS.map(({ page, icon: Icon }) => {
            const active = page === current;
            const label = t(`nav.${page}`);
            const badgeCount = page === "messages" ? inboxBadge : page === "sent" ? outboxBadge : 0;
            return (
              <SidebarMenuItem key={page}>
                <SidebarMenuButton
                  href={PAGE_PATH[page]}
                  isActive={active}
                  size="lg"
                  tooltip={label}
                  icon={<Icon size={18} weight={active ? "fill" : "duotone"} />}
                  trailing={badgeCount > 0 ? <CountBadge count={badgeCount} /> : undefined}
                  onClick={(e) => onNav(e, PAGE_PATH[page], () => setOpenMobile(false))}
                >
                  {label}
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
