import { type ReactNode, useEffect, useRef } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ComposeProvider } from "@/features/messages/compose-context";
import type { Page } from "@/lib/url-state";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

export function AppShell({ page, children }: { page: Page; children: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset inner scroll container on page change
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [page]);

  return (
    <ComposeProvider>
      <SidebarProvider
        variant="floating"
        sidebarWidth="248px"
        className="h-dvh min-h-0 overflow-hidden pb-0 sm:pb-0"
      >
        <Sidebar page={page} />
        <SidebarInset className="min-h-0 overflow-hidden">
          <div className="mx-auto w-full max-w-[1360px] shrink-0">
            <Header page={page} />
          </div>
          <div
            ref={scrollRef}
            data-app-scroll=""
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
          >
            <main className="mx-auto flex w-full max-w-[1360px] min-w-0 flex-col gap-4 pb-8">
              {children}
            </main>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </ComposeProvider>
  );
}
