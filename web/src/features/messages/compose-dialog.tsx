import {
  ArrowCounterClockwise,
  FloppyDisk,
  Paperclip,
  PaperPlaneTilt,
  Sparkle,
  X,
} from "@phosphor-icons/react";
import type { DraftAttachment, DraftRecord, MailAddress } from "@server/domain/types";
import { type FormEvent, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ApiError,
  messageGone,
  useAiPolishDraft,
  useMailboxMessage,
  useSendDraft,
  useSendMail,
  useUploadAttachment,
} from "@/api";
import { AlertDialog, Dialog } from "@/components/dialogs";
import { InputPreview } from "@/components/input-preview";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { SessionNotice } from "@/features/shell/session-notice";
import { useAppStatus } from "@/lib/pwa";
import { isSessionExpired, useSessionExpired } from "@/lib/session";
import { useOpenEditor, useUnsavedWork } from "@/lib/unsaved-work";
import { useBackDismiss } from "@/lib/url-state";
import { attachmentSize, checkFiles, MAX_SUBJECT } from "./mail-content";
import { formatAddressList, parseAddressList, replyAddressHint } from "./recipients";
import { hasContent, useDraftSaver } from "./use-draft-saver";

export interface ComposeSeed {
  fromCorner?: boolean;
  originalSender?: string;
  excerpt?: string;
  draft?: DraftRecord;
  replyToMessageId?: string | null;
  threadId?: string | null;
  to?: MailAddress[];
  cc?: MailAddress[];
  subject?: string;
  textBody?: string;
}

class RecipientFormatError extends Error {}

function useReplySource(seed: ComposeSeed | null) {
  // Drafts store the original message id, but not the sender's Reply-To header.
  const sourceId = seed?.originalSender ? "" : (seed?.draft?.replyToMessageId ?? "");
  const original = useMailboxMessage(sourceId);
  if (sourceId && (original.isPending || original.isFetching))
    return { status: "checking" } as const;
  if (sourceId && original.isError) {
    if (messageGone(original.error)) {
      return { status: "missing" } as const;
    }
    return { status: "failed", retry: original.refetch } as const;
  }
  const source = seed?.originalSender
    ? { fromAddress: seed.originalSender, replyTo: (seed.draft?.to ?? seed.to)?.[0]?.address }
    : original.data?.direction === "inbound"
      ? original.data
      : null;
  return { status: "ready", source } as const;
}

export function ComposeDialog({
  open,
  seed,
  onOpenChange,
}: {
  open: boolean;
  seed: ComposeSeed | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { offline } = useAppStatus();
  const expired = useSessionExpired();
  const toast = useToast();
  const formId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const bccRef = useRef<HTMLInputElement>(null);
  const attachRef = useRef<HTMLButtonElement>(null);
  const ccRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);

  const polishDraft = useAiPolishDraft();
  const sendDraft = useSendDraft();
  const sendMail = useSendMail();
  const uploadAtt = useUploadAttachment();

  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [toInput, setToInput] = useState("");
  const [bccInput, setBccInput] = useState("");
  const [showBcc, setShowBcc] = useState(false);
  const [bccError, setBccError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState("");
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [ccInput, setCcInput] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [subject, setSubject] = useState("");
  const [textBody, setTextBody] = useState("");
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [polishInstruction, setPolishInstruction] = useState("");
  const [undoSnapshot, setUndoSnapshot] = useState<{ subject: string; textBody: string } | null>(
    null,
  );
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const attempt = useRef<{ key: string; draftId: string | null } | null>(null);
  const [ccError, setCcError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [notice, setDialogNotice] = useState<{
    kind: "error" | "success";
    message: string;
  } | null>(null);
  const dialogNotice = sendDraft.recipientsChanged
    ? { kind: "error", message: t("mailbox.compose.recipientsChanged") }
    : notice;
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());

  const working =
    submitting || polishDraft.isPending || Boolean(uploadProgress) || uploadAtt.isPending;
  const fields = useMemo(
    () => ({
      to: toInput,
      cc: ccInput,
      bcc: bccInput,
      title: subject,
      body: textBody,
      files: attachments,
    }),
    [toInput, ccInput, bccInput, subject, textBody, attachments],
  );
  const saver = useDraftSaver({
    fields,
    threadId,
    replyToMessageId: replyToId,
    reviewing: undoSnapshot !== null,
    paused: working || offline || sendDraft.recipientsChanged,
  });
  const { draftId, dirty } = saver;
  const busy = working || saver.saving;
  const editorLocked = busy || sendDraft.recipientsChanged;
  const reply = useReplySource(open ? seed : null);
  const replyHint = reply.status === "ready" ? replyAddressHint(reply.source, fields) : null;
  const sendDisabled =
    offline ||
    editorLocked ||
    failedFiles.length > 0 ||
    reply.status === "checking" ||
    reply.status === "failed";
  function recipientDescription(field: "to" | "cc" | "bcc", error: string | null) {
    if (error) return `${formId}-${field}-error`;
    if (reply.status === "missing" || replyHint?.fields.includes(field))
      return `${formId}-reply-hint`;
  }
  useUnsavedWork(dirty || failedFiles.length > 0);
  useOpenEditor(draftId !== null);
  const resetSaver = useEffectEvent(saver.reset);

  useEffect(() => {
    if (!open) return;
    const d = seed?.draft;
    setReplyToId(d?.replyToMessageId ?? seed?.replyToMessageId ?? null);
    setThreadId(d?.threadId ?? seed?.threadId ?? null);
    const initialTo = formatAddressList(d?.to ?? seed?.to);
    const initialCc = formatAddressList(d?.cc ?? seed?.cc);
    const initialBcc = formatAddressList(d?.bcc);
    setBccInput(initialBcc);
    setShowBcc(Boolean(initialBcc));
    setBccError(null);
    resetSaver(
      d?.id ?? null,
      {
        to: initialTo,
        cc: initialCc,
        bcc: initialBcc,
        title: d?.subject ?? seed?.subject ?? "",
        body: d?.textBody ?? seed?.textBody ?? "",
        files: d?.attachments ?? [],
      },
      Boolean(d?.htmlBody),
    );
    setConfirmDiscard(false);
    setCcError(null);
    setToInput(initialTo);
    setCcInput(initialCc);
    setShowCc(Boolean(initialCc));
    setSubject(d?.subject ?? seed?.subject ?? "");
    setTextBody(d?.textBody ?? seed?.textBody ?? "");
    setAttachments(d?.attachments ?? []);
    setPolishInstruction("");
    setUndoSnapshot(null);
    setToError(null);
    setSubjectError(null);
    setDialogNotice(null);
    setIdemKey(crypto.randomUUID());
  }, [open, seed]);

  const resetIdempotency = () => {
    setIdemKey(crypto.randomUUID());
    setDialogNotice(null);
  };

  const canSave = draftId ? dirty : hasContent(fields);
  const subjectTooLong = subject.trim().length > MAX_SUBJECT;
  const subjectIssue = subjectTooLong ? t("mailbox.compose.subjectLimit") : subjectError;

  function addressError(parsed: ReturnType<typeof parseAddressList>, cc = false) {
    if (parsed.tooMany) return t("mailbox.compose.tooMany");
    return cc ? t("mailbox.compose.invalidCc") : t("mailbox.compose.invalidRecipient");
  }

  function checkRecipientsFormat(required = false): boolean {
    const to = parseAddressList(toInput);
    const cc = parseAddressList(ccInput);
    const bcc = parseAddressList(bccInput);
    const invalidTo = to.invalid || (required && !to.valid.length);
    setToError(
      to.invalid ? addressError(to) : invalidTo ? t("mailbox.compose.missingRecipient") : null,
    );
    setCcError(cc.invalid ? addressError(cc, true) : null);
    setBccError(
      bcc.invalid
        ? bcc.tooMany
          ? t("mailbox.compose.tooMany")
          : t("mailbox.compose.invalidBcc")
        : null,
    );
    if (invalidTo) toRef.current?.focus();
    else if (cc.invalid) ccRef.current?.focus();
    else if (bcc.invalid) bccRef.current?.focus();
    else if (subjectTooLong) subjectRef.current?.focus();
    return !invalidTo && !cc.invalid && !bcc.invalid && !subjectTooLong;
  }

  async function ensureDraftSaved(): Promise<string> {
    if (!checkRecipientsFormat()) throw new RecipientFormatError();
    return saver.save();
  }

  function reportFailure(err: unknown, message: string) {
    if (err instanceof RecipientFormatError) return;
    if (err instanceof ApiError && err.code === "auth" && isSessionExpired()) return;
    setDialogNotice({ kind: "error", message });
  }

  async function handleSaveDraft() {
    if (offline || !canSave || editorLocked || failedFiles.length) return;
    setDialogNotice(null);
    try {
      await ensureDraftSaved();
      setDialogNotice({ kind: "success", message: t("mailbox.compose.draftSavedToast") });
    } catch (err) {
      reportFailure(
        err,
        t("mailbox.compose.draftSaveFailedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  async function handlePolish(instructionOverride?: string) {
    const instr = (instructionOverride ?? polishInstruction).trim();
    if (offline || busy || !instr || failedFiles.length) return;
    setDialogNotice(null);
    try {
      const prev = { subject, textBody };
      const id = draftId && !dirty ? draftId : await ensureDraftSaved();
      const res = await polishDraft.mutateAsync({
        draftId: id,
        instruction: instr,
        applyToDraft: false,
      });

      setUndoSnapshot(prev);
      setSubject(res.polished.subject);
      setTextBody(res.polished.textBody);
      if (!instructionOverride) setPolishInstruction("");
      requestAnimationFrame(() => {
        bodyRef.current?.focus();
        bodyRef.current?.scrollIntoView({ block: "center" });
      });
      resetIdempotency();
      setDialogNotice({ kind: "success", message: t("mailbox.compose.polishedToast") });
    } catch (err) {
      reportFailure(
        err,
        t("mailbox.compose.polishFailedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  async function addFiles(files: File[]) {
    if (offline || !files.length || busy) return;
    setDialogNotice(null);
    const issue = checkFiles(attachments, files);
    if (issue) {
      setDialogNotice({ kind: "error", message: t(`mailbox.compose.${issue}`) });
      return;
    }
    const failed: File[] = [];
    for (const [index, file] of files.entries()) {
      setUploadProgress(
        t("mailbox.compose.uploadProgress", {
          current: index + 1,
          count: files.length,
          name: file.name,
        }),
      );
      try {
        const uploaded = await uploadAtt.mutateAsync(file);
        setAttachments((prev) => [...prev, uploaded]);
        resetIdempotency();
      } catch {
        failed.push(file);
      }
    }
    setUploadProgress("");
    setFailedFiles(failed);
    if (!failed.length)
      setDialogNotice({
        kind: "success",
        message: t("mailbox.compose.attached", {
          count: files.length,
          size: attachmentSize([...attachments, ...files].reduce((n, f) => n + f.size, 0)),
        }),
      });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDialogNotice(null);
    if (sendDisabled || !checkRecipientsFormat(true)) return;
    const parsedTo = parseAddressList(toInput);
    const parsedCc = parseAddressList(ccInput);
    const parsedBcc = parseAddressList(bccInput);
    if (!subject.trim()) {
      setSubjectError(t("mailbox.compose.subjectRequired"));
      subjectRef.current?.focus();
      return;
    }

    let submitted = false;
    setSubmitting(true);
    try {
      const previous = attempt.current?.key === idemKey ? attempt.current : null;
      const target = previous ? previous.draftId : await saver.saveStarted();
      attempt.current = { key: idemKey, draftId: target };
      submitted = true;
      if (target) {
        await sendDraft.mutateAsync({
          draftId: target,
          idempotencyKey: idemKey,
          expectedRecipients: { to: parsedTo.valid, cc: parsedCc.valid, bcc: parsedBcc.valid },
        });
      } else {
        await sendMail.mutateAsync({
          to: parsedTo.valid,
          ...(parsedCc.valid.length ? { cc: parsedCc.valid } : {}),
          ...(parsedBcc.valid.length ? { bcc: parsedBcc.valid } : {}),
          subject: subject.trim(),
          textBody,
          ...(replyToId ? { replyToMessageId: replyToId } : {}),
          ...(attachments.length ? { attachmentIds: attachments.map((a) => a.id) } : {}),
          idempotencyKey: idemKey,
        });
        void saver.remove();
      }
      onOpenChange(false);
      toast({ title: t("mailbox.compose.sentToast"), status: "normal" });
    } catch (err) {
      const uncertain =
        submitted &&
        err instanceof ApiError &&
        (err.code === "network" || (err.body === null && Math.floor(err.status / 100) !== 4));
      reportFailure(
        err,
        uncertain
          ? t("mailbox.compose.sendUncertain")
          : t("mailbox.compose.sendFailedToast", {
              message: err instanceof Error ? err.message : String(err),
            }),
      );
    } finally {
      setSubmitting(false);
    }
  }

  function requestClose(): boolean {
    if (busy) return false;
    if (dirty) {
      setConfirmDiscard(true);
      return false;
    }
    onOpenChange(false);
    if (saver.automatic) toast({ title: t("mailbox.compose.draftSavedToast"), status: "normal" });
    return true;
  }
  useBackDismiss(open, requestClose);

  const isReply = Boolean(seed?.replyToMessageId || seed?.draft?.replyToMessageId);
  const initialFocus = !(seed?.draft?.to.length || seed?.to?.length)
    ? toRef
    : !(seed?.draft?.subject || seed?.subject)
      ? subjectRef
      : bodyRef;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else requestClose();
      }}
      title={
        seed?.draft
          ? t("mailbox.compose.editDraft")
          : isReply
            ? t("mailbox.compose.replyTitle")
            : t("mailbox.compose.newTitle")
      }
      maxWidth="640px"
      footer={
        <div className="flex w-full min-w-0 flex-col gap-2">
          {offline && (
            <p role="status" className="m-0 text-xs text-glaze-muted">
              {t("pwa.composeOffline")}
            </p>
          )}
          {expired && !offline && (
            <div className="rounded-inner bg-glaze-active-bg px-3.5 pt-2 text-[13px] font-medium text-glaze-active-fg">
              <SessionNotice role="alert" />
            </div>
          )}
          {!offline && !expired && reply.status === "checking" && (
            <p role="status" className="m-0 text-xs text-glaze-muted">
              {t("mailbox.compose.replyChecking")}
            </p>
          )}
          {!offline && !expired && reply.status === "failed" && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-inner bg-glaze-warn-bg px-3 py-2 text-xs text-glaze-warn-fg"
            >
              <span className="min-w-0 flex-1">{t("mailbox.compose.replyCheckFailed")}</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void reply.retry()}
              >
                {t("common.retry")}
              </Button>
            </div>
          )}
          {uploadProgress && (
            <p role="status" className="m-0 truncate text-xs text-glaze-muted">
              {uploadProgress}
            </p>
          )}
          {!!failedFiles.length && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 text-xs text-glaze-danger-fg"
            >
              <span className="max-h-14 w-full overflow-y-auto [overflow-wrap:anywhere]">
                {t("mailbox.compose.failedFiles", {
                  names: failedFiles.map((f) => f.name).join(", "),
                })}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={offline || busy}
                onClick={() => void addFiles(failedFiles)}
              >
                {t("common.retry")}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setFailedFiles([])}>
                {t("mailbox.compose.skipFiles")}
              </Button>
            </div>
          )}
          {saver.failed && !expired && !offline && !dialogNotice && (
            <p role="status" className="m-0 text-xs text-glaze-muted">
              {t("mailbox.compose.autosaveFailed")}
            </p>
          )}
          {dialogNotice && (
            <p
              role={dialogNotice.kind === "error" ? "alert" : "status"}
              className={
                dialogNotice.kind === "error"
                  ? "m-0 rounded-inner bg-glaze-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-glaze-danger-fg"
                  : "m-0 rounded-inner bg-glaze-active-bg px-3.5 py-2 text-[12.5px] font-medium text-glaze-active-fg"
              }
            >
              {dialogNotice.message}
            </p>
          )}
          <div className="flex w-full items-center gap-2">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void addFiles(files);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                ref={attachRef}
                size="sm"
                aria-label={t("mailbox.compose.attachBtn")}
                aria-description={t("mailbox.compose.fileHint")}
                title={t("mailbox.compose.fileHint")}
                className="shrink-0 max-sm:size-10 max-sm:p-0"
                disabled={offline || editorLocked || !!failedFiles.length}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={17} weight="bold" aria-hidden="true" />
                {attachments.length > 0 && (
                  <span className="text-xs font-semibold tabular-nums">{attachments.length}</span>
                )}
                <span className="max-sm:hidden">
                  {uploadAtt.isPending
                    ? t("mailbox.compose.uploadingBtn")
                    : t("mailbox.compose.attachBtn")}
                </span>
              </Button>
            </div>

            <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5 max-[360px]:[&_button]:text-xs max-sm:[&_button]:px-2.5 max-sm:[&_svg]:hidden">
              <Button
                type="button"
                variant="secondary"
                disabled={offline || editorLocked || !!failedFiles.length || !canSave}
                onClick={() => void handleSaveDraft()}
              >
                <FloppyDisk size={15} weight="bold" aria-hidden="true" />
                {saver.saving && !submitting
                  ? t("mailbox.compose.savingDraftBtn")
                  : draftId
                    ? dirty
                      ? t("mailbox.compose.updateDraft")
                      : t("mailbox.compose.savedDraft")
                    : t("mailbox.compose.saveDraftBtn")}
              </Button>
              <Button type="submit" form={formId} variant="primary" disabled={sendDisabled}>
                <PaperPlaneTilt size={15} weight="fill" aria-hidden="true" />
                {submitting ? t("mailbox.compose.sendingBtn") : t("mailbox.compose.sendBtn")}
              </Button>
            </div>
          </div>
        </div>
      }
      scrollBody
      className={seed?.fromCorner ? "compose-from-corner" : undefined}
      initialFocus={initialFocus}
    >
      <form
        id={formId}
        method="post"
        onSubmit={handleSubmit}
        aria-busy={busy}
        onKeyDown={(event) => {
          if (
            (event.metaKey || event.ctrlKey) &&
            event.key.toLowerCase() === "s" &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            void handleSaveDraft();
            return;
          }
          // Enter in an address or subject field must not implicitly send mail.
          if (
            event.key === "Enter" &&
            event.target instanceof HTMLInputElement &&
            !event.nativeEvent.isComposing
          )
            event.preventDefault();
        }}
        noValidate
      >
        <fieldset
          disabled={editorLocked}
          className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0"
        >
          <Field invalid={Boolean(toError)}>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <FieldLabel htmlFor={`${formId}-to`}>{t("mailbox.compose.toLabel")}</FieldLabel>
              <div className="-me-2 flex flex-wrap gap-x-1">
                {(!showCc || !ccInput.trim()) && (
                  <button
                    type="button"
                    aria-expanded={showCc}
                    onClick={() => {
                      setShowCc(!showCc);
                      if (showCc) {
                        setCcInput("");
                        setCcError(null);
                        toRef.current?.focus();
                      } else requestAnimationFrame(() => ccRef.current?.focus());
                    }}
                    className="glaze-focus min-h-9 cursor-pointer rounded-item px-2 text-xs font-semibold text-glaze-active-icon transition-colors enabled-hover:bg-glaze-soft-hover disabled:cursor-not-allowed"
                  >
                    {showCc ? t("mailbox.compose.hideCc") : t("mailbox.compose.showCc")}
                  </button>
                )}
                {(!showBcc || !bccInput.trim()) && (
                  <button
                    type="button"
                    aria-expanded={showBcc}
                    onClick={() => {
                      setShowBcc(!showBcc);
                      if (showBcc) {
                        setBccInput("");
                        setBccError(null);
                        toRef.current?.focus();
                      } else requestAnimationFrame(() => bccRef.current?.focus());
                    }}
                    className="glaze-focus min-h-9 cursor-pointer rounded-item px-2 text-xs font-semibold text-glaze-active-icon transition-colors enabled-hover:bg-glaze-soft-hover disabled:cursor-not-allowed"
                  >
                    {showBcc ? t("mailbox.compose.hideBcc") : t("mailbox.compose.showBcc")}
                  </button>
                )}
              </div>
            </div>
            <Input
              ref={toRef}
              id={`${formId}-to`}
              name="to"
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              aria-describedby={recipientDescription("to", toError)}
              aria-invalid={toError ? true : undefined}
              value={toInput}
              placeholder={t("mailbox.compose.toPlaceholder")}
              onChange={(e) => {
                setToInput(e.target.value);
                if (toError) setToError(null);
                resetIdempotency();
              }}
              onBlur={() => {
                if (!toInput.trim()) return;
                const p = parseAddressList(toInput);
                if (p.invalid) setToError(addressError(p));
              }}
            />
            <InputPreview input={toRef} value={toInput} />
            {toError && (
              <p
                id={`${formId}-to-error`}
                role="alert"
                className="m-0 text-[12px] font-medium text-glaze-danger-fg"
              >
                {toError}
              </p>
            )}
          </Field>

          {showCc && (
            <Field invalid={Boolean(ccError)}>
              <FieldLabel htmlFor={`${formId}-cc`}>{t("mailbox.compose.ccLabel")}</FieldLabel>
              <Input
                ref={ccRef}
                aria-invalid={ccError ? true : undefined}
                aria-describedby={recipientDescription("cc", ccError)}
                id={`${formId}-cc`}
                name="cc"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={ccInput}
                onBlur={() => {
                  const cc = parseAddressList(ccInput);
                  if (cc.invalid) setCcError(addressError(cc, true));
                }}
                placeholder={t("mailbox.compose.toPlaceholder")}
                onChange={(e) => {
                  setCcError(null);
                  setCcInput(e.target.value);
                  resetIdempotency();
                }}
              />
              <InputPreview input={ccRef} value={ccInput} />
              {ccError && (
                <p
                  id={`${formId}-cc-error`}
                  role="alert"
                  className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                >
                  {ccError}
                </p>
              )}
            </Field>
          )}

          {showBcc && (
            <Field invalid={Boolean(bccError)}>
              <FieldLabel htmlFor={`${formId}-bcc`}>{t("mailbox.compose.bccLabel")}</FieldLabel>
              <Input
                ref={bccRef}
                aria-invalid={bccError ? true : undefined}
                aria-describedby={recipientDescription("bcc", bccError)}
                id={`${formId}-bcc`}
                name="bcc"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={bccInput}
                onBlur={() => {
                  const bcc = parseAddressList(bccInput);
                  if (bcc.invalid)
                    setBccError(
                      bcc.tooMany ? t("mailbox.compose.tooMany") : t("mailbox.compose.invalidBcc"),
                    );
                }}
                placeholder={t("mailbox.compose.toPlaceholder")}
                onChange={(e) => {
                  setBccError(null);
                  setBccInput(e.target.value);
                  resetIdempotency();
                }}
              />
              <InputPreview input={bccRef} value={bccInput} />
              {bccError && (
                <p
                  id={`${formId}-bcc-error`}
                  role="alert"
                  className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                >
                  {bccError}
                </p>
              )}
            </Field>
          )}

          {(replyHint || reply.status === "missing") && (
            <p
              id={`${formId}-reply-hint`}
              role="status"
              className="m-0 text-xs text-glaze-muted [overflow-wrap:anywhere]"
            >
              {replyHint
                ? t("mailbox.compose.replyHint", {
                    address: replyHint.sender,
                    target: replyHint.target,
                  })
                : t("mailbox.compose.replyOriginalMissing")}
            </p>
          )}

          <Field invalid={Boolean(subjectIssue)}>
            <FieldLabel htmlFor={`${formId}-subject`}>
              {t("mailbox.compose.subjectLabel")}
            </FieldLabel>
            <Input
              ref={subjectRef}
              id={`${formId}-subject`}
              name="subject"
              type="text"
              required
              aria-describedby={subjectIssue ? `${formId}-subject-error` : undefined}
              aria-invalid={subjectIssue ? true : undefined}
              value={subject}
              placeholder={t("mailbox.compose.subjectPlaceholder")}
              onChange={(e) => {
                setSubject(e.target.value);
                setSubjectError(null);
                setUndoSnapshot(null);
                resetIdempotency();
              }}
            />
            <InputPreview input={subjectRef} value={subject} />
            {subjectIssue && (
              <p
                id={`${formId}-subject-error`}
                role="alert"
                className="m-0 text-[12px] font-medium text-glaze-danger-fg"
              >
                {subjectIssue}
              </p>
            )}
          </Field>

          <Field>
            <FieldLabel htmlFor={`${formId}-body`}>{t("mailbox.compose.bodyLabel")}</FieldLabel>
            {saver.rich && (
              <p className="m-0 text-xs text-glaze-muted">{t("mailbox.compose.htmlHint")}</p>
            )}
            <Textarea
              ref={bodyRef}
              id={`${formId}-body`}
              name="body"
              rows={6}
              className="max-sm:min-h-28"
              value={textBody}
              placeholder={t("mailbox.compose.bodyPlaceholder")}
              onChange={(e) => {
                setTextBody(e.target.value);
                setUndoSnapshot(null);
                resetIdempotency();
              }}
            />
          </Field>

          {seed?.excerpt && (
            <details className="glaze-disclosure rounded-inner bg-glaze-soft">
              <summary className="px-3 py-2.5 text-[13px] font-semibold text-glaze-label">
                {t("mailbox.body.preview")}
              </summary>
              <p
                dir="auto"
                className="m-0 px-3 pb-3 text-sm leading-6 whitespace-pre-wrap text-glaze-label [overflow-wrap:anywhere]"
              >
                {seed.excerpt}
              </p>
            </details>
          )}
          <details className="glaze-disclosure rounded-inner border border-glaze-line/70 bg-glaze-soft">
            <summary className="px-3 py-2.5 text-[13px] font-semibold text-glaze-active-fg">
              <Sparkle size={15} weight="fill" aria-hidden="true" />
              {t("mailbox.compose.polishTitle")}
            </summary>
            <div className="flex flex-col gap-2 px-3 pb-3">
              <p className="m-0 text-xs text-glaze-muted">{t("mailbox.compose.polishHint")}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      [t("mailbox.compose.polishShorter"), "精简篇幅，保留核心信息"],
                      [t("mailbox.compose.polishFormal"), "改为更正式、专业的商务邮件语气"],
                      [t("mailbox.compose.polishToEn"), "Translate into natural business English"],
                      [t("mailbox.compose.polishToZh"), "翻译为自然得体的中文邮件"],
                    ] as const
                  ).map(([label, prompt]) => (
                    <button
                      key={label}
                      type="button"
                      disabled={offline || busy || !!failedFiles.length || !textBody.trim()}
                      onClick={() => void handlePolish(prompt)}
                      className="glaze-focus min-h-8 cursor-pointer rounded-full bg-glaze-pill px-2.5 py-1 text-[11.5px] font-semibold text-glaze-label transition-colors enabled-hover:bg-glaze-soft-hover enabled-hover:text-glaze-ink disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {label}
                    </button>
                  ))}
                  {undoSnapshot && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubject(undoSnapshot.subject);
                        setTextBody(undoSnapshot.textBody);
                        resetIdempotency();
                        setUndoSnapshot(null);
                      }}
                      className="glaze-focus inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full bg-glaze-pill px-2.5 py-1 text-[11.5px] font-semibold text-glaze-label transition-colors enabled-hover:bg-glaze-soft-hover enabled-hover:text-glaze-ink disabled:cursor-not-allowed"
                    >
                      <ArrowCounterClockwise size={12} weight="bold" aria-hidden="true" />
                      {t("mailbox.compose.undoPolish")}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 max-[410px]:flex-col max-[410px]:items-stretch">
                <label htmlFor={`${formId}-polish`} className="sr-only">
                  {t("mailbox.compose.polishTitle")}
                </label>
                <Input
                  id={`${formId}-polish`}
                  name="polishInstruction"
                  maxLength={1000}
                  surface="white"
                  value={polishInstruction}
                  placeholder={t("mailbox.compose.polishPlaceholder")}
                  onChange={(e) => setPolishInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handlePolish();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={offline || busy || !!failedFiles.length || !polishInstruction.trim()}
                  onClick={() => void handlePolish()}
                >
                  <Sparkle size={14} weight="fill" aria-hidden="true" />
                  {polishDraft.isPending
                    ? t("mailbox.compose.polishingBtn")
                    : t("mailbox.compose.polishBtn")}
                </Button>
              </div>
            </div>
          </details>
          {attachments.length > 0 && (
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="m-0 text-xs text-glaze-muted">
                {t("mailbox.body.attachmentsTitle", { count: attachments.length })} ·{" "}
                {attachmentSize(attachments.reduce((total, file) => total + file.size, 0))} / 10 MB
              </p>
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex min-w-0 items-center gap-2 rounded-inner bg-glaze-soft px-3 py-1 text-[13px]"
                >
                  <Paperclip size={14} className="shrink-0" aria-hidden="true" />
                  <bdi className="min-w-0 flex-1 [overflow-wrap:anywhere]">{att.filename}</bdi>
                  <span className="shrink-0 text-xs text-glaze-muted">
                    {attachmentSize(att.size)}
                  </span>
                  <button
                    type="button"
                    aria-label={t("mailbox.compose.removeFile", { name: att.filename })}
                    className="glaze-focus inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-glaze-label transition-colors enabled-hover:bg-glaze-danger-bg enabled-hover:text-glaze-danger-fg disabled:cursor-not-allowed"
                    onClick={() => {
                      setAttachments((prev) => prev.filter((x) => x.id !== att.id));
                      setDialogNotice(null);
                      resetIdempotency();
                      attachRef.current?.focus();
                    }}
                  >
                    <X size={14} weight="bold" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </fieldset>
      </form>
      <AlertDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title={t("mailbox.compose.discardTitle")}
        description={t(
          draftId
            ? "mailbox.compose.discardSavedDescription"
            : "mailbox.compose.discardDescription",
        )}
        cancelLabel={t("mailbox.compose.keepEditing")}
        confirmLabel={t("mailbox.compose.discard")}
        onConfirm={() => {
          setConfirmDiscard(false);
          void saver.abandon();
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}
