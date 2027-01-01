import { FileText, PaperPlaneTilt } from "@phosphor-icons/react";
import { type KeyboardEvent, useCallback, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDrafts } from "@/api";
import { CountBadge } from "@/components/ui/count-badge";
import { Tile } from "@/components/ui/tile";
import { useCompose } from "@/features/messages/compose-context";
import { MessageDetail } from "@/features/messages/lazy-message-detail";
import { useOutboxState, useReader } from "@/lib/url-state";
import { DraftsSection } from "./drafts-section";
import { SentSection } from "./sent-section";

export function SentPage() {
  const { t } = useTranslation();
  const [state, setState] = useOutboxState();
  const [openDetail, closeDetail] = useReader();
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

  const handleDeleted = useCallback(
    (deletedIds: string[]) => {
      if (state.id && deletedIds.includes(state.id)) closeDetail();
    },
    [state.id, closeDetail],
  );

  return (
    <div className="mailbox-page flex flex-col gap-4">
      <Tile size="f" tone="white" className="flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-glaze-line/70">
          <div
            role="tablist"
            aria-label={t("outbox.tabsAria")}
            onKeyDown={handleTabKeyDown}
            className="flex flex-wrap items-center gap-1"
          >
            <button
              ref={sentTabRef}
              id={sentTabId}
              aria-controls={`${sentTabId}-panel`}
              type="button"
              role="tab"
              tabIndex={state.tab === "sent" ? 0 : -1}
              aria-selected={state.tab === "sent"}
              onClick={() => state.tab !== "sent" && setState({ tab: "sent" })}
              className="mail-tab inline-flex h-10 shrink-0 items-center gap-2 px-2.5 text-[14px] font-semibold text-glaze-muted aria-selected:text-glaze-active-fg"
            >
              <PaperPlaneTilt size={15} weight="duotone" aria-hidden="true" />
              <span>{t("outbox.tabSent")}</span>
            </button>

            <button
              ref={draftsTabRef}
              id={draftsTabId}
              aria-controls={`${draftsTabId}-panel`}
              type="button"
              role="tab"
              tabIndex={state.tab === "drafts" ? 0 : -1}
              aria-selected={state.tab === "drafts"}
              onClick={() => state.tab !== "drafts" && setState({ tab: "drafts" })}
              className="mail-tab inline-flex h-10 shrink-0 items-center gap-2 px-2.5 text-[14px] font-semibold text-glaze-muted aria-selected:text-glaze-active-fg"
            >
              <FileText size={15} weight="duotone" aria-hidden="true" />
              <span>{t("outbox.tabDrafts")}</span>
              {draftCount > 0 && <CountBadge hue="ink" count={draftCount} />}
            </button>
          </div>
        </div>

        <div
          role="tabpanel"
          id={`${sentTabId}-panel`}
          aria-labelledby={sentTabId}
          hidden={state.tab !== "sent"}
        >
          <SentSection
            filters={{ view: state.view, q: state.q }}
            selectedId={state.id}
            active={state.tab === "sent"}
            onChange={setState}
            onOpen={openDetail}
            onDeleted={handleDeleted}
          />
        </div>

        <div
          role="tabpanel"
          id={`${draftsTabId}-panel`}
          aria-labelledby={draftsTabId}
          hidden={state.tab !== "drafts"}
        >
          <DraftsSection
            active={state.tab === "drafts"}
            onEditDraft={(draft) => openCompose({ draft })}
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
