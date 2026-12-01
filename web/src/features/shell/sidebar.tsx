import { ShieldCheck } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import {
  Sidebar as GlazeSidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { StatusDot } from "@/components/ui/status-dot";
import type { Page } from "@/lib/url-state";
import { Brand } from "./brand";
import { NavList } from "./nav";

export function Sidebar({ page }: { page: Page }) {
  const { t } = useTranslation();
  const { state, isMobile } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";

  return (
    <GlazeSidebar variant="floating" collapsible="icon" mobileTitle={t("brand.name")}>
      <SidebarHeader className={collapsed ? "items-center pt-4" : "px-4 pt-4"}>
        <Brand collapsed={collapsed} />
      </SidebarHeader>

      <SidebarContent>
        <NavList current={page} />
      </SidebarContent>

      <SidebarFooter>
        {collapsed ? (
          <div className="flex justify-center py-1" title={t("brand.accessTooltip")}>
            <StatusDot status="normal" mode="ripple" size="sm" />
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-inner bg-glaze-soft px-3 py-2.5 text-[12px] text-glaze-label">
            <ShieldCheck size={16} weight="duotone" className="shrink-0 text-(--glaze-mint-500)" />
            <span className="truncate font-medium">{t("brand.accessProtected")}</span>
          </div>
        )}
      </SidebarFooter>

      <SidebarRail />
    </GlazeSidebar>
  );
}
