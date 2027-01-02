import {
  Archive,
  ArrowBendUpLeft,
  Clock,
  DownloadSimple,
  EnvelopeSimple,
  EnvelopeSimpleOpen,
  Image,
  Paperclip,
  ShieldWarning,
  Star,
  Trash,
} from "@phosphor-icons/react";
import type { RemoteImagesDecisionSource } from "@server/api/contract";
import type { V1MessageDetailDto } from "@server/api/dto";
import { activeSnooze, canSnooze } from "@server/domain/message-state";
import { cn } from "cn";
import { Activity, type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  mailboxApi,
  messageGone,
  useBatchMessages,
  useMailboxMessage,
  useMessageBody,
  useThread,
} from "@/api";
import { useSnoozeExpiry } from "@/api/hooks/use-snooze-expiry";
import { Menu, type MenuItemConfig } from "@/components/action-menu";
import { Dialog, Drawer } from "@/components/dialogs";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useSidebar } from "@/components/ui/sidebar";
import { useToast } from "@/components/ui/toast";
import { useMailAction } from "@/features/messages/use-mail-action";
import { useDateFormat } from "@/lib/format";
import { authLabel } from "@/lib/labels";
import { PRESS_CLASS } from "@/lib/motion";
import type { ComposeSeed } from "./compose-dialog";
import { FollowUpControl } from "./follow-up";
import { MailActions } from "./mail-actions";
import { MailCategory, MailOutcome } from "./mail-classification";
import { attachmentSize, replySubject } from "./mail-content";
import { MailHtmlFrame } from "./mail-html-frame";
import { MessageAssistant } from "./message-assistant";
import { senderOf } from "./message-table";
import { snoozeOptions } from "./snooze";
import { useFollowUp } from "./use-follow-up";

export function MessageDetail({
  id,
  onClose,
  onSelectMessage,
  onOpenCompose,
}: {
  id: string;
  onClose: () => void;
  onSelectMessage: (id: string) => void;
  onOpenCompose: (seed: ComposeSeed) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const query = useMailboxMessage(id);
  const patch = useMailAction();
  const batch = useBatchMessages();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [checkingImages, setCheckingImages] = useState(false);

  async function recheckImages() {
    // Another device may have blocked this mail without a local focus change.
    // Close the gap before the query observer re-renders with isFetching.
    setCheckingImages(true);
    try {
      await query.refetch({ cancelRefetch: false });
    } finally {
      setCheckingImages(false);
    }
  }

  // An old detail may survive both navigation and a failed refresh. Do not
  // display it, act on it, or auto-mark it read before this opening is verified.
  const retained = query.isFetchedAfterMount && !messageGone(query.error) ? query.data : undefined;
  const message = query.isSuccess ? retained : undefined;
  if (confirmOpen && !message) setConfirmOpen(false);
  const msgId = message?.id;
  const msgDir = message?.direction;
  const msgRead = message?.isRead;
  const mutatePatch = patch.mutate;

  // Auto-mark unread inbound email as read once per opening. Tracking the id keeps a
  // later manual "mark unread" from being immediately reverted by this effect.
  const autoMarkedIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (id !== autoMarkedIdRef.current) autoMarkedIdRef.current = null;
  }, [id]);
  useEffect(() => {
    if (!msgId || msgId !== id || autoMarkedIdRef.current === msgId) return;
    autoMarkedIdRef.current = msgId;
    if (msgDir === "inbound" && msgRead === false) {
      mutatePatch({ id: msgId, patch: { isRead: true } });
    }
  }, [id, msgId, msgDir, msgRead, mutatePatch]);

  const title = message
    ? message.subject || t("common.noSubject")
    : query.isError
      ? t("messages.detail.loadFailed")
      : t("common.loading");

  async function confirmDelete() {
    if (!message) return;
    try {
      const res = await batch.mutateAsync({ ids: [message.id], op: "delete" });
      setConfirmOpen(false);
      onClose();
      toast({ title: t("messages.deleteSuccess", { count: res.affected }), status: "normal" });
    } catch (err) {
      toast({
        title: t("messages.deleteFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  function openManualReply(m: V1MessageDetailDto) {
    const subject = replySubject(m.subject);
    const excerpt = m.snippet || undefined;
    if (m.direction === "outbound") {
      // Following up on mail we sent: address the original recipients, not ourselves
      onOpenCompose({
        replyToMessageId: m.id,
        threadId: m.threadId,
        ...(excerpt ? { excerpt } : {}),
        to: m.toAddress
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean)
          .map((address) => ({ address })),
        ...(m.cc.length ? { cc: m.cc } : {}),
        subject,
      });
      return;
    }
    const replyAddr = m.replyTo || m.fromAddress;
    onOpenCompose({
      replyToMessageId: m.id,
      threadId: m.threadId,
      ...(excerpt ? { excerpt } : {}),
      ...(replyAddr !== m.fromAddress ? { originalSender: m.fromAddress } : {}),
      to: [
        {
          address: replyAddr,
          ...(m.fromName && replyAddr === m.fromAddress ? { name: m.fromName } : {}),
        },
      ],
      subject,
    });
  }

  return (
    <>
      <Drawer
        bodyKey={id}
        open={id !== ""}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmOpen(false);
            onClose();
          }
        }}
        title={title}
        description={
          message
            ? message.direction === "outbound"
              ? t("mailbox.toPrefix", { to: message.toAddress })
              : senderOf(message)
            : undefined
        }
        footer={
          message ? (
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              {message.hasRaw && (
                <a
                  href={mailboxApi.rawUrl(message.id)}
                  aria-label={t("messages.detail.downloadRaw")}
                  title={t("messages.detail.downloadRaw")}
                  download={`${message.id}.eml`}
                  className={`glaze-focus inline-flex me-auto min-h-9 items-center justify-center gap-2 rounded-full bg-glaze-pill px-3 text-center text-[13.5px] font-semibold text-glaze-ink no-underline hover:bg-glaze-soft-hover ${PRESS_CLASS}`}
                >
                  <DownloadSimple size={16} weight="bold" aria-hidden="true" />
                  <span className="max-[480px]:hidden">{t("messages.detail.downloadRaw")}</span>
                </a>
              )}
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => openManualReply(message)}
              >
                <ArrowBendUpLeft size={15} weight="bold" aria-hidden="true" />
                {message.direction === "outbound"
                  ? t("outbox.followUpBtn")
                  : t("mailbox.compose.replyTitle")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {/* Suspend the assistant on transient errors without discarding an unfinished reply. */}
        {retained && (
          <Activity mode={message ? "visible" : "hidden"}>
            <div className="flex flex-col gap-4">
              <DetailActionToolbar
                m={retained}
                deleting={batch.isPending}
                onDelete={() => setConfirmOpen(true)}
              />
              <DetailBody
                key={retained.id}
                m={retained}
                checking={query.isFetching || checkingImages}
                recheckImages={recheckImages}
                onSelectThreadMessage={onSelectMessage}
                onOpenCompose={onOpenCompose}
              />
            </div>
          </Activity>
        )}
        {message ? null : query.isError && !query.isFetching ? (
          <ReadError message={query.error.message} retry={() => void query.refetch()} />
        ) : (
          <p className="m-0 text-[14px] text-glaze-subtle" aria-live="polite">
            {t("messages.detail.loading")}
          </p>
        )}
      </Drawer>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && !batch.isPending) setConfirmOpen(false);
        }}
        title={t("messages.deleteConfirmTitle", { count: 1 })}
        description={
          <>
            <strong className="mb-2 line-clamp-3 [overflow-wrap:anywhere]">{title}</strong>
            {t("messages.deleteConfirmDesc", { count: 1 })}
          </>
        }
        footer={
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={batch.isPending}
            >
              {t("messages.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void confirmDelete()}
              disabled={batch.isPending}
            >
              <Trash size={15} weight="bold" aria-hidden="true" />
              {batch.isPending ? t("messages.deleting") : t("messages.delete")}
            </Button>
          </div>
        }
      />
    </>
  );
}

function DetailActionToolbar({
  m,
  deleting,
  onDelete,
}: {
  m: V1MessageDetailDto;
  deleting: boolean;
  onDelete: () => void;
}) {
  const { isMobile } = useSidebar();
  const { t } = useTranslation();
  const toast = useToast();
  const patch = useMailAction();

  const { changeFollowUp, pendingFollowUpIds } = useFollowUp();
  const followUp = (
    <FollowUpControl
      message={m}
      detail
      disabled={deleting || patch.isPending || pendingFollowUpIds.has(m.id)}
      onChange={changeFollowUp}
    />
  );

  const [clock, setClock] = useState(Date.now);
  // Update the badge and menu without reloading the message body.
  const offset = useSnoozeExpiry(m.snoozedUntil, () => setClock(Date.now()));
  const snoozeUntil = activeSnooze(m, Date.now() + offset);
  function snooze(until: string | null) {
    patch.mutate(
      { id: m.id, patch: { snoozedUntil: until } },
      {
        onSuccess: () =>
          toast({
            title: t(until ? "mailbox.snooze.saved" : "mailbox.snooze.cleared"),
            status: "normal",
          }),
      },
    );
  }
  const snoozeItems: MenuItemConfig[] = snoozeOptions(new Date(clock + offset)).map(
    ({ preset, until }) => ({
      id: preset,
      label: t(`mailbox.snooze.${preset}`),
      onSelect: () => snooze(until),
    }),
  );
  if (snoozeUntil)
    snoozeItems.push({
      id: "clear",
      label: t("mailbox.snooze.clear"),
      separatorBefore: true,
      onSelect: () => snooze(null),
    });
  const actions: MenuItemConfig[] = [
    {
      id: "star",
      label: t(m.isStarred ? "mailbox.unstar" : "mailbox.star"),
      icon: (
        <Star
          size={15}
          weight={m.isStarred ? "fill" : "bold"}
          className={m.isStarred ? "text-amber-500" : undefined}
          aria-hidden="true"
        />
      ),
      onSelect: () => patch.mutate({ id: m.id, patch: { isStarred: !m.isStarred } }),
    },
  ];
  if (m.direction === "inbound") {
    const ReadIcon = m.isRead ? EnvelopeSimple : EnvelopeSimpleOpen;
    actions.push({
      id: "read",
      label: t(m.isRead ? "mailbox.markUnread" : "mailbox.markRead"),
      icon: <ReadIcon size={15} weight="bold" aria-hidden="true" />,
      onSelect: () => patch.mutate({ id: m.id, patch: { isRead: !m.isRead } }),
    });
  }
  actions.push({
    id: "archive",
    label: t(m.archivedAt ? "mailbox.unarchive" : "mailbox.archive"),
    icon: <Archive size={15} weight="bold" aria-hidden="true" />,
    onSelect: () => patch.mutate({ id: m.id, patch: { archived: !m.archivedAt } }),
  });

  const deleteIcon = <Trash size={15} weight="bold" aria-hidden="true" />;
  if (isMobile) {
    if (canSnooze(m)) {
      for (const [index, option] of snoozeItems.entries()) {
        actions.push({
          ...option,
          icon: <Clock size={15} weight="bold" aria-hidden="true" />,
          label:
            option.id === "clear" ? option.label : `${t("mailbox.snooze.label")} · ${option.label}`,
          separatorBefore: index === 0,
        });
      }
    }
    actions.push({
      id: "delete",
      label: t("messages.delete"),
      icon: deleteIcon,
      onSelect: onDelete,
      separatorBefore: true,
      danger: true,
    });
    return (
      <div className="flex items-center gap-2">
        <div className="flex flex-1 min-w-0 flex-wrap items-center gap-2">
          {followUp}
          <DetailMetadata m={m} snooze={snoozeUntil} />
        </div>
        <MailActions
          subject={m.subject.trim() || t("common.noSubject")}
          items={actions}
          pending={patch.isPending || deleting}
          onOpen={() => setClock(Date.now())}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {followUp}
        {actions.map((action) => (
          <Button
            key={action.id}
            type="button"
            variant="secondary"
            size="sm"
            disabled={patch.isPending}
            onClick={action.onSelect}
          >
            {action.icon}
            {action.label}
          </Button>
        ))}
        {canSnooze(m) && (
          <Menu
            items={snoozeItems}
            onOpen={() => setClock(Date.now())}
            trigger={
              <Button type="button" variant="secondary" size="sm" disabled={patch.isPending}>
                <Clock size={14} weight="bold" aria-hidden="true" />
                {t("mailbox.snooze.label")}
              </Button>
            }
          />
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onDelete}
          disabled={deleting}
          className="ms-auto shrink-0 text-glaze-danger-fg enabled-hover:bg-glaze-danger-bg enabled-hover:text-glaze-danger-fg"
        >
          {deleteIcon}
          {t("messages.delete")}
        </Button>
      </div>
      <DetailMetadata m={m} snooze={snoozeUntil} />
    </div>
  );
}

function Section({
  title,
  trailing,
  children,
}: {
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[12px] font-bold tracking-wide text-glaze-subtle uppercase">
          {title}
        </h3>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function DetailMetadata({ m, snooze }: { m: V1MessageDetailDto; snooze: string | null }) {
  const { t } = useTranslation();
  const fmt = useDateFormat();

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-glaze-muted">
      {m.isStarred && (
        <Star
          size={15}
          weight="fill"
          className="shrink-0 text-amber-500 lg:hidden"
          aria-label={t("mailbox.views.starred")}
        />
      )}
      {m.category && (
        <>
          <MailCategory category={m.category} />
          <span aria-hidden="true">·</span>
        </>
      )}
      <MailOutcome action={m.action} />
      {m.archivedAt && <span>{t("mailbox.views.archived")}</span>}
      {m.importance === "high" && m.action !== "forward" && (
        <span className="font-medium text-glaze-warn-fg">
          {t("messages.detail.highImportance")}
        </span>
      )}
      <time
        dateTime={m.receivedAt}
        className="ms-auto text-xs text-glaze-muted tabular-nums"
        title={fmt.full(m.receivedAt)}
      >
        {fmt.short(m.receivedAt)}
      </time>
      {snooze && (
        <span className="inline-flex items-center gap-1 text-xs text-glaze-active-icon">
          <Clock size={14} aria-hidden="true" />
          {t("mailbox.snooze.untilBadge", { time: fmt.short(snooze) })}
        </span>
      )}
    </div>
  );
}

function DetailBody({
  m,
  checking,
  recheckImages,
  onSelectThreadMessage,
  onOpenCompose,
}: {
  m: V1MessageDetailDto;
  checking: boolean;
  recheckImages: () => Promise<void>;
  onSelectThreadMessage: (id: string) => void;
  onOpenCompose: (seed: ComposeSeed) => void;
}) {
  const { t } = useTranslation();
  const restriction =
    m.direction === "inbound" &&
    (m.action === "quarantine" || m.category === "spam" || m.category === "phishing")
      ? `${m.action}/${m.category}`
      : null;
  const [imageChoice, setImageChoice] = useState<{
    mode: "show" | "block";
    restriction: string | null;
  }>();
  // An explicit hide survives policy changes. Revoke a previous load before
  // rendering the new policy, without remounting the assistant or losing a draft.
  if (imageChoice?.mode === "show" && imageChoice.restriction !== restriction) {
    setImageChoice(undefined);
  }
  const remoteImages = imageChoice?.mode ?? (restriction ? "auto-restricted" : "auto");
  const [mode, setMode] = useState<"html" | "text">("html");

  const { id: messageId, hasRaw } = m;
  const fallbackText = m.snippet;
  const { query, loading } = useMessageBody(messageId, remoteImages, hasRaw);
  const data = hasRaw && query.isSuccess && !loading ? query.data : undefined;
  const hasHtml = Boolean(data?.html);
  const canSwitch = hasHtml && Boolean(data?.text.trim());
  const shown = Boolean(
    data?.remoteImagesShown && (remoteImages === "show" || remoteImages === "auto"),
  );

  // Keep a rendered frame intact on focus. A new frame (including one
  // restored from plain text) must wait for current image permissions.
  const remoteHtml = mode === "html" && shown ? data?.html : undefined;
  const [approvedHtml, setApprovedHtml] = useState<string | null>();
  const waitingForPolicy = checking && remoteHtml && remoteHtml !== approvedHtml;
  if (!waitingForPolicy && remoteHtml !== approvedHtml) setApprovedHtml(remoteHtml);

  const images =
    !waitingForPolicy && mode === "html" && hasHtml && data?.hasRemoteImages ? (
      <RemoteImagesNotice
        shown={shown}
        source={remoteImages === "auto-restricted" ? "rule" : data.remoteImagesDecision?.source}
        onToggle={() => setImageChoice({ mode: shown ? "block" : "show", restriction })}
      />
    ) : null;

  return (
    <>
      <MessageAssistant m={m} onOpenCompose={onOpenCompose} images={images} />
      <Section
        title={!hasRaw && fallbackText ? t("mailbox.body.preview") : t("mailbox.body.sectionTitle")}
        trailing={
          canSwitch ? (
            <SegmentedControl
              size="sm"
              aria-label={t("mailbox.body.sectionTitle")}
              value={mode}
              options={[
                { value: "html", label: t("mailbox.body.tabHtml") },
                { value: "text", label: t("mailbox.body.tabText") },
              ]}
              onValueChange={(next) => {
                if (next === "html" && shown && data?.hasRemoteImages && !checking) {
                  void recheckImages();
                }
                setMode(next);
              }}
            />
          ) : undefined
        }
      >
        {!hasRaw ? (
          <div className="rounded-inner bg-glaze-soft p-4 text-[13.5px] leading-6 whitespace-pre-wrap text-glaze-ink [overflow-wrap:anywhere]">
            {fallbackText && <p className="m-0 mb-2">{fallbackText}</p>}
            <span className="text-xs text-glaze-muted">{t("messages.detail.noRaw")}</span>
          </div>
        ) : loading || waitingForPolicy ? (
          <p
            role="status"
            className="m-0 rounded-inner bg-glaze-soft p-4 text-[13px] text-glaze-subtle"
          >
            {t("mailbox.body.loading")}
          </p>
        ) : query.isError ? (
          <ReadError message={query.error.message} retry={() => void query.refetch()} />
        ) : (
          <div className="flex flex-col gap-2.5">
            {data && data.attachments.length > 0 && (
              <details
                className="glaze-disclosure rounded-inner bg-glaze-soft"
                open={data.attachments.length <= 2}
              >
                <summary className="px-3 py-2 text-xs font-semibold text-glaze-label">
                  <Paperclip size={14} aria-hidden="true" />
                  {t("mailbox.body.attachmentsTitle", { count: data.attachments.length })}
                  <span className="ms-auto font-normal tabular-nums">
                    {attachmentSize(data.attachments.reduce((size, file) => size + file.size, 0))}
                  </span>
                </summary>
                <div className="flex flex-col gap-1 px-2 pb-2">
                  {data.attachments.map((att) => (
                    <a
                      key={att.id}
                      href={mailboxApi.attachmentUrl(messageId, att.id)}
                      download={att.filename}
                      title={att.filename}
                      aria-label={t("mailbox.body.downloadFile", {
                        name: att.filename,
                        size: attachmentSize(att.size),
                      })}
                      className="flex min-h-10 items-center gap-2 rounded-item bg-glaze-popup px-3 py-2 text-[13px] font-medium text-glaze-ink no-underline transition-colors outline-none hover:bg-glaze-soft-hover focus-visible:ring-2 focus-visible:ring-glaze-accent"
                    >
                      <bdi className="min-w-0 flex-1 [overflow-wrap:anywhere]">{att.filename}</bdi>
                      {data.attachments.length > 1 && (
                        <span className="shrink-0 text-xs text-glaze-muted">
                          {attachmentSize(att.size)}
                        </span>
                      )}
                      <DownloadSimple
                        size={16}
                        weight="bold"
                        className="shrink-0 text-glaze-active-icon"
                        aria-hidden="true"
                      />
                    </a>
                  ))}
                </div>
              </details>
            )}
            {mode === "html" && hasHtml ? (
              <MailHtmlFrame
                title={t("mailbox.body.sectionTitle")}
                html={data?.html ?? ""}
                allowRemoteImages={shown}
              />
            ) : (
              <pre
                dir="auto"
                className="m-0 min-w-0 rounded-inner bg-glaze-soft p-4 font-sans text-[15px] leading-7 whitespace-pre-wrap text-glaze-ink [overflow-wrap:anywhere]"
              >
                {data?.text || fallbackText || t("mailbox.body.empty")}
              </pre>
            )}
          </div>
        )}
      </Section>
      <ThreadSection
        threadId={m.threadId}
        currentId={m.id}
        onSelectMessage={onSelectThreadMessage}
      />
      <MetadataCard m={m} />
    </>
  );
}

function RemoteImagesNotice({
  shown,
  source,
  onToggle,
}: {
  shown: boolean;
  source?: RemoteImagesDecisionSource;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const label = shown
    ? source === "ai"
      ? t("mailbox.body.remoteShownByAi")
      : t("mailbox.body.remoteShown")
    : source === "ai"
      ? t("mailbox.body.remoteBlockedByAi")
      : source === "rule"
        ? t("mailbox.body.remoteBlockedByRule")
        : source === "manual"
          ? t("mailbox.body.remoteBlockedByManual")
          : t("mailbox.body.remoteBlocked");
  const caution = !shown && source !== "manual";
  const Icon = caution ? ShieldWarning : Image;
  return (
    <div
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-1 text-xs leading-5",
        caution ? "bg-glaze-warn-bg/50 text-glaze-warn-fg" : "bg-glaze-soft text-glaze-label",
      )}
    >
      <Icon size={16} weight="bold" aria-hidden="true" />
      <span className="font-medium">{label}</span>
      {!shown && (
        <span className="col-span-full row-start-2 pb-1 text-glaze-muted @min-[480px]:col-span-1 @min-[480px]:col-start-2">
          {t("mailbox.body.remoteHint")}
        </span>
      )}
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          "glaze-focus col-start-3 row-start-1 min-h-8 cursor-pointer rounded-full px-2 text-xs font-semibold text-glaze-ink transition-colors hover:bg-glaze-soft-hover",
          !shown && "@min-[480px]:row-span-2",
        )}
      >
        {t(shown ? "mailbox.body.hideRemote" : "mailbox.body.showRemote")}
      </button>
    </div>
  );
}

function MetadataCard({ m }: { m: V1MessageDetailDto }) {
  const { t } = useTranslation();
  const fmt = useDateFormat();

  return (
    <details className="glaze-disclosure rounded-inner border border-glaze-line/60 bg-glaze-soft">
      <summary className="rounded-inner px-4 py-3 text-[13px]">
        <span className="font-semibold text-glaze-ink">{t("messages.detail.metadata")}</span>
        <span className="ms-auto truncate font-glaze-mono text-xs text-glaze-muted">
          {fmt.short(m.receivedAt)}
        </span>
      </summary>
      <div className="@container/card border-t border-glaze-divider/80 px-4 py-3.5">
        <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] [overflow-wrap:anywhere] @min-[400px]/card:grid-cols-[auto_minmax(0,1fr)] @min-[400px]/card:gap-y-2 @max-[400px]/card:[&_dt:not(:first-child)]:mt-2">
          <dt className="font-medium text-glaze-muted">{t("messages.detail.from")}</dt>
          <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">{senderOf(m)}</dd>
          <dt className="font-medium text-glaze-muted">{t("messages.detail.to")}</dt>
          <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">{m.toAddress}</dd>
          {m.replyTo && m.replyTo !== m.fromAddress && (
            <>
              <dt className="font-medium text-glaze-muted">{t("mailbox.body.replyTo")}</dt>
              <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">{m.replyTo}</dd>
            </>
          )}
          {m.cc.length > 0 && (
            <>
              <dt className="font-medium text-glaze-muted">{t("mailbox.compose.ccLabel")}</dt>
              <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">
                {m.cc.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ")}
              </dd>
            </>
          )}
          {m.direction === "outbound" && m.bcc.length > 0 && (
            <>
              <dt className="font-medium text-glaze-muted">{t("mailbox.compose.bccLabel")}</dt>
              <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">
                {m.bcc.map((a) => a.address).join(", ")}
              </dd>
            </>
          )}
          <dt className="font-medium text-glaze-muted">
            {m.direction === "outbound" ? t("outbox.sentAtLabel") : t("messages.detail.receivedAt")}
          </dt>
          <dd className="m-0 font-glaze-mono text-glaze-ink">{fmt.full(m.receivedAt)}</dd>
          {m.direction === "inbound" && (
            <>
              <dt className="font-medium text-glaze-muted">{t("messages.detail.authResult")}</dt>
              <dd className="m-0 text-glaze-ink">
                {(["spf", "dkim", "dmarc"] as const)
                  .map((k) => `${k.toUpperCase()} ${authLabel(m.auth[k])}`)
                  .join(" · ")}
              </dd>
            </>
          )}
        </dl>
      </div>
    </details>
  );
}

function ReadError({ message, retry }: { message: string; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-inner bg-glaze-danger-bg p-3 text-sm text-glaze-danger-fg [overflow-wrap:anywhere]"
    >
      <span>{message}</span>
      <Button variant="secondary" size="sm" onClick={retry}>
        {t("common.retry")}
      </Button>
    </div>
  );
}

function ThreadSection({
  threadId,
  currentId,
  onSelectMessage,
}: {
  threadId: string;
  currentId: string;
  onSelectMessage: (id: string) => void;
}) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  const query = useThread(threadId);
  const items = query.data?.items ?? [];

  if (query.isError && !items.length)
    return <ReadError message={query.error.message} retry={() => void query.refetch()} />;
  if (items.length <= 1) return null;

  return (
    <Section title={t("mailbox.thread.sectionTitle", { count: items.length })}>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((item) => {
          const isCurrent = item.id === currentId;
          return (
            <li key={item.id}>
              <button
                type="button"
                disabled={isCurrent}
                onClick={() => onSelectMessage(item.id)}
                className={cn(
                  "glaze-focus flex w-full flex-col gap-1 rounded-inner border px-3.5 py-2.5 text-left transition-colors",
                  isCurrent
                    ? "cursor-default border-glaze-accent/40 bg-glaze-active-bg"
                    : "cursor-pointer border-glaze-line/60 bg-glaze-soft hover:border-glaze-divider hover:bg-glaze-soft-hover",
                )}
              >
                <div className="flex w-full min-w-0 items-center justify-between gap-2 text-[12px]">
                  <span className="truncate font-semibold text-glaze-ink">
                    {item.direction === "outbound"
                      ? `${t("mailbox.sentBadge")} → ${item.toAddress}`
                      : senderOf(item)}
                  </span>
                  <span className="shrink-0 font-glaze-mono text-[11.5px] text-glaze-muted">
                    {isCurrent ? t("mailbox.thread.current") : fmt.short(item.receivedAt)}
                  </span>
                </div>
                {(item.summary || item.snippet) && (
                  <p className="m-0 line-clamp-1 text-[12px] text-glaze-muted">
                    {item.summary || item.snippet}
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
