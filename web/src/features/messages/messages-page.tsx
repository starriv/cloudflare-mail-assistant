import { useCallback, useState } from "react";
import { useMailboxState } from "@/lib/url-state";
import { ComposeDialog, type ComposeSeed } from "./compose-dialog";
import { DraftsDrawer } from "./drafts-drawer";
import { MessageDetail } from "./message-detail";
import { MessagesSection } from "./messages-section";

export function MessagesPage() {
  const [state, setState] = useMailboxState();
  const { id, ...filters } = state;

  const [composeSeed, setComposeSeed] = useState<ComposeSeed | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);

  const openDetail = useCallback((messageId: string) => setState({ id: messageId }), [setState]);
  const closeDetail = useCallback(() => {
    if (new URLSearchParams(window.location.search).get("id")) setState({ id: "" });
  }, [setState]);

  const handleDeleted = useCallback(
    (deletedIds: string[]) => {
      if (id && deletedIds.includes(id)) closeDetail();
    },
    [id, closeDetail],
  );

  const openCompose = useCallback((seed: ComposeSeed = {}) => {
    setComposeSeed(seed);
    setComposeOpen(true);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <MessagesSection
        filters={filters}
        selectedId={id}
        onChange={setState}
        onOpen={openDetail}
        onCompose={() => openCompose({})}
        onOpenDrafts={() => setDraftsOpen(true)}
        onDeleted={handleDeleted}
      />

      <MessageDetail
        id={id}
        onClose={closeDetail}
        onSelectMessage={openDetail}
        onOpenCompose={openCompose}
      />

      <DraftsDrawer
        open={draftsOpen}
        onOpenChange={setDraftsOpen}
        onSelectDraft={(draft) => openCompose({ draft })}
      />

      <ComposeDialog open={composeOpen} seed={composeSeed} onOpenChange={setComposeOpen} />
    </div>
  );
}
