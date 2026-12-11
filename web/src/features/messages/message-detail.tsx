import {
  Archive,
  ArrowBendUpLeft,
  Check,
  Clock,
  Copy,
  DownloadSimple,
  EnvelopeSimple,
  EnvelopeSimpleOpen,
  Image,
  Paperclip,
  Sparkle,
  Star,
  Trash,
} from "@phosphor-icons/react";
import type { V1MessageDetailDto } from "@server/api/dto";
import type { Action } from "@server/domain/types";
import { cn } from "cn";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type AiTone,
  mailboxApi,
  type RemoteImagesMode,
  useAiDraft,
  useBatchMessages,
  useMailboxMessage,
  useMessageBody,
  useMessageFeedback,
  usePatchMessage,
  useThread,
} from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Drawer } from "@/components/ui/drawer";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { Menu, type MenuItemConfig } from "@/components/ui/menu";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusPill } from "@/components/ui/status-pill";
import { useToast } from "@/components/ui/toast";
import { resolveLocale } from "@/i18n";
import { formatPercent, useDateFormat } from "@/lib/format";
import {
  authLabel,
  categoryHue,
  pathLabel,
  STORED_ACTION_STATUS,
  storedActionLabel,
} from "@/lib/labels";
import { PRESS_CLASS } from "@/lib/motion";
import { safeSetMailHtml } from "@/lib/safe-html";
import type { ComposeSeed } from "./compose-dialog";
import { senderOf } from "./message-table";

function computeSnoozeIso(preset: "tonight" | "tomorrow" | "nextWeek"): string {
  const now = new Date();
  const d = new Date(now);
  if (preset === "tonight") {
    d.setHours(20, 0, 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
  } else if (preset === "tomorrow") {
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
  } else {
    const day = d.getDay();
    const diff = (8 - day) % 7 || 7;
    d.setDate(d.getDate() + diff);
    d.setHours(9, 0, 0, 0);
  }
  return d.toISOString();
}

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
  const patch = usePatchMessage();
  const batch = useBatchMessages();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const msgId = query.data?.id;
  const msgDir = query.data?.direction;
  const msgRead = query.data?.isRead;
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

  const title = query.data
    ? query.data.subject || t("common.noSubject")
    : query.isError
      ? t("messages.detail.loadFailed")
      : t("common.loading");

  async function confirmDelete() {
    if (!query.data) return;
    try {
      const res = await batch.mutateAsync({ ids: [query.data.id], op: "delete" });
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
    const subject = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`;
    if (m.direction === "outbound") {
      // Following up on mail we sent: address the original recipients, not ourselves
      onOpenCompose({
        replyToMessageId: m.id,
        threadId: m.threadId,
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
        open={id !== ""}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmOpen(false);
            onClose();
          }
        }}
        side="right"
        className="w-[calc(100vw-24px)] sm:w-[min(calc(100vw-24px),max(50vw,640px))]"
        title={title}
        description={
          query.data
            ? query.data.direction === "outbound"
              ? t("mailbox.toPrefix", { to: query.data.toAddress })
              : senderOf(query.data)
            : undefined
        }
        footer={
          query.data ? (
            <div className="flex w-full items-center gap-2.5">
              {query.data.hasRaw && (
                <a
                  href={mailboxApi.rawUrl(query.data.id)}
                  download={`${query.data.id}.eml`}
                  className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-glaze-pill px-4 text-[13.5px] font-semibold text-glaze-ink no-underline hover:bg-glaze-line/70 ${PRESS_CLASS}`}
                >
                  <DownloadSimple size={16} weight="bold" aria-hidden="true" />
                  {t("messages.detail.downloadRaw")}
                </a>
              )}
              <Button
                type="button"
                variant="danger"
                onClick={() => setConfirmOpen(true)}
                disabled={batch.isPending}
                className={query.data.hasRaw ? "shrink-0" : "w-full"}
              >
                <Trash size={15} weight="bold" aria-hidden="true" />
                {t("messages.delete")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {query.data ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2.5">
              <DetailActionToolbar m={query.data} onReply={() => openManualReply(query.data)} />
              <DetailStatusBadges m={query.data} />
            </div>
            <DetailBody
              key={query.data.id}
              m={query.data}
              onSelectThreadMessage={onSelectMessage}
              onOpenCompose={onOpenCompose}
            />
          </div>
        ) : query.isError ? (
          <p className="m-0 text-[14px] text-glaze-danger-fg">{query.error.message}</p>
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
        title={t("messages.deleteConfirmTitle")}
        description={t("messages.deleteConfirmDesc", { count: 1 })}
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

function DetailActionToolbar({ m, onReply }: { m: V1MessageDetailDto; onReply: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const patch = usePatchMessage();

  const snoozeItems: MenuItemConfig[] = [
    {
      id: "tonight",
      label: t("mailbox.snooze.tonight"),
      onSelect: () => {
        patch.mutate(
          { id: m.id, patch: { snoozedUntil: computeSnoozeIso("tonight") } },
          { onSuccess: () => toast({ title: t("mailbox.snooze.saved"), status: "normal" }) },
        );
      },
    },
    {
      id: "tomorrow",
      label: t("mailbox.snooze.tomorrow"),
      onSelect: () => {
        patch.mutate(
          { id: m.id, patch: { snoozedUntil: computeSnoozeIso("tomorrow") } },
          { onSuccess: () => toast({ title: t("mailbox.snooze.saved"), status: "normal" }) },
        );
      },
    },
    {
      id: "nextWeek",
      label: t("mailbox.snooze.nextWeek"),
      onSelect: () => {
        patch.mutate(
          { id: m.id, patch: { snoozedUntil: computeSnoozeIso("nextWeek") } },
          { onSuccess: () => toast({ title: t("mailbox.snooze.saved"), status: "normal" }) },
        );
      },
    },
    ...(m.snoozedUntil
      ? [
          {
            id: "clear",
            label: t("mailbox.snooze.clear"),
            separatorBefore: true,
            onSelect: () => {
              patch.mutate(
                { id: m.id, patch: { snoozedUntil: null } },
                {
                  onSuccess: () => toast({ title: t("mailbox.snooze.cleared"), status: "normal" }),
                },
              );
            },
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="primary" size="sm" onClick={onReply}>
        <ArrowBendUpLeft size={14} weight="bold" aria-hidden="true" />
        {m.direction === "outbound" ? t("outbox.followUpBtn") : t("mailbox.compose.replyTitle")}
      </Button>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => patch.mutate({ id: m.id, patch: { isStarred: !m.isStarred } })}
      >
        <Star
          size={14}
          weight={m.isStarred ? "fill" : "bold"}
          className={m.isStarred ? "text-amber-500" : undefined}
          aria-hidden="true"
        />
        {m.isStarred ? t("mailbox.unstar") : t("mailbox.star")}
      </Button>

      {m.direction === "inbound" && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => patch.mutate({ id: m.id, patch: { isRead: !m.isRead } })}
        >
          {m.isRead ? (
            <EnvelopeSimple size={14} weight="bold" aria-hidden="true" />
          ) : (
            <EnvelopeSimpleOpen size={14} weight="bold" aria-hidden="true" />
          )}
          {m.isRead ? t("mailbox.markUnread") : t("mailbox.markRead")}
        </Button>
      )}

      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => patch.mutate({ id: m.id, patch: { archived: !m.archivedAt } })}
      >
        <Archive size={14} weight="bold" aria-hidden="true" />
        {m.archivedAt ? t("mailbox.unarchive") : t("mailbox.archive")}
      </Button>

      {m.direction === "inbound" && (
        <Menu
          items={snoozeItems}
          trigger={
            <Button type="button" variant="secondary" size="sm">
              <Clock size={14} weight="bold" aria-hidden="true" />
              {t("mailbox.snooze.label")}
            </Button>
          }
        />
      )}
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
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-[12px] font-bold tracking-wide text-glaze-subtle uppercase">
          {title}
        </h3>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function DetailStatusBadges({ m }: { m: V1MessageDetailDto }) {
  const { t } = useTranslation();
  const fmt = useDateFormat();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {m.category && (
        <HueTag hue={categoryHue(m.category)}>{t(`domain.categories.${m.category}`)}</HueTag>
      )}
      <StatusPill status={STORED_ACTION_STATUS[m.action]}>{storedActionLabel(m.action)}</StatusPill>
      {m.importance === "high" && (
        <HueTag hue="peach">{t("messages.detail.highImportance")}</HueTag>
      )}
      {m.snoozedUntil && (
        <HueTag hue="lilac">
          {t("mailbox.snooze.untilBadge", { time: fmt.short(m.snoozedUntil) })}
        </HueTag>
      )}
      {m.digested && m.direction === "inbound" && (
        <HueTag tone="neutral">{t("messages.detail.digested")}</HueTag>
      )}
    </div>
  );
}

function DetailBody({
  m,
  onSelectThreadMessage,
  onOpenCompose,
}: {
  m: V1MessageDetailDto;
  onSelectThreadMessage: (id: string) => void;
  onOpenCompose: (seed: ComposeSeed) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();

  const facts: [string, string | null | undefined][] = [
    [t("messages.detail.otp"), m.keyInfo.verificationCode],
    [t("messages.detail.amount"), m.keyInfo.amount],
    [t("messages.detail.deadline"), m.keyInfo.deadline],
    [t("messages.detail.tracking"), m.keyInfo.trackingNumber],
  ];
  const shown = facts.filter((f): f is [string, string] => Boolean(f[1]));
  const showAiInsights = m.direction === "inbound" || Boolean(m.summary) || shown.length > 0;

  function copyFact(label: string, value: string) {
    void navigator.clipboard?.writeText(value).then(() => {
      toast({ title: t("mailbox.copiedValue", { label, value }), status: "normal" });
    });
  }

  return (
    <>
      {/* Sanitized Mail Body & Attachments */}
      <MailBodySection
        key={m.id}
        messageId={m.id}
        hasRaw={m.hasRaw}
        fallbackText={m.snippet ?? m.summary}
      />

      {/* AI Smart Reply */}
      {m.direction === "inbound" && <AiReplyCard m={m} onOpenCompose={onOpenCompose} />}

      {/* Conversation Thread */}
      <ThreadSection
        threadId={m.threadId}
        currentId={m.id}
        onSelectMessage={onSelectThreadMessage}
      />

      {/* Secondary Details (Default Collapsed) */}
      <div className="flex flex-col gap-2.5">
        {showAiInsights && <AiInsightsCard m={m} shown={shown} onCopyFact={copyFact} />}
        <MetadataCard m={m} />
      </div>
    </>
  );
}

function CollapsibleCard({
  title,
  icon,
  preview,
  children,
}: {
  title: string;
  icon?: ReactNode;
  preview?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="glaze-disclosure rounded-inner border border-glaze-line/60 bg-glaze-soft">
      <summary className="rounded-inner px-4 py-3 text-[13px] outline-none transition-colors hover:bg-glaze-soft-hover/70 focus-visible:ring-2 focus-visible:ring-glaze-accent focus-visible:ring-inset">
        {icon}
        <span className="font-semibold text-glaze-ink">{title}</span>
        {preview && (
          <span className="ml-auto truncate text-[12px] text-glaze-muted">{preview}</span>
        )}
      </summary>
      <div className="border-t border-glaze-divider/80 px-4 py-3.5">{children}</div>
    </details>
  );
}

function AiInsightsCard({
  m,
  shown,
  onCopyFact,
}: {
  m: V1MessageDetailDto;
  shown: [string, string][];
  onCopyFact: (label: string, value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const steps = m.trace?.steps ?? [];

  const preview =
    m.direction === "inbound"
      ? `${t(`messages.detail.handledShort.${m.action}`)} · ${m.decisionReason}`
      : m.summary
        ? t("messages.detail.aiSummary")
        : undefined;

  return (
    <CollapsibleCard
      title={t("messages.detail.aiCardTitle")}
      icon={
        <Sparkle
          size={14}
          weight="fill"
          className="shrink-0 text-glaze-active-icon"
          aria-hidden="true"
        />
      }
      preview={preview}
    >
      <div className="divide-y divide-glaze-divider/70">
        {m.summary && (
          <div className="py-3 first:pt-0 last:pb-0">
            <div className="mb-1.5 text-[11.5px] font-semibold text-glaze-subtle">
              {t("messages.detail.aiSummary")}
            </div>
            <p className="m-0 text-[13.5px] leading-6 text-glaze-ink">{m.summary}</p>
          </div>
        )}

        {shown.length > 0 && (
          <div className="py-3 first:pt-0 last:pb-0">
            <div className="mb-2 text-[11.5px] font-semibold text-glaze-subtle">
              {t("messages.detail.keyInfo")}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {shown.map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onCopyFact(label, value)}
                  className="group flex cursor-pointer flex-col items-start rounded-inner bg-glaze-active-bg px-3.5 py-2.5 text-left transition-colors outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-glaze-accent"
                >
                  <span className="flex w-full items-center justify-between text-[11px] font-semibold text-glaze-active-icon">
                    <span>{label}</span>
                    <Copy
                      size={12}
                      weight="bold"
                      className="opacity-60 group-hover:opacity-100"
                      aria-hidden="true"
                    />
                  </span>
                  <span className="mt-0.5 font-glaze-mono text-[14px] font-bold text-glaze-active-fg tabular-nums [overflow-wrap:anywhere]">
                    {value}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {m.direction === "inbound" && (
          <div className="py-3 first:pt-0 last:pb-0">
            <div className="mb-1 text-[11.5px] font-semibold text-glaze-subtle">
              {t("messages.detail.handling")}
            </div>
            <p className="m-0 text-[13px] font-medium text-glaze-ink">
              {t(`messages.detail.handled.${m.action}`)}
            </p>
            {m.decisionReason && (
              <p className="m-0 mt-0.5 text-[13px] text-glaze-label">
                {t("messages.detail.reasonLine", { reason: m.decisionReason })}
              </p>
            )}
            {m.trace?.escalation && (
              <p className="m-0 mt-0.5 text-[13px] text-glaze-label">
                {t("messages.detail.escalationReason", { reason: m.trace.escalation })}
              </p>
            )}
            {steps.length > 0 && (
              <details className="group/trace mt-2">
                <summary className="w-fit cursor-pointer rounded-sm text-[12.5px] text-glaze-muted outline-none hover:text-glaze-ink focus-visible:ring-2 focus-visible:ring-glaze-accent">
                  {t("messages.detail.traceToggle", { count: steps.length })}
                </summary>
                <ol className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                  {steps.map((st, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: step order is fixed
                    <li key={i} className="flex flex-wrap items-center gap-2">
                      <span className="font-glaze-mono text-[12px] text-glaze-subtle">
                        {i + 1}.
                      </span>
                      <span className="font-medium text-glaze-ink">{pathLabel(st.classifier)}</span>
                      {st.ok ? (
                        <>
                          {st.category && (
                            <HueTag hue={categoryHue(st.category)} size="sm">
                              {t(`domain.categories.${st.category}`)}
                            </HueTag>
                          )}
                          {st.confidence != null && (
                            <span className="font-glaze-mono text-[12px] text-glaze-muted">
                              {t("messages.detail.confidence", {
                                value: formatPercent(st.confidence, locale),
                              })}
                            </span>
                          )}
                        </>
                      ) : (
                        <StatusPill status="error" size="sm">
                          {t("messages.detail.stepFailed", {
                            error: st.error || t("common.unknownError"),
                          })}
                        </StatusPill>
                      )}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        )}

        {m.direction === "inbound" && (
          <div className="py-3 first:pt-0 last:pb-0">
            <div className="mb-2 text-[11.5px] font-semibold text-glaze-subtle">
              {t("mailbox.feedback.sectionTitle")}
            </div>
            <FeedbackPanel m={m} />
          </div>
        )}
      </div>
    </CollapsibleCard>
  );
}

function MetadataCard({ m }: { m: V1MessageDetailDto }) {
  const { t } = useTranslation();
  const fmt = useDateFormat();

  return (
    <CollapsibleCard
      title={t("messages.detail.metadata")}
      preview={<span className="font-glaze-mono">{fmt.short(m.receivedAt)}</span>}
    >
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
        <dt className="font-medium text-glaze-muted">{t("messages.detail.from")}</dt>
        <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">{senderOf(m)}</dd>
        <dt className="font-medium text-glaze-muted">{t("messages.detail.to")}</dt>
        <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">{m.toAddress}</dd>
        {m.cc.length > 0 && (
          <>
            <dt className="font-medium text-glaze-muted">{t("mailbox.compose.ccLabel")}</dt>
            <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">
              {m.cc.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ")}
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
    </CollapsibleCard>
  );
}

function AiReplyCard({
  m,
  onOpenCompose,
}: {
  m: V1MessageDetailDto;
  onOpenCompose: (seed: ComposeSeed) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const inputId = useId();
  const aiDraft = useAiDraft();
  const [instruction, setInstruction] = useState("");
  const [tone, setTone] = useState<AiTone>("professional");

  async function generate(customPrompt?: string) {
    const instr = (customPrompt ?? instruction).trim();
    if (!instr) return;
    try {
      const res = await aiDraft.mutateAsync({
        messageId: m.id,
        instruction: instr,
        tone,
        saveAsDraft: true,
      });
      setInstruction("");
      toast({ title: t("mailbox.aiReply.generatedToast"), status: "normal" });
      if (res.draft) {
        onOpenCompose({ draft: res.draft });
      } else {
        onOpenCompose({
          replyToMessageId: m.id,
          threadId: m.threadId,
          to: [{ address: m.replyTo || m.fromAddress }],
          subject: res.generated.subject,
          textBody: res.generated.textBody,
        });
      }
    } catch (err) {
      toast({
        title: t("mailbox.aiReply.failedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  const tones: AiTone[] = ["professional", "concise", "friendly"];

  return (
    <div className="flex flex-col gap-3 rounded-inner border border-glaze-line/70 bg-glaze-soft p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-bold tracking-wide text-glaze-subtle uppercase">
          <Sparkle size={14} weight="fill" className="text-glaze-active-icon" aria-hidden="true" />
          <span>{t("mailbox.aiReply.sectionTitle")}</span>
        </div>

        <div className="inline-flex items-center gap-0.5 rounded-full bg-glaze-pill p-0.5">
          {tones.map((tn) => (
            <button
              key={tn}
              type="button"
              aria-pressed={tone === tn}
              onClick={() => setTone(tn)}
              className={cn(
                "cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
                tone === tn
                  ? "bg-glaze-popup text-glaze-ink shadow-xs"
                  : "text-glaze-subtle hover:text-glaze-ink",
              )}
            >
              {t(`mailbox.aiReply.tones.${tn}`)}
            </button>
          ))}
        </div>
      </div>

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void generate();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {t("mailbox.aiReply.sectionTitle")}
        </label>
        <Input
          id={inputId}
          name="instruction"
          surface="white"
          value={instruction}
          placeholder={t("mailbox.aiReply.placeholder")}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.nativeEvent.isComposing) {
              e.preventDefault();
            }
          }}
        />
        <Button
          type="submit"
          variant="primary"
          size="sm"
          className="shrink-0"
          disabled={aiDraft.isPending || !instruction.trim()}
        >
          <Sparkle size={14} weight="fill" aria-hidden="true" />
          {aiDraft.isPending
            ? t("mailbox.aiReply.generatingBtn")
            : t("mailbox.aiReply.generateBtn")}
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            [t("mailbox.aiReply.quickAck"), "礼貌确认已收到邮件，告知会尽快处理"],
            [t("mailbox.aiReply.quickAccept"), "同意对方的提议与安排，并礼貌确认"],
            [t("mailbox.aiReply.quickDecline"), "礼貌且得体地婉拒，感谢对方来信"],
          ] as const
        ).map(([label, prompt]) => (
          <button
            key={label}
            type="button"
            disabled={aiDraft.isPending}
            onClick={() => void generate(prompt)}
            className="cursor-pointer rounded-full border border-glaze-line/70 bg-glaze-popup/80 px-2.5 py-1 text-[11.5px] font-medium text-glaze-label transition-colors hover:border-glaze-accent/40 hover:bg-glaze-active-bg hover:text-glaze-active-fg disabled:opacity-50"
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function MailBodySection({
  messageId,
  hasRaw,
  fallbackText,
}: {
  messageId: string;
  hasRaw: boolean;
  fallbackText: string | null;
}) {
  const { t } = useTranslation();
  const [remoteImages, setRemoteImages] = useState<RemoteImagesMode>("auto");
  const [mode, setMode] = useState<"html" | "text">("html");
  const htmlContainerRef = useRef<HTMLDivElement>(null);

  const query = useMessageBody(messageId, remoteImages, hasRaw);
  const data = query.data;
  const hasHtml = Boolean(data?.html);
  const decisionSource = data?.remoteImagesDecision?.source;
  const blockedLabel =
    decisionSource === "ai"
      ? t("mailbox.body.remoteBlockedByAi")
      : decisionSource === "rule"
        ? t("mailbox.body.remoteBlockedByRule")
        : decisionSource === "manual"
          ? t("mailbox.body.remoteBlockedByManual")
          : t("mailbox.body.remoteBlocked");

  useEffect(() => {
    if (mode === "html" && data?.html && htmlContainerRef.current) {
      safeSetMailHtml(htmlContainerRef.current, data.html);
    }
  }, [mode, data?.html]);

  return (
    <Section
      title={t("mailbox.body.sectionTitle")}
      trailing={
        hasHtml ? (
          <SegmentedControl
            size="sm"
            ariaLabel={t("mailbox.body.sectionTitle")}
            value={mode}
            options={[
              { value: "html", label: t("mailbox.body.tabHtml") },
              { value: "text", label: t("mailbox.body.tabText") },
            ]}
            onValueChange={setMode}
          />
        ) : undefined
      }
    >
      {!hasRaw ? (
        <div className="rounded-inner bg-glaze-soft p-4 text-[13.5px] leading-6 whitespace-pre-wrap text-glaze-ink">
          {fallbackText || t("messages.detail.noRaw")}
        </div>
      ) : query.isPending ? (
        <p className="m-0 rounded-inner bg-glaze-soft p-4 text-[13px] text-glaze-subtle">
          {t("mailbox.body.loading")}
        </p>
      ) : query.isError ? (
        <p className="m-0 text-[13px] text-glaze-danger-fg">{query.error.message}</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {mode === "html" &&
            hasHtml &&
            data?.hasRemoteImages &&
            (!data.remoteImagesShown ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-inner bg-glaze-active-bg px-3.5 py-2 text-[12px] text-glaze-active-fg">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Image size={14} weight="bold" aria-hidden="true" />
                  {blockedLabel}
                </span>
                <button
                  type="button"
                  disabled={query.isFetching}
                  onClick={() => setRemoteImages("show")}
                  className="cursor-pointer rounded-full bg-glaze-popup px-2.5 py-0.5 text-[11.5px] font-bold text-glaze-active-fg shadow-xs hover:brightness-95 disabled:cursor-wait disabled:opacity-60"
                >
                  {t("mailbox.body.showRemote")}
                </button>
              </div>
            ) : decisionSource === "ai" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-inner bg-glaze-soft px-3.5 py-1.5 text-[12px] text-glaze-muted">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Sparkle
                    size={13}
                    weight="fill"
                    className="text-glaze-active-icon"
                    aria-hidden="true"
                  />
                  {t("mailbox.body.remoteShownByAi")}
                </span>
                <button
                  type="button"
                  disabled={query.isFetching}
                  onClick={() => setRemoteImages("block")}
                  className="cursor-pointer rounded-full bg-glaze-popup px-2.5 py-0.5 text-[11.5px] font-semibold text-glaze-label shadow-xs hover:text-glaze-ink disabled:cursor-wait disabled:opacity-60"
                >
                  {t("mailbox.body.hideRemote")}
                </button>
              </div>
            ) : null)}

          {mode === "html" && hasHtml ? (
            <div
              ref={htmlContainerRef}
              className="max-h-[460px] overflow-auto rounded-inner border border-glaze-line/60 bg-glaze-popup p-4 text-[13.5px] leading-6 text-glaze-ink [&_a]:text-glaze-active-icon [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-glaze-line [&_blockquote]:pl-3 [&_img]:max-w-full [&_pre]:overflow-x-auto"
            />
          ) : (
            <pre className="m-0 max-h-[460px] overflow-auto rounded-inner bg-glaze-soft p-4 font-sans text-[13.5px] leading-6 whitespace-pre-wrap text-glaze-ink [overflow-wrap:anywhere]">
              {data?.text || fallbackText || t("mailbox.body.empty")}
            </pre>
          )}

          {data && data.attachments.length > 0 && (
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="text-[11.5px] font-semibold text-glaze-subtle">
                {t("mailbox.body.attachmentsTitle", { count: data.attachments.length })}
              </span>
              <div className="flex flex-wrap gap-2">
                {data.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={mailboxApi.attachmentUrl(messageId, att.id)}
                    download={att.filename}
                    className="inline-flex items-center gap-1.5 rounded-full bg-glaze-pill px-3 py-1.5 text-[12px] font-semibold text-glaze-ink no-underline transition-colors hover:bg-glaze-active-bg hover:text-glaze-active-fg"
                  >
                    <Paperclip size={13} weight="bold" aria-hidden="true" />
                    <span className="max-w-[200px] truncate">{att.filename}</span>
                    <span className="font-glaze-mono text-[11px] text-glaze-muted">
                      ({Math.max(1, Math.round(att.size / 1024))} KB)
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Section>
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
                  "flex w-full flex-col gap-1 rounded-inner border px-3.5 py-2.5 text-left transition-colors",
                  isCurrent
                    ? "cursor-default border-glaze-accent/40 bg-glaze-active-bg"
                    : "cursor-pointer border-glaze-line/60 bg-glaze-soft hover:bg-glaze-pill",
                )}
              >
                <div className="flex items-center justify-between gap-2 text-[12px]">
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

const FEEDBACK_ACTIONS = ["forward", "digest", "quarantine"] as const;

function FeedbackPanel({ m }: { m: V1MessageDetailDto }) {
  const { t } = useTranslation();
  const toast = useToast();
  const groupId = useId();
  const feedback = useMessageFeedback();
  const [ruleScope, setRuleScope] = useState<"none" | "domain" | "address">("none");

  const address = m.fromAddress.toLowerCase();
  const domain = address.slice(address.lastIndexOf("@") + 1);
  const scopes = [
    ["none", t("mailbox.feedback.scopeNone")],
    ...(domain ? [["domain", t("mailbox.feedback.scopeDomain", { value: domain })] as const] : []),
    ...(address
      ? [["address", t("mailbox.feedback.scopeAddress", { value: address })] as const]
      : []),
  ] as const;

  async function applyFeedback(action: Action) {
    const actionLabel = t(`mailbox.feedback.to.${action as (typeof FEEDBACK_ACTIONS)[number]}`);
    try {
      const res = await feedback.mutateAsync({
        id: m.id,
        action,
        ...(ruleScope !== "none" ? { createSenderRule: { match: ruleScope } } : {}),
      });
      toast({
        title: res.senderRule
          ? t("mailbox.feedback.savedWithRuleToast", {
              action: actionLabel,
              value: res.senderRule.value,
            })
          : t("mailbox.feedback.savedToast", { action: actionLabel }),
        status: "normal",
      });
    } catch (err) {
      toast({
        title: t("mailbox.feedback.failedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1 text-[12.5px] text-glaze-muted">
          {t("mailbox.feedback.scopeLegend")}
        </legend>
        {scopes.map(([val, label]) => {
          const radioId = `${groupId}-${val}`;
          return (
            <div key={val} className="flex min-w-0 items-center gap-2">
              <input
                id={radioId}
                type="radio"
                name={`rule-scope-${groupId}`}
                value={val}
                checked={ruleScope === val}
                onChange={() => setRuleScope(val)}
                className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-glaze-accent"
              />
              <label
                htmlFor={radioId}
                className="min-w-0 cursor-pointer text-[12.5px] text-glaze-ink [overflow-wrap:anywhere]"
              >
                {label}
              </label>
            </div>
          );
        })}
      </fieldset>

      <div className="flex flex-wrap items-center gap-2">
        {FEEDBACK_ACTIONS.map((action) => {
          const isCurrent = m.action === action;
          return (
            <Button
              key={action}
              type="button"
              variant="secondary"
              size="sm"
              // 只改这一封时，选当前方式没有任何效果
              disabled={feedback.isPending || (isCurrent && ruleScope === "none")}
              onClick={() => void applyFeedback(action)}
            >
              {isCurrent && <Check size={14} weight="bold" aria-hidden="true" />}
              {t(`mailbox.feedback.to.${action}`)}
              {isCurrent && (
                <span className="text-glaze-muted">{t("mailbox.feedback.current")}</span>
              )}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
