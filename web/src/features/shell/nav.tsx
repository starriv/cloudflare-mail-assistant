import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import { EnvelopeSimple, Funnel, GearSix, SquaresFour } from "@phosphor-icons/react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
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
  { page: "messages", icon: EnvelopeSimple },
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
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{t("nav.group")}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {NAV_ITEMS.map(({ page, icon: Icon }) => {
            const active = page === current;
            const label = t(`nav.${page}`);
            return (
              <SidebarMenuItem key={page}>
                <SidebarMenuButton
                  href={PAGE_PATH[page]}
                  isActive={active}
                  size="lg"
                  tooltip={label}
                  icon={<Icon size={18} weight={active ? "fill" : "duotone"} />}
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
