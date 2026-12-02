import { useCallback } from "react";
import { useMailboxState } from "@/lib/url-state";
import { useCompose } from "./compose-context";
import { MessageDetail } from "./message-detail";
import { MessagesSection } from "./messages-section";

export function MessagesPage() {
  const [state, setState] = useMailboxState();
  const { openCompose } = useCompose();
  const { id, ...filters } = state;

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

  return (
    <div className="flex flex-col gap-4">
      <MessagesSection
        filters={filters}
        selectedId={id}
        onChange={setState}
        onOpen={openDetail}
        onDeleted={handleDeleted}
      />

      <MessageDetail
        id={id}
        onClose={closeDetail}
        onSelectMessage={openDetail}
        onOpenCompose={openCompose}
      />
    </div>
  );
}
