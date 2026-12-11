import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import { GearSix, PaperPlaneTilt, Sparkle, SquaresFour, Tray } from "@phosphor-icons/react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useDrafts, useGlance, useMailboxCounts } from "@/api";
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

interface NavItem {
  page: Page;
  icon: PhosphorIcon;
}

export const MAILBOX_NAV_ITEMS: NavItem[] = [
  { page: "overview", icon: SquaresFour },
  { page: "glance", icon: Sparkle },
  { page: "messages", icon: Tray },
  { page: "sent", icon: PaperPlaneTilt },
];

export const CONFIG_NAV_ITEMS: NavItem[] = [{ page: "settings", icon: GearSix }];

export const NAV_ITEMS: NavItem[] = [...MAILBOX_NAV_ITEMS, ...CONFIG_NAV_ITEMS];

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
  const glance = useGlance();
  const drafts = useDrafts();
  const inboxBadge = counts.data?.focusUnread ?? 0;
  const glanceBadge = glance.data?.todos.filter((item) => item.status === "open").length ?? 0;
  const outboxBadge = drafts.data?.items.length ?? 0;

  function renderItems(items: NavItem[]) {
    return items.map(({ page, icon: Icon }) => {
      const active = page === current;
      const label = t(`nav.${page}`);
      const badgeCount =
        page === "glance"
          ? glanceBadge
          : page === "messages"
            ? inboxBadge
            : page === "sent"
              ? outboxBadge
              : 0;
      return (
        <SidebarMenuItem key={page}>
          <SidebarMenuButton
            href={PAGE_PATH[page]}
            isActive={active}
            size="lg"
            icon={<Icon size={18} weight={active ? "fill" : "duotone"} />}
            trailing={badgeCount > 0 ? <CountBadge count={badgeCount} /> : undefined}
            onClick={(e) => onNav(e, PAGE_PATH[page], () => setOpenMobile(false))}
          >
            {label}
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    });
  }

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>{t("nav.group")}</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>{renderItems(MAILBOX_NAV_ITEMS)}</SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      <SidebarGroup>
        <SidebarGroupLabel>{t("nav.configGroup")}</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>{renderItems(CONFIG_NAV_ITEMS)}</SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
}
