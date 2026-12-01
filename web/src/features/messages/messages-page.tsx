import { useCallback } from "react";
import { useViewState } from "@/lib/url-state";
import { MessageDetail } from "./message-detail";
import { MessagesSection } from "./messages-section";

export function MessagesPage() {
  const [view, setView] = useViewState();
  const { id, ...filters } = view;

  const openDetail = useCallback((messageId: string) => setView({ id: messageId }), [setView]);
  const closeDetail = useCallback(() => {
    if (new URLSearchParams(window.location.search).get("id")) setView({ id: "" });
  }, [setView]);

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
        onChange={setView}
        onOpen={openDetail}
        onDeleted={handleDeleted}
      />
      <MessageDetail id={id} onClose={closeDetail} />
    </div>
  );
}
