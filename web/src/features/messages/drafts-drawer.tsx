import { PencilSimpleLine, Trash } from "@phosphor-icons/react";
import type { DraftRecord } from "@server/domain/types";
import { useTranslation } from "react-i18next";
import { useDeleteDraft, useDrafts } from "@/api";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { useDateFormat } from "@/lib/format";

export function DraftsDrawer({
  open,
  onOpenChange,
  onSelectDraft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectDraft: (draft: DraftRecord) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const fmt = useDateFormat();
  const query = useDrafts(open);
  const del = useDeleteDraft();

  const items = query.data?.items ?? [];

  async function remove(id: string) {
    try {
      await del.mutateAsync(id);
    } catch (err) {
      toast({
        title: t("mailbox.compose.deleteDraftFailedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      side="right"
      title={t("mailbox.compose.draftsTitle")}
    >
      {query.isPending ? (
        <p className="m-0 text-[13.5px] text-glaze-subtle">{t("common.loading")}</p>
      ) : items.length === 0 ? (
        <p className="m-0 py-8 text-center text-[14px] text-glaze-muted">
          {t("mailbox.compose.draftsEmpty")}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {items.map((d) => {
            const toText = d.to.map((a) => a.name || a.address).join(", ") || "—";
            return (
              <li
                key={d.id}
                className="flex flex-col gap-2 rounded-inner border border-glaze-line/60 bg-glaze-soft p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold text-glaze-ink">
                      {d.subject || t("common.noSubject")}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-glaze-muted">
                      {t("mailbox.toPrefix", { to: toText })} · {fmt.short(d.updatedAt)}
                    </div>
                  </div>
                </div>
                {d.textBody && (
                  <p className="m-0 line-clamp-2 text-[12.5px] text-glaze-subtle">{d.textBody}</p>
                )}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={del.isPending}
                    onClick={() => void remove(d.id)}
                  >
                    <Trash size={14} weight="bold" aria-hidden="true" />
                    {t("mailbox.compose.deleteDraft")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      onOpenChange(false);
                      onSelectDraft(d);
                    }}
                  >
                    <PencilSimpleLine size={14} weight="bold" aria-hidden="true" />
                    {t("mailbox.compose.resumeDraft")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}
