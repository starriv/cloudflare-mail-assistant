import { Tabs } from "@base-ui/react/tabs";
import {
  Article,
  CaretDown,
  Check,
  Copy,
  NotePencil,
  SlidersHorizontal,
} from "@phosphor-icons/react";
import type { V1MessageDetailDto } from "@server/api/dto";
import type { Action } from "@server/domain/types";
import { cn } from "cn";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type AiTone, ApiError, useAiDraft, useMessageFeedback } from "@/api";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { StatusPill } from "@/components/ui/status-pill";
import { useToast } from "@/components/ui/toast";
import { resolveLocale } from "@/i18n";
import { formatPercent } from "@/lib/format";
import { pathLabel } from "@/lib/labels";
import { useCopy } from "@/lib/use-copy";
import type { ComposeSeed } from "./compose-dialog";

interface AssistantProps {
  m: V1MessageDetailDto;
  onOpenCompose: (seed: ComposeSeed) => void;
  images: ReactNode;
}

const tabClass = cn(
  "mail-tab inline-flex min-h-11 grow items-center justify-center gap-1.5 px-1 text-xs font-medium whitespace-nowrap text-glaze-muted data-active:font-semibold data-active:text-glaze-ink",
  "@min-[400px]:grow-0 @min-[400px]:px-3 @min-[400px]:text-[13px]",
);

export function MessageAssistant({ m, onOpenCompose, images }: AssistantProps) {
  const { t } = useTranslation();
  const panelId = useId();
  const [panel, setPanel] = useState<"analysis" | "reply" | "actions">("analysis");
  // Choose the initial view once. Opening a keyboard should never collapse a reply.
  const [expanded, setExpanded] = useState(() => !window.matchMedia("(max-height: 600px)").matches);
  const feedback = useMessageFeedback();
  const inbound = m.direction === "inbound";
  const facts: [string, string | null | undefined][] = [
    [t("messages.detail.otp"), m.keyInfo.verificationCode],
    [t("messages.detail.amount"), m.keyInfo.amount],
    [t("messages.detail.deadline"), m.keyInfo.deadline],
    [t("messages.detail.tracking"), m.keyInfo.trackingNumber],
  ];
  const shown = facts.filter((f): f is [string, string] => Boolean(f[1]));

  if (!inbound && !m.summary && !shown.length) {
    return (
      images && (
        <div className="@container overflow-clip rounded-inner [--glaze-accent-700:var(--glaze-n800)]">
          {images}
        </div>
      )
    );
  }

  return (
    <section
      aria-label={t("messages.detail.assistant")}
      className="@container min-w-0 rounded-inner border border-glaze-divider bg-glaze-card [--glaze-accent-500:var(--glaze-n600)] [--glaze-accent-700:var(--glaze-n800)]"
    >
      <Tabs.Root
        value={expanded ? panel : null}
        onValueChange={(value) => {
          setPanel(value);
          setExpanded(true);
        }}
      >
        <div className="flex items-center px-1 @min-[400px]:px-2">
          <Tabs.List
            className="flex min-w-0 flex-1 flex-wrap items-center @min-[400px]:gap-1"
            aria-label={t("messages.detail.assistant")}
          >
            <Tabs.Tab value="analysis" className={tabClass}>
              <Article size={16} weight="bold" className="@max-[288px]:hidden" aria-hidden="true" />
              {t("messages.detail.aiCardTitle")}
            </Tabs.Tab>
            {inbound && (
              <>
                <Tabs.Tab value="reply" className={tabClass}>
                  <NotePencil
                    size={16}
                    weight="bold"
                    className="@max-[316px]:hidden"
                    aria-hidden="true"
                  />
                  {t("mailbox.aiReply.sectionTitle")}
                </Tabs.Tab>
                <Tabs.Tab value="actions" className={tabClass}>
                  <SlidersHorizontal
                    size={16}
                    weight="bold"
                    className="@max-[316px]:hidden"
                    aria-hidden="true"
                  />
                  {t("messages.detail.nextSteps")}
                </Tabs.Tab>
              </>
            )}
          </Tabs.List>
          <button
            type="button"
            className="glaze-focus inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-glaze-muted transition-colors hover:bg-glaze-pill hover:text-glaze-ink"
            aria-label={t(
              expanded ? "messages.detail.collapseAssistant" : "messages.detail.expandAssistant",
            )}
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => setExpanded(!expanded)}
          >
            <CaretDown
              size={15}
              weight="bold"
              aria-hidden="true"
              className={cn("motion-safe:transition-transform", expanded && "rotate-180")}
            />
          </button>
        </div>
        <div
          id={panelId}
          hidden={!expanded}
          className="border-t border-glaze-line px-3 py-3 @min-[360px]:px-4"
        >
          <Tabs.Panel value="analysis" className="glaze-focus rounded-item">
            <AnalysisPanel m={m} facts={shown} />
          </Tabs.Panel>
          {inbound && (
            <>
              {/* Keep the instruction, tone and in-flight request when switching views. */}
              <Tabs.Panel value="reply" keepMounted className="glaze-focus rounded-item">
                <ReplyPanel
                  m={m}
                  onOpenCompose={onOpenCompose}
                  visible={expanded && panel === "reply"}
                />
              </Tabs.Panel>
              <Tabs.Panel value="actions" className="glaze-focus rounded-item">
                <FeedbackPanel m={m} feedback={feedback} />
              </Tabs.Panel>
            </>
          )}
        </div>
      </Tabs.Root>
      {images && (
        <div className="overflow-clip rounded-b-inner border-t border-glaze-line">{images}</div>
      )}
    </section>
  );
}

function AnalysisPanel({ m, facts }: { m: V1MessageDetailDto; facts: [string, string][] }) {
  const { t, i18n } = useTranslation();
  const copy = useCopy();
  const locale = resolveLocale(i18n.language);
  const steps = m.trace?.steps ?? [];
  const result = (
    <span>
      {t(`messages.detail.handled.${m.action}`)}
      {m.decisionReason && <> · {m.decisionReason}</>}
    </span>
  );

  return (
    <div className="flex flex-col gap-2.5 [overflow-wrap:anywhere]">
      {m.summary && (
        <p dir="auto" className="m-0 text-[14px] leading-[1.65] text-glaze-ink">
          {m.summary}
        </p>
      )}
      {facts.length > 0 && (
        <fieldset
          aria-label={t("messages.detail.keyInfo")}
          className={cn(
            "m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0",
            facts.length > 1 && "@max-[400px]:grid @max-[400px]:grid-cols-2",
          )}
        >
          {facts.map(([label, value]) => (
            <button
              key={label}
              type="button"
              onClick={() => void copy(value, t("mailbox.copiedValue", { label }))}
              aria-label={t("messages.detail.copyFact", { label, value })}
              className={cn(
                "glaze-focus inline-flex min-h-8 min-w-0 max-w-full cursor-pointer items-center gap-x-2 gap-y-0.5 rounded-item bg-glaze-soft px-2.5 py-1 text-left text-xs text-glaze-muted transition-colors hover:bg-glaze-soft-hover hover:text-glaze-ink",
                facts.length > 1 &&
                  "@max-[400px]:grid @max-[400px]:grid-cols-[1fr_auto] @max-[400px]:py-1.5 @max-[400px]:last:odd:col-span-2",
              )}
            >
              <span className="shrink-0">{label}</span>
              <bdi className="col-span-full row-start-2 min-w-0 font-glaze-mono text-[13px] font-semibold text-glaze-ink tabular-nums">
                {value}
              </bdi>
              <Copy size={14} weight="bold" className="shrink-0" aria-hidden="true" />
            </button>
          ))}
        </fieldset>
      )}
      {m.direction === "inbound" && (
        <div className="text-xs leading-5 text-glaze-muted">
          {steps.length ? (
            <details className="glaze-disclosure -mx-2 min-w-0">
              <summary className="min-h-8 rounded-item px-2 py-1">
                {result}
                <span className="ms-auto shrink-0 font-medium text-glaze-label @max-[400px]:sr-only">
                  {t("messages.detail.traceToggle", { count: steps.length })}
                </span>
              </summary>
              <ol className="m-0 mt-2 flex list-none flex-col gap-1.5 px-2 text-[13px]">
                {steps.map((st, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: step order is fixed
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <span className="font-glaze-mono text-[12px] text-glaze-subtle">{i + 1}.</span>
                    <span className="font-medium text-glaze-ink">{pathLabel(st.classifier)}</span>
                    {st.ok ? (
                      <>
                        {st.category && (
                          <HueTag tone="neutral" size="sm">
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
                      <StatusPill
                        status="error"
                        size="sm"
                        className="min-w-0 max-w-full rounded-item whitespace-normal [overflow-wrap:anywhere]"
                      >
                        {t("messages.detail.stepFailed", {
                          error: st.error || t("common.unknownError"),
                        })}
                      </StatusPill>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          ) : (
            result
          )}
          {m.trace?.escalation && (
            <p className="m-0 mt-1">
              {t("messages.detail.escalationReason", { reason: m.trace.escalation })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ReplyPanel({
  m,
  onOpenCompose,
  visible,
}: Omit<AssistantProps, "images"> & { visible: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const inputId = useId();
  const aiDraft = useAiDraft();
  const [ready, setReady] = useState<ComposeSeed | null>(null);
  const autoOpen = useRef(false);
  // Leaving the reply panel revokes auto-open for this request, even if we return.
  useLayoutEffect(() => {
    if (!visible) return;
    return () => {
      autoOpen.current = false;
    };
  }, [visible]);
  const [instruction, setInstruction] = useState("");
  const [tone, setTone] = useState<AiTone>("professional");

  async function generate(customPrompt?: string) {
    const instr = (customPrompt ?? instruction).trim();
    if (!visible || !instr || aiDraft.isPending) return;
    autoOpen.current = true;
    try {
      const res = await aiDraft.mutateAsync({
        messageId: m.id,
        instruction: instr,
        tone,
        saveAsDraft: true,
      });
      toast({ title: t("mailbox.aiReply.generatedToast"), status: "normal" });
      if (!customPrompt) setInstruction("");
      const senderHint =
        m.replyTo && m.replyTo !== m.fromAddress ? { originalSender: m.fromAddress } : {};
      const seed: ComposeSeed = res.draft
        ? { draft: res.draft, ...senderHint }
        : {
            ...senderHint,
            replyToMessageId: m.id,
            threadId: m.threadId,
            to: [{ address: m.replyTo || m.fromAddress }],
            subject: res.generated.subject,
            textBody: res.generated.textBody,
          };
      setReady(autoOpen.current ? null : seed);
      if (autoOpen.current) onOpenCompose(seed);
    } catch (err) {
      toast({
        title: t("mailbox.aiReply.failedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  const quickReplies = [
    [t("mailbox.aiReply.quickAck"), t("mailbox.aiReply.ackPrompt")],
    [t("mailbox.aiReply.quickAccept"), t("mailbox.aiReply.acceptPrompt")],
    [t("mailbox.aiReply.quickDecline"), t("mailbox.aiReply.declinePrompt")],
  ] as const;

  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void generate();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 @max-[520px]:w-full">
          {quickReplies.map(([label, prompt]) => (
            <button
              key={label}
              type="button"
              disabled={aiDraft.isPending}
              onClick={() => void generate(prompt)}
              className="glaze-focus min-h-8 cursor-pointer rounded-full border border-glaze-divider px-2 py-1 text-xs font-medium text-glaze-ink transition-colors enabled-hover:border-glaze-border enabled-hover:bg-glaze-soft disabled:cursor-not-allowed disabled:opacity-50 @min-[360px]:px-3 @max-[520px]:grow"
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex max-w-full flex-wrap items-center justify-between gap-1 @max-[520px]:grow">
          <span
            className="text-xs font-medium text-glaze-label @min-[520px]:hidden @max-[324px]:hidden"
            aria-hidden="true"
          >
            {t("mailbox.aiReply.tone")}
          </span>
          <fieldset
            aria-label={t("mailbox.aiReply.tone")}
            className="m-0 inline-flex min-w-0 max-w-full flex-wrap items-center rounded-full border-0 bg-glaze-pill p-0.5 @max-[324px]:grow"
          >
            {(["professional", "concise", "friendly"] as const).map((tn) => (
              <button
                key={tn}
                type="button"
                disabled={aiDraft.isPending}
                aria-pressed={tone === tn}
                onClick={() => setTone(tn)}
                className={cn(
                  "glaze-focus min-h-7 grow rounded-full px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 @min-[360px]:px-2.5",
                  tone === tn
                    ? "cursor-default bg-glaze-popup text-glaze-ink shadow-xs"
                    : "cursor-pointer text-glaze-label enabled-hover:bg-glaze-soft-hover enabled-hover:text-glaze-ink",
                )}
              >
                {t(`mailbox.aiReply.tones.${tn}`)}
              </button>
            ))}
          </fieldset>
        </div>
      </div>
      <div className="flex flex-col gap-2 @min-[310px]:flex-row @min-[310px]:items-center">
        <label htmlFor={inputId} className="sr-only">
          {t("mailbox.aiReply.instructions")}
        </label>
        <Input
          id={inputId}
          name="instruction"
          autoComplete="off"
          disabled={aiDraft.isPending}
          maxLength={1000}
          value={instruction}
          placeholder={t("mailbox.aiReply.placeholder")}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault();
          }}
        />
        <Button
          type="submit"
          variant="primary"
          size="sm"
          className="min-h-10"
          loading={aiDraft.isPending}
          disabled={!instruction.trim()}
        >
          {t(aiDraft.isPending ? "mailbox.aiReply.generatingBtn" : "mailbox.aiReply.generateBtn")}
        </Button>
      </div>
      {ready ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-glaze-label">
          <span>{t("mailbox.aiReply.generatedToast")}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={aiDraft.isPending}
            onClick={() => {
              onOpenCompose(ready);
              setReady(null);
            }}
          >
            {t("mailbox.compose.editDraft")}
          </Button>
        </div>
      ) : (
        <p className="m-0 text-xs leading-5 text-glaze-muted">{t("mailbox.aiReply.draftHint")}</p>
      )}
    </form>
  );
}

const FEEDBACK_ACTIONS = ["forward", "inbox", "quarantine"] as const;

function FeedbackPanel({
  m,
  feedback,
}: {
  m: V1MessageDetailDto;
  feedback: ReturnType<typeof useMessageFeedback>;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const groupId = useId();
  const [ruleScope, setRuleScope] = useState<"none" | "domain" | "address">("none");

  const address = m.fromAddress.toLowerCase();
  const domain = address.includes("@") ? address.slice(address.lastIndexOf("@") + 1) : "";
  const scopes = [
    ["none", t("mailbox.feedback.scopeNone")],
    ...(address
      ? [["address", t("mailbox.feedback.scopeAddress", { value: address })] as const]
      : []),
    ...(domain ? [["domain", t("mailbox.feedback.scopeDomain", { value: domain })] as const] : []),
  ] as const;

  async function applyFeedback(action: Action) {
    const actionLabel = t(`mailbox.feedback.to.${action}`);
    try {
      const res = await feedback.mutateAsync({
        id: m.id,
        action,
        ...(ruleScope !== "none" ? { createSenderRule: { match: ruleScope } } : {}),
      });
      setRuleScope("none");
      if (!res.message) {
        toast({ title: t("mailbox.feedback.unconfirmed"), status: "warning" });
        return;
      }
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
      if (err instanceof ApiError && (err.code === "network" || err.status >= 500)) {
        setRuleScope("none");
        toast({ title: t("mailbox.feedback.unconfirmed"), status: "warning" });
        return;
      }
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
      <h3 className="m-0 text-sm font-semibold text-glaze-ink">
        {t("mailbox.feedback.sectionTitle")}
      </h3>
      <fieldset
        disabled={feedback.isPending}
        className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
      >
        <legend className="mb-1 text-[12.5px] text-glaze-muted">
          {t("mailbox.feedback.scopeLegend")}
        </legend>
        {scopes.map(([val, label]) => {
          const radioId = `${groupId}-${val}`;
          return (
            <label
              key={val}
              htmlFor={radioId}
              className="flex -mx-2 min-h-8 min-w-0 cursor-pointer items-center gap-2 rounded-item px-2 py-1 text-[13px] text-glaze-ink transition-colors has-disabled:cursor-not-allowed has-disabled:opacity-60 field-hover:bg-glaze-soft pointer-coarse:min-h-11"
            >
              <input
                id={radioId}
                type="radio"
                name={`rule-scope-${groupId}`}
                value={val}
                checked={ruleScope === val}
                onChange={() => setRuleScope(val)}
                className="size-3.5 shrink-0 cursor-[inherit] accent-glaze-ink"
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
            </label>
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
              variant={action === "quarantine" ? "danger" : "secondary"}
              size="sm"
              className="data-disabled:opacity-70"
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
