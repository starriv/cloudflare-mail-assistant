import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import {
  DownloadSimple,
  GearSix,
  PaperPlaneTilt,
  Sparkle,
  SquaresFour,
  Tray,
} from "@phosphor-icons/react";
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
import { useAppStatus, useInstallTarget } from "@/lib/pwa";
import { navigate, PAGE_PATH, type Page } from "@/lib/url-state";

interface NavItem {
  page: Page;
  icon: PhosphorIcon;
}

const MAILBOX_NAV_ITEMS: NavItem[] = [
  { page: "overview", icon: SquaresFour },
  { page: "glance", icon: Sparkle },
  { page: "messages", icon: Tray },
  { page: "sent", icon: PaperPlaneTilt },
];

const CONFIG_NAV_ITEMS: NavItem[] = [{ page: "settings", icon: GearSix }];

function onNav(e: MouseEvent<HTMLElement>, to: string | null, after?: () => void) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return;
  }
  e.preventDefault();
  if (to) navigate(to);
  else document.getElementById("main")?.focus();
  after?.();
}

export function NavList({ current, onInstall }: { current: Page; onInstall: () => void }) {
  const { t } = useTranslation();
  const { setOpenMobile, isMobile, state } = useSidebar();
  const { offline } = useAppStatus();
  const installTarget = useInstallTarget();
  const installLabel = installTarget && t(`pwa.${installTarget}.title`);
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
      const badgeLabel =
        badgeCount > 0
          ? t(
              page === "sent"
                ? "nav.draftCount"
                : page === "glance"
                  ? "nav.todoCount"
                  : "nav.focusCount",
              { count: badgeCount },
            )
          : "";
      return (
        <SidebarMenuItem key={page}>
          <SidebarMenuButton
            render={<a href={PAGE_PATH[page]} aria-current={active ? "page" : undefined} />}
            tooltip={badgeLabel ? `${label} · ${badgeLabel}` : label}
            aria-label={!isMobile && state === "collapsed" ? label : undefined}
            aria-description={badgeLabel || undefined}
            title={state === "expanded" && badgeLabel ? badgeLabel : undefined}
            active={active}
            size="lg"
            onClick={(e) =>
              onNav(e, active && page === "settings" ? null : PAGE_PATH[page], () =>
                setOpenMobile(false),
              )
            }
          >
            <Icon size={18} weight={active ? "fill" : "duotone"} />
            <span className="flex-1">{label}</span>
            {badgeCount > 0 && <CountBadge hue="ink" count={badgeCount} />}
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
          <SidebarMenu>
            {renderItems(CONFIG_NAV_ITEMS)}
            {installLabel && (
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={installLabel}
                  aria-label={!isMobile && state === "collapsed" ? installLabel : undefined}
                  size="lg"
                  disabled={offline}
                  onClick={onInstall}
                >
                  <DownloadSimple size={18} weight="duotone" />
                  <span className="flex-1">{installLabel}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
}
