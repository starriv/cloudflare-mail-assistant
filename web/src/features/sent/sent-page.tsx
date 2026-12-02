import { FileText, PaperPlaneTilt, PencilSimpleLine } from "@phosphor-icons/react";
import { type KeyboardEvent, useCallback, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDrafts } from "@/api";
import { Button } from "@/components/ui/button";
import { CountBadge } from "@/components/ui/count-badge";
import { Tile } from "@/components/ui/tile";
import { useCompose } from "@/features/messages/compose-context";
import { MessageDetail } from "@/features/messages/message-detail";
import { useOutboxState } from "@/lib/url-state";
import { DraftsSection } from "./drafts-section";
import { SentSection } from "./sent-section";

export function SentPage() {
  const { t } = useTranslation();
  const [state, setState] = useOutboxState();
  const { openCompose } = useCompose();
  const draftsQuery = useDrafts();
  const draftCount = draftsQuery.data?.items.length ?? 0;

  const baseId = useId();
  const sentTabId = `${baseId}-tab-sent`;
  const draftsTabId = `${baseId}-tab-drafts`;
  const sentTabRef = useRef<HTMLButtonElement>(null);
  const draftsTabRef = useRef<HTMLButtonElement>(null);

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    e.preventDefault();
    if (e.key === "Home") {
      sentTabRef.current?.focus();
    } else if (e.key === "End") {
      draftsTabRef.current?.focus();
    } else if (document.activeElement === sentTabRef.current) {
      draftsTabRef.current?.focus();
    } else {
      sentTabRef.current?.focus();
    }
  }

  const openDetail = useCallback((messageId: string) => setState({ id: messageId }), [setState]);
  const closeDetail = useCallback(() => {
    if (new URLSearchParams(window.location.search).get("id")) setState({ id: "" });
  }, [setState]);

  const handleDeleted = useCallback(
    (deletedIds: string[]) => {
      if (state.id && deletedIds.includes(state.id)) closeDetail();
    },
    [state.id, closeDetail],
  );

  return (
    <div className="flex flex-col gap-4">
      <Tile size="f" tone="white" className="flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-glaze-line/70">
          <div
            role="tablist"
            aria-label={t("outbox.tabsAria")}
            onKeyDown={handleTabKeyDown}
            className="flex items-center gap-5 overflow-x-auto"
          >
            <button
              ref={sentTabRef}
              id={sentTabId}
              type="button"
              role="tab"
              tabIndex={state.tab === "sent" ? 0 : -1}
              aria-selected={state.tab === "sent"}
              onClick={() => setState({ tab: "sent" })}
              className="relative inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 px-1 text-[14px] font-semibold text-glaze-muted transition-colors outline-none hover:text-glaze-ink focus-visible:ring-2 focus-visible:ring-glaze-accent aria-selected:text-glaze-active-fg aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:border-b-2 aria-selected:after:border-current"
            >
              <PaperPlaneTilt size={15} weight="duotone" aria-hidden="true" />
              <span>{t("outbox.tabSent")}</span>
            </button>

            <button
              ref={draftsTabRef}
              id={draftsTabId}
              type="button"
              role="tab"
              tabIndex={state.tab === "drafts" ? 0 : -1}
              aria-selected={state.tab === "drafts"}
              onClick={() => setState({ tab: "drafts" })}
              className="relative inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 px-1 text-[14px] font-semibold text-glaze-muted transition-colors outline-none hover:text-glaze-ink focus-visible:ring-2 focus-visible:ring-glaze-accent aria-selected:text-glaze-active-fg aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:border-b-2 aria-selected:after:border-current"
            >
              <FileText size={15} weight="duotone" aria-hidden="true" />
              <span>{t("outbox.tabDrafts")}</span>
              {draftCount > 0 && <CountBadge count={draftCount} />}
            </button>
          </div>

          <div className="pb-2 sm:pb-1.5">
            <Button type="button" variant="secondary" size="sm" onClick={() => openCompose({})}>
              <PencilSimpleLine size={15} weight="bold" aria-hidden="true" />
              {t("mailbox.composeBtn")}
            </Button>
          </div>
        </div>

        <div role="tabpanel" aria-labelledby={sentTabId} hidden={state.tab !== "sent"}>
          <SentSection
            filters={{ view: state.view, q: state.q }}
            selectedId={state.id}
            active={state.tab === "sent"}
            onChange={setState}
            onOpen={openDetail}
            onCompose={() => openCompose({})}
            onDeleted={handleDeleted}
          />
        </div>

        <div role="tabpanel" aria-labelledby={draftsTabId} hidden={state.tab !== "drafts"}>
          <DraftsSection
            active={state.tab === "drafts"}
            onEditDraft={(draft) => openCompose({ draft })}
            onComposeNew={() => openCompose({})}
          />
        </div>
      </Tile>

      <MessageDetail
        id={state.id}
        onClose={closeDetail}
        onSelectMessage={openDetail}
        onOpenCompose={openCompose}
      />
    </div>
  );
}
