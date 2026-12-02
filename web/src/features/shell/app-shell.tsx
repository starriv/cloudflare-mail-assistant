import type { ReactNode } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ComposeProvider } from "@/features/messages/compose-context";
import type { Page } from "@/lib/url-state";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

export function AppShell({ page, children }: { page: Page; children: ReactNode }) {
  return (
    <ComposeProvider>
      <SidebarProvider variant="floating" sidebarWidth="248px">
        <Sidebar page={page} />
        <SidebarInset>
          <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-4 pb-8">
            <Header page={page} />
            <main className="flex min-w-0 flex-col gap-4">{children}</main>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </ComposeProvider>
  );
}
