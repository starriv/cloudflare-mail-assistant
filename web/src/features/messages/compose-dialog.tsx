import {
  ArrowCounterClockwise,
  FloppyDisk,
  Paperclip,
  PaperPlaneTilt,
  Sparkle,
  X,
} from "@phosphor-icons/react";
import type { DraftAttachment, DraftRecord, MailAddress } from "@server/domain/types";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useAiPolishDraft,
  useCreateDraft,
  useSendDraft,
  useSendMail,
  useUpdateDraft,
  useUploadAttachment,
} from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

export interface ComposeSeed {
  draft?: DraftRecord;
  replyToMessageId?: string | null;
  threadId?: string | null;
  to?: MailAddress[];
  cc?: MailAddress[];
  subject?: string;
  textBody?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class RecipientFormatError extends Error {}

function formatAddressList(list: MailAddress[] | undefined): string {
  if (!list?.length) return "";
  return list.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ");
}

function parseAddressList(raw: string): { valid: MailAddress[]; invalid: boolean } {
  const parts = raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const valid: MailAddress[] = [];
  let invalid = false;
  for (const part of parts) {
    const bracket = /^(.*)<([^>]+)>$/.exec(part);
    if (bracket?.[2]) {
      const name = bracket[1]?.trim().replace(/^"|"$/g, "");
      const addr = bracket[2].trim().toLowerCase();
      if (!EMAIL_RE.test(addr)) {
        invalid = true;
        continue;
      }
      valid.push(name ? { address: addr, name } : { address: addr });
    } else {
      const addr = part.toLowerCase();
      if (!EMAIL_RE.test(addr)) {
        invalid = true;
        continue;
      }
      valid.push({ address: addr });
    }
  }
  return { valid, invalid };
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
  const toast = useToast();
  const formId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);

  const createDraft = useCreateDraft();
  const updateDraft = useUpdateDraft();
  const polishDraft = useAiPolishDraft();
  const sendDraft = useSendDraft();
  const sendMail = useSendMail();
  const uploadAtt = useUploadAttachment();

  const [draftId, setDraftId] = useState<string | null>(null);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [toInput, setToInput] = useState("");
  const [ccInput, setCcInput] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [subject, setSubject] = useState("");
  const [textBody, setTextBody] = useState("");
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [polishInstruction, setPolishInstruction] = useState("");
  const [undoSnapshot, setUndoSnapshot] = useState<{ subject: string; textBody: string } | null>(
    null,
  );
  const [toError, setToError] = useState<string | null>(null);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [dialogNotice, setDialogNotice] = useState<{
    kind: "error" | "success";
    message: string;
  } | null>(null);
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (!open) return;
    const d = seed?.draft;
    setDraftId(d?.id ?? null);
    setReplyToId(d?.replyToMessageId ?? seed?.replyToMessageId ?? null);
    setThreadId(d?.threadId ?? seed?.threadId ?? null);
    const initialTo = formatAddressList(d?.to ?? seed?.to);
    const initialCc = formatAddressList(d?.cc ?? seed?.cc);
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

  const resetIdempotency = () => setIdemKey(crypto.randomUUID());

  const busy =
    createDraft.isPending ||
    updateDraft.isPending ||
    polishDraft.isPending ||
    sendDraft.isPending ||
    sendMail.isPending ||
    uploadAtt.isPending;

  const sending = sendDraft.isPending || sendMail.isPending;
  const savingDraft = createDraft.isPending || updateDraft.isPending;

  function buildDraftPayload() {
    const parsedTo = parseAddressList(toInput);
    const parsedCc = parseAddressList(ccInput);
    return {
      threadId,
      replyToMessageId: replyToId,
      to: parsedTo.valid,
      cc: parsedCc.valid,
      subject: subject.trim(),
      textBody,
      attachmentIds: attachments.map((a) => a.id),
    };
  }

  /** Returns false and focuses the To field when any To/Cc entry is malformed. */
  function checkRecipientsFormat(): boolean {
    if (parseAddressList(toInput).invalid || parseAddressList(ccInput).invalid) {
      setToError(t("mailbox.compose.invalidRecipient"));
      toRef.current?.focus();
      return false;
    }
    return true;
  }

  // Throws RecipientFormatError instead of saving: persisting only the valid
  // subset would silently drop what the user typed.
  async function ensureDraftSaved(): Promise<string> {
    if (!checkRecipientsFormat()) throw new RecipientFormatError();
    const payload = buildDraftPayload();
    if (draftId) {
      const updated = await updateDraft.mutateAsync({ id: draftId, payload });
      return updated.id;
    }
    const created = await createDraft.mutateAsync(payload);
    setDraftId(created.id);
    return created.id;
  }

  async function handleSaveDraft() {
    setDialogNotice(null);
    try {
      await ensureDraftSaved();
      setDialogNotice({ kind: "success", message: t("mailbox.compose.draftSavedToast") });
    } catch (err) {
      if (err instanceof RecipientFormatError) return;
      setDialogNotice({
        kind: "error",
        message: t("mailbox.compose.draftSaveFailedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
      });
    }
  }

  async function handlePolish(instructionOverride?: string) {
    const instr = (instructionOverride ?? polishInstruction).trim();
    if (!instr) return;
    setDialogNotice(null);
    try {
      const prev = { subject, textBody };
      const id = await ensureDraftSaved();
      const res = await polishDraft.mutateAsync({
        draftId: id,
        instruction: instr,
        applyToDraft: true,
      });
      setUndoSnapshot(prev);
      setSubject(res.polished.subject);
      setTextBody(res.polished.textBody);
      if (!instructionOverride) setPolishInstruction("");
      resetIdempotency();
      setDialogNotice({ kind: "success", message: t("mailbox.compose.polishedToast") });
    } catch (err) {
      if (err instanceof RecipientFormatError) return;
      setDialogNotice({
        kind: "error",
        message: t("mailbox.compose.polishFailedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
      });
    }
  }

  async function handleFileSelect(files: FileList | null) {
    if (!files?.length) return;
    setDialogNotice(null);
    for (const file of Array.from(files)) {
      try {
        const uploaded = await uploadAtt.mutateAsync(file);
        setAttachments((prev) => [...prev, uploaded]);
        resetIdempotency();
      } catch (err) {
        setDialogNotice({
          kind: "error",
          message: t("mailbox.compose.uploadFailedToast", {
            message: err instanceof Error ? err.message : String(err),
          }),
        });
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDialogNotice(null);
    const parsedTo = parseAddressList(toInput);
    const parsedCc = parseAddressList(ccInput);

    if (!parsedTo.valid.length || parsedTo.invalid || (ccInput.trim() && parsedCc.invalid)) {
      setToError(t("mailbox.compose.invalidRecipient"));
      toRef.current?.focus();
      return;
    }
    if (!subject.trim()) {
      setSubjectError(t("mailbox.compose.subjectRequired"));
      subjectRef.current?.focus();
      return;
    }

    try {
      if (draftId) {
        await updateDraft.mutateAsync({ id: draftId, payload: buildDraftPayload() });
        await sendDraft.mutateAsync({ draftId, idempotencyKey: idemKey });
      } else {
        await sendMail.mutateAsync({
          to: parsedTo.valid,
          ...(parsedCc.valid.length ? { cc: parsedCc.valid } : {}),
          subject: subject.trim(),
          textBody,
          ...(replyToId ? { replyToMessageId: replyToId } : {}),
          ...(attachments.length ? { attachmentIds: attachments.map((a) => a.id) } : {}),
          idempotencyKey: idemKey,
        });
      }
      onOpenChange(false);
      toast({ title: t("mailbox.compose.sentToast"), status: "normal" });
    } catch (err) {
      setDialogNotice({
        kind: "error",
        message: t("mailbox.compose.sendFailedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
      });
    }
  }

  const isReply = Boolean(replyToId);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && sending) return;
        onOpenChange(next);
      }}
      title={isReply ? t("mailbox.compose.replyTitle") : t("mailbox.compose.newTitle")}
      maxWidth="640px"
    >
      <form
        id={formId}
        method="post"
        onSubmit={handleSubmit}
        className="flex flex-col gap-3.5"
        noValidate
      >
        <Field invalid={Boolean(toError)}>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor={`${formId}-to`}>{t("mailbox.compose.toLabel")}</FieldLabel>
            {!showCc && (
              <button
                type="button"
                onClick={() => setShowCc(true)}
                className="cursor-pointer text-[12px] font-semibold text-glaze-active-icon hover:underline"
              >
                {t("mailbox.compose.showCc")}
              </button>
            )}
          </div>
          <Input
            ref={toRef}
            id={`${formId}-to`}
            name="to"
            type="text"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            required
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
              if (!p.valid.length || p.invalid) setToError(t("mailbox.compose.invalidRecipient"));
            }}
          />
          {toError && (
            <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
              {toError}
            </p>
          )}
        </Field>

        {showCc && (
          <Field>
            <FieldLabel htmlFor={`${formId}-cc`}>{t("mailbox.compose.ccLabel")}</FieldLabel>
            <Input
              id={`${formId}-cc`}
              name="cc"
              type="text"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={ccInput}
              placeholder={t("mailbox.compose.toPlaceholder")}
              onChange={(e) => {
                setCcInput(e.target.value);
                resetIdempotency();
              }}
            />
          </Field>
        )}

        <Field invalid={Boolean(subjectError)}>
          <FieldLabel htmlFor={`${formId}-subject`}>{t("mailbox.compose.subjectLabel")}</FieldLabel>
          <Input
            ref={subjectRef}
            id={`${formId}-subject`}
            name="subject"
            type="text"
            required
            aria-invalid={subjectError ? true : undefined}
            value={subject}
            placeholder={t("mailbox.compose.subjectPlaceholder")}
            onChange={(e) => {
              setSubject(e.target.value);
              if (subjectError) setSubjectError(null);
              resetIdempotency();
            }}
          />
          {subjectError && (
            <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
              {subjectError}
            </p>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor={`${formId}-body`}>{t("mailbox.compose.bodyLabel")}</FieldLabel>
          <Textarea
            id={`${formId}-body`}
            name="body"
            rows={7}
            value={textBody}
            placeholder={t("mailbox.compose.bodyPlaceholder")}
            onChange={(e) => {
              setTextBody(e.target.value);
              resetIdempotency();
            }}
          />
        </Field>

        {/* AI Polish Bar */}
        <div className="flex flex-col gap-2 rounded-inner border border-glaze-line/70 bg-glaze-soft p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-glaze-active-fg">
              <Sparkle size={14} weight="fill" aria-hidden="true" />
              {t("mailbox.compose.polishTitle")}
            </span>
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
                  disabled={busy || !textBody.trim()}
                  onClick={() => void handlePolish(prompt)}
                  className="cursor-pointer rounded-full bg-glaze-pill px-2.5 py-1 text-[11.5px] font-semibold text-glaze-label transition-colors hover:bg-glaze-active-bg hover:text-glaze-active-fg disabled:cursor-not-allowed disabled:opacity-50"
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
                    setUndoSnapshot(null);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-glaze-pill px-2.5 py-1 text-[11.5px] font-semibold text-glaze-muted hover:text-glaze-ink"
                >
                  <ArrowCounterClockwise size={12} weight="bold" aria-hidden="true" />
                  {t("mailbox.compose.undoPolish")}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor={`${formId}-polish`} className="sr-only">
              {t("mailbox.compose.polishTitle")}
            </label>
            <Input
              id={`${formId}-polish`}
              name="polishInstruction"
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
              disabled={busy || !polishInstruction.trim()}
              onClick={() => void handlePolish()}
            >
              <Sparkle size={14} weight="fill" aria-hidden="true" />
              {polishDraft.isPending
                ? t("mailbox.compose.polishingBtn")
                : t("mailbox.compose.polishBtn")}
            </Button>
          </div>
        </div>

        {/* Attachments */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-glaze-pill px-3 py-1 text-[12px] font-medium text-glaze-ink"
              >
                <Paperclip size={13} weight="bold" aria-hidden="true" />
                <span className="max-w-[180px] truncate">{att.filename}</span>
                <button
                  type="button"
                  aria-label={`${t("common.clear")} ${att.filename}`}
                  onClick={() => {
                    setAttachments((prev) => prev.filter((x) => x.id !== att.id));
                    resetIdempotency();
                  }}
                  className="ml-0.5 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-glaze-subtle hover:bg-glaze-line hover:text-glaze-ink"
                >
                  <X size={11} weight="bold" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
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

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => void handleFileSelect(e.target.files)}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip size={15} weight="bold" aria-hidden="true" />
              {uploadAtt.isPending
                ? t("mailbox.compose.uploadingBtn")
                : t("mailbox.compose.attachBtn")}
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleSaveDraft()}
            >
              <FloppyDisk size={15} weight="bold" aria-hidden="true" />
              {savingDraft
                ? t("mailbox.compose.savingDraftBtn")
                : t("mailbox.compose.saveDraftBtn")}
            </Button>
            <Button type="submit" variant="primary" disabled={sending || uploadAtt.isPending}>
              <PaperPlaneTilt size={15} weight="fill" aria-hidden="true" />
              {sending ? t("mailbox.compose.sendingBtn") : t("mailbox.compose.sendBtn")}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
