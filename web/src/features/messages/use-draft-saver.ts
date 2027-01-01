import type { DraftAttachment } from "@server/domain/types";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiError, useCreateDraft, useDeleteDraft, useUpdateDraft } from "@/api";
import { MAX_SUBJECT } from "./mail-content";
import { parseAddressList } from "./recipients";

const AUTOSAVE_DELAY_MS = 2_000;
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000];
const RETRYABLE_STATUSES = new Set([401, 403, 409, 429]);

export interface ComposeFields {
  to: string;
  cc: string;
  bcc: string;
  title: string;
  body: string;
  files: DraftAttachment[];
}

interface SavedDraft {
  id: string | null;
  revision?: string;
  fields: ComposeFields;
  rich: boolean;
}

const EMPTY: ComposeFields = { to: "", cc: "", bcc: "", title: "", body: "", files: [] };

function sameFields(a: ComposeFields, b: ComposeFields): boolean {
  return (
    a.to === b.to &&
    a.cc === b.cc &&
    a.bcc === b.bcc &&
    a.title === b.title &&
    a.body === b.body &&
    a.files.length === b.files.length &&
    a.files.every((file, index) => file.id === b.files[index]?.id)
  );
}

export function hasContent({ files, ...text }: ComposeFields): boolean {
  return files.length > 0 || Object.values(text).some((value) => value.trim());
}

export function automaticFields(
  current: ComposeFields,
  saved: Omit<SavedDraft, "id">,
  reviewing: boolean,
): ComposeFields {
  const next = { ...current };
  for (const field of ["to", "cc", "bcc"] as const) {
    if (parseAddressList(current[field]).invalid) next[field] = saved.fields[field];
  }
  if (reviewing || current.title.trim().length > MAX_SUBJECT) next.title = saved.fields.title;
  if (reviewing || saved.rich) next.body = saved.fields.body;
  return next;
}

function isRejected(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    !RETRYABLE_STATUSES.has(error.status)
  );
}

export function useDraftSaver({
  fields,
  threadId,
  replyToMessageId,
  reviewing,
  paused,
}: {
  fields: ComposeFields;
  threadId: string | null;
  replyToMessageId: string | null;
  reviewing: boolean;
  paused: boolean;
}) {
  const createDraft = useCreateDraft();
  const updateDraft = useUpdateDraft();
  const deleteDraft = useDeleteDraft();
  const [draft, setDraft] = useState<SavedDraft>({ id: null, fields: EMPTY, rich: false });
  const latest = useRef(draft);
  const reserved = useRef({ id: "", requested: false });
  const running = useRef<Promise<void> | null>(null);
  const [saving, setSaving] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [failures, setFailures] = useState(0);
  const [rejected, setRejected] = useState<ComposeFields | null>(null);

  function commit(next: SavedDraft) {
    latest.current = next;
    setDraft(next);
  }

  function reset(id: string | null, initial: ComposeFields, rich: boolean) {
    reserved.current = { id: id ?? crypto.randomUUID(), requested: false };
    commit({ id, fields: initial, rich });
    setAutomatic(false);
    setFailures(0);
    setRejected(null);
  }

  async function write(next: ComposeFields, keepalive: boolean): Promise<string> {
    const known = latest.current;
    const replacesHtml = known.rich && next.body !== known.fields.body;
    const payload = {
      threadId,
      replyToMessageId,
      to: parseAddressList(next.to).valid,
      cc: parseAddressList(next.cc).valid,
      bcc: parseAddressList(next.bcc).valid,
      ...(replacesHtml ? { htmlBody: null } : {}),
      subject: next.title.trim(),
      textBody: next.body,
      attachmentIds: next.files.map((file) => file.id),
    };
    let id = known.id ?? reserved.current.id;
    let revision: string | undefined;
    const create = async () => {
      ({ id, revision } = await createDraft.mutateAsync({ id, ...payload, keepalive }));
    };
    const update = async () => {
      ({ revision } = await updateDraft.mutateAsync({ id, payload, keepalive }));
    };
    if (known.id) {
      try {
        await update();
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        await create();
        await update();
      }
    } else {
      const repeated = reserved.current.requested;
      reserved.current.requested = true;
      await create();
      if (repeated) await update();
    }
    commit({ id, revision, fields: next, rich: known.rich && !replacesHtml });
    setFailures(0);
    setRejected(null);
    return id;
  }

  async function exclusive<T>(task: () => Promise<T>): Promise<T> {
    while (running.current) await running.current;
    const result = task();
    const done = result.then(
      () => {},
      () => {},
    );
    running.current = done;
    void done.then(() => {
      if (running.current === done) running.current = null;
    });
    return result;
  }

  async function save(): Promise<string> {
    setSaving(true);
    try {
      return await exclusive(async () => {
        const { id, fields: saved } = latest.current;
        if (id && sameFields(saved, fields)) return id;
        const written = await write(fields, false);
        setAutomatic(false);
        return written;
      });
    } finally {
      setSaving(false);
    }
  }

  async function saveStarted(): Promise<string | null> {
    return latest.current.id || reserved.current.requested ? save() : null;
  }

  async function saveAutomatically(keepalive: boolean) {
    if (paused || saving || running.current) return;
    const known = latest.current;
    const next = automaticFields(fields, known, reviewing);
    if (sameFields(next, known.fields)) return;
    if (!known.id && !hasContent(next)) return;
    if (rejected && sameFields(next, rejected)) return;
    try {
      await exclusive(() => write(next, keepalive));
      setAutomatic(true);
    } catch (error) {
      if (isRejected(error)) setRejected(next);
      setFailures((count) => count + 1);
    }
  }

  async function abandon() {
    if (latest.current.id || !reserved.current.requested) return;
    const { id } = reserved.current;
    await running.current;
    await deleteDraft.mutateAsync({ id }).catch(() => {});
  }

  async function remove() {
    const { id, revision } = latest.current;
    if (id && revision) await deleteDraft.mutateAsync({ id, revision }).catch(() => {});
  }

  const dirty = !sameFields(draft.fields, fields);
  const onPause = useEffectEvent(() => void saveAutomatically(document.hidden));
  useEffect(() => {
    if (sameFields(draft.fields, fields) || paused || saving) return;
    const delay = failures
      ? RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1]
      : document.hidden
        ? 0
        : AUTOSAVE_DELAY_MS;
    const timer = window.setTimeout(onPause, delay);
    return () => window.clearTimeout(timer);
  }, [fields, draft, paused, saving, failures]);

  const onVisibility = useEffectEvent(() => {
    if (document.hidden || failures) void saveAutomatically(document.hidden);
  });
  useEffect(() => {
    const handle = () => onVisibility();
    document.addEventListener("visibilitychange", handle);
    return () => document.removeEventListener("visibilitychange", handle);
  }, []);

  return {
    draftId: draft.id,
    rich: draft.rich,
    dirty,
    saving,
    automatic,
    failed: failures > 0 && dirty,
    reset,
    save,
    saveStarted,
    abandon,
    remove,
  };
}
