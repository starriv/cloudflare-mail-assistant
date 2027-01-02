import type {
  BatchOp,
  FollowUpStatus,
  KeyInfoField,
  MailboxCounts,
  MailboxView,
  RemoteImagesDecision,
  RemoteImagesMode,
  V1MessageDetailDto,
  V1MessageSummaryDto,
} from "@server/api/contract";
import { DRAFT_RECIPIENTS_CHANGED, MAIL_BATCH_LIMIT } from "@server/api/contract";
import type { ApiErrorBody, MessagesResponse, RangeKey } from "@server/dashboard/contract";
import type { ExpectedFollowUps } from "@server/domain/message-state";
import type {
  Action,
  Category,
  DraftAttachment,
  DraftRecord,
  MailAddress,
  MessageDirection,
} from "@server/domain/types";
import type { SenderRule } from "@server/policy/schema";
import {
  type InfiniteData,
  infiniteQueryOptions,
  mutationOptions,
  type QueryClient,
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { isApiError } from "../core/errors";
import { http } from "../core/http";
import { refreshQueries } from "../core/refresh";
import { glanceKeys } from "./glance-keys";
import { policyKeys } from "./policy";
import { statsKeys } from "./stats";

export interface MailboxListParams {
  view: MailboxView;
  range?: RangeKey | "";
  outcome?: Action | "";
  direction?: MessageDirection;
  q?: string;
  category?: Category | "unclassified" | "";
  hasAttachments?: boolean;
  hasKeyInfo?: KeyInfoField | "";
  followUp?: FollowUpStatus | "";
  readStatus?: "read" | "unread" | "";
}

export interface MailboxMessagesResponse {
  items: V1MessageSummaryDto[];
  nextCursor: string | null;
}

export type { RemoteImagesDecision, RemoteImagesMode };

// The server decides both automatic modes. An earlier approval must never be
// reused after this message becomes quarantined or classified as spam/phishing.
type BodyImageMode = RemoteImagesMode | "auto-restricted";

export interface MessageBodyResponse {
  id: string;
  text: string;
  html: string | null;
  hasRemoteImages: boolean;
  remoteImagesShown: boolean;
  remoteImagesDecision: RemoteImagesDecision | null;
  attachments: {
    id: string;
    filename: string;
    mimeType: string;
    size: number;
    inline: boolean;
    contentId: string | null;
  }[];
}

export interface ThreadResponse {
  threadId: string;
  subject: string;
  count: number;
  items: V1MessageDetailDto[];
}

export interface FeedbackInput {
  id: string;
  action: Action;
  createSenderRule?: {
    match: "address" | "domain";
    note?: string;
  };
}

export interface FeedbackResponse {
  message: V1MessageDetailDto | null;
  senderRule: SenderRule | null;
}

export type AiTone = "professional" | "casual" | "concise" | "friendly" | "firm";

export interface AiDraftInput {
  messageId: string;
  instruction: string;
  tone?: AiTone;
  language?: string;
  saveAsDraft?: boolean;
}

export interface AiDraftResponse {
  draft: DraftRecord | null;
  generated: { subject: string; textBody: string };
}

export interface AiPolishInput {
  draftId: string;
  instruction: string;
  tone?: AiTone;
  language?: string;
  applyToDraft?: boolean;
}

export interface AiPolishResponse {
  draft: DraftRecord | null;
  polished: { subject: string; textBody: string };
}

export interface SaveDraftPayload {
  threadId?: string | null;
  replyToMessageId?: string | null;
  forwardOfMessageId?: string | null;
  to?: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  subject?: string;
  textBody?: string;
  htmlBody?: string | null;
  attachmentIds?: string[];
}

interface CreateDraftInput extends SaveDraftPayload {
  id: string;
  keepalive: boolean;
}

interface UpdateDraftInput {
  id: string;
  payload: SaveDraftPayload;
  keepalive: boolean;
}

interface SendDraftInput {
  draftId: string;
  idempotencyKey: string;
  expectedRecipients?: Pick<DraftRecord, "to" | "cc" | "bcc">;
}

export interface SendMailPayload {
  to: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  subject: string;
  textBody: string;
  htmlBody?: string | null;
  replyToMessageId?: string | null;
  attachmentIds?: string[];
  idempotencyKey: string;
}

export const mailboxApi = {
  counts: (signal?: AbortSignal) => http.get<MailboxCounts>("/mailbox/counts", { signal }),

  list: (filters: MailboxListParams, cursor: string | null, signal?: AbortSignal) =>
    http.get<MailboxMessagesResponse>("/mailbox/messages", {
      params: {
        view: filters.view,
        range: filters.range || undefined,
        outcome: filters.outcome || undefined,
        direction: filters.direction || undefined,
        q: filters.q || undefined,
        followUp: filters.followUp || undefined,
        category: filters.category || undefined,
        hasAttachments: filters.hasAttachments ? "1" : undefined,
        hasKeyInfo: filters.hasKeyInfo || undefined,
        unreadOnly: filters.readStatus === "unread" ? "1" : undefined,
        readOnly: filters.readStatus === "read" ? "1" : undefined,
        cursor: cursor ?? undefined,
      },
      signal,
    }),

  ruleSamples: (signal?: AbortSignal) =>
    http.get<MessagesResponse>("/messages", {
      params: { range: "30d", rawOnly: "1", limit: 50 },
      signal,
    }),

  detail: (id: string, signal?: AbortSignal) =>
    http.get<V1MessageDetailDto>(`/mailbox/messages/${encodeURIComponent(id)}`, { signal }),

  body: (id: string, remoteImages: RemoteImagesMode, signal?: AbortSignal) =>
    http.get<MessageBodyResponse>(`/mailbox/messages/${encodeURIComponent(id)}/body`, {
      params: {
        remoteImages: remoteImages === "show" ? "1" : remoteImages === "block" ? "0" : "auto",
      },
      signal,
    }),

  rawUrl: (id: string) => http.url(`/mailbox/messages/${encodeURIComponent(id)}/raw`),

  attachmentUrl: (messageId: string, attId: string) =>
    http.url(
      `/mailbox/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attId)}`,
    ),

  thread: (threadId: string, signal?: AbortSignal) =>
    http.get<ThreadResponse>(`/mailbox/threads/${encodeURIComponent(threadId)}`, { signal }),

  patch: (
    id: string,
    patch: {
      isRead?: boolean;
      isStarred?: boolean;
      followUp?: FollowUpStatus;
      expectedFollowUp?: FollowUpStatus;
      archived?: boolean;
      snoozedUntil?: string | null;
      action?: Action;
    },
  ) => http.patch<V1MessageDetailDto>(`/mailbox/messages/${encodeURIComponent(id)}`, patch),

  async batch(ids: string[], op: BatchOp, expectedFollowUpById?: ExpectedFollowUps) {
    // 搜索结果可跨页全选，接口每次最多接收 100 个 ID。
    const unique = [...new Set(ids)];
    let affected = 0;
    for (let start = 0; start < unique.length; start += MAIL_BATCH_LIMIT) {
      const chunk = unique.slice(start, start + MAIL_BATCH_LIMIT);
      const result = await http.post<{ affected: number }>("/mailbox/messages/batch", {
        ids: chunk,
        op,
        expectedFollowUpById: expectedFollowUpById
          ? Object.fromEntries(chunk.map((id) => [id, expectedFollowUpById[id]]))
          : undefined,
      });
      affected += result.affected;
    }
    return { affected };
  },

  feedback: ({ id, ...body }: FeedbackInput) =>
    http.post<FeedbackResponse>(`/mailbox/messages/${encodeURIComponent(id)}/feedback`, body),

  aiDraft: ({ messageId, ...body }: AiDraftInput) =>
    http.post<AiDraftResponse>(`/mailbox/messages/${encodeURIComponent(messageId)}/ai-draft`, body),

  listDrafts: (signal?: AbortSignal) =>
    http.get<{ items: DraftRecord[] }>("/mailbox/drafts", { signal }),

  createDraft: ({ keepalive, ...body }: CreateDraftInput) =>
    http.post<DraftRecord>("/mailbox/drafts", body, { keepalive }),

  updateDraft: ({ id, payload, keepalive }: UpdateDraftInput) =>
    http.patch<DraftRecord>(`/mailbox/drafts/${encodeURIComponent(id)}`, payload, { keepalive }),

  deleteDraft: (id: string) =>
    http.delete<{ deleted: boolean }>(`/mailbox/drafts/${encodeURIComponent(id)}`),

  polishDraft: ({ draftId, ...body }: AiPolishInput) =>
    http.post<AiPolishResponse>(`/mailbox/drafts/${encodeURIComponent(draftId)}/ai-polish`, body),

  sendDraft: (
    draftId: string,
    idempotencyKey: string,
    expectedRecipients?: SendDraftInput["expectedRecipients"],
  ) =>
    http.post<{ message: V1MessageDetailDto }>(
      `/mailbox/drafts/${encodeURIComponent(draftId)}/send`,
      expectedRecipients ? { expectedRecipients } : undefined,
      { headers: { "Idempotency-Key": idempotencyKey } },
    ),

  sendMail: ({ idempotencyKey, ...body }: SendMailPayload) =>
    http.post<{ message: V1MessageDetailDto }>("/mailbox/messages/send", body, {
      headers: { "Idempotency-Key": idempotencyKey },
    }),

  uploadAttachment: async (file: File): Promise<DraftAttachment> => {
    const buf = await file.arrayBuffer();
    return http.postRaw<DraftAttachment>("/mailbox/attachments", buf, {
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "X-Filename": encodeURIComponent(file.name || "attachment"),
      },
    });
  },
};

export const mailboxKeys = {
  all: ["mailbox"] as const,
  counts: () => [...mailboxKeys.all, "counts"] as const,
  lists: () => [...mailboxKeys.all, "list"] as const,
  list: (filters: MailboxListParams) => [...mailboxKeys.lists(), filters] as const,
  ruleSamples: () => [...mailboxKeys.lists(), "rule-samples"] as const,
  details: () => [...mailboxKeys.all, "detail"] as const,
  detail: (id: string) => [...mailboxKeys.details(), id] as const,
  patch: () => [...mailboxKeys.all, "patch"] as const,
  feedback: () => [...mailboxKeys.all, "feedback"] as const,
  bodies: () => [...mailboxKeys.all, "body"] as const,
  body: (id: string, remoteImages: BodyImageMode) =>
    [...mailboxKeys.bodies(), id, remoteImages] as const,
  threads: () => [...mailboxKeys.all, "thread"] as const,
  thread: (threadId: string) => [...mailboxKeys.threads(), threadId] as const,
  drafts: () => [...mailboxKeys.all, "drafts"] as const,
};

export function useMailboxCounts(enabled = true) {
  return useQuery({
    queryKey: mailboxKeys.counts(),
    queryFn: ({ signal }) => mailboxApi.counts(signal),
    enabled,
  });
}

export function mailboxListOptions(filters: MailboxListParams) {
  return infiniteQueryOptions({
    queryKey: mailboxKeys.list(filters),
    queryFn: ({ pageParam, signal }) => mailboxApi.list(filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useMailboxMessages(filters: MailboxListParams, enabled = true) {
  return useInfiniteQuery({ ...mailboxListOptions(filters), enabled });
}

export function useRuleSamples(enabled: boolean) {
  return useQuery({
    queryKey: mailboxKeys.ruleSamples(),
    queryFn: ({ signal }) => mailboxApi.ruleSamples(signal),
    select: (data) => data.items.filter((item) => item.hasRaw),
    enabled,
  });
}

export function messageGone(error: unknown) {
  return isApiError(error) && (error.status === 404 || error.status === 410);
}

// A cached list can still be fresh for 30 seconds when the reader discovers
// a change on another device. This also covers opening an item for the first time.
function hasOlderRow(client: QueryClient, id: string, seq: number) {
  const lists = client.getQueriesData<InfiniteData<MailboxMessagesResponse> | MessagesResponse>({
    queryKey: mailboxKeys.lists(),
    predicate: (q) => !q.state.isInvalidated,
  });
  return lists.some(
    ([, list]) =>
      list &&
      "pages" in list &&
      list.pages.some((page) => page.items.some((row) => row.id === id && row.syncSeq < seq)),
  );
}

export function useMailboxMessage(id: string) {
  const query = useQuery({
    queryKey: mailboxKeys.detail(id),
    queryFn: async ({ signal, client, queryKey }) => {
      const previous = client.getQueryData<V1MessageDetailDto>(queryKey);
      try {
        const current = await mailboxApi.detail(id, signal);
        if (previous && previous.syncSeq > current.syncSeq) return previous;
        if (
          !signal.aborted &&
          ((previous && previous.syncSeq < current.syncSeq) ||
            hasOlderRow(client, id, current.syncSeq))
        ) {
          void invalidateMailboxState(client);
        }
        return current;
      } catch (error) {
        if (!signal.aborted && messageGone(error)) {
          client.removeQueries({ queryKey: [...mailboxKeys.bodies(), id] });
          if (previous || hasOlderRow(client, id, Infinity)) void invalidateMailboxState(client);
        }
        throw error;
      }
    },
    enabled: id !== "",
    // Recheck classification on every open, reconnect and return to the app.
    // An unchanged HTML frame stays mounted while the metadata is checked.
    staleTime: 0,
    refetchOnMount: "always",
  });
  // Two windows can remain visible side by side, without a visibilitychange.
  const { refetch } = query;
  useEffect(() => {
    if (!id) return;
    const verify = () => {
      if (!document.hidden && navigator.onLine) void refetch({ cancelRefetch: false });
    };
    window.addEventListener("focus", verify);
    return () => window.removeEventListener("focus", verify);
  }, [id, refetch]);
  return query;
}

export function useMessageBody(id: string, remoteImages: BodyImageMode, enabled = true) {
  // The reader may be closed and reopened before the block is acknowledged.
  // Observe the mutation cache rather than the lifetime of one feedback panel.
  const blocking =
    useIsMutating({
      mutationKey: mailboxKeys.feedback(),
      predicate: ({ state }) => {
        const input = state.variables as FeedbackInput | undefined;
        return input?.id === id && input.action === "quarantine";
      },
    }) > 0;
  const query = useQuery({
    queryKey: mailboxKeys.body(id, remoteImages),
    queryFn: ({ signal }) =>
      mailboxApi.body(id, remoteImages === "auto-restricted" ? "auto" : remoteImages, signal),
    enabled: id !== "" && enabled && !blocking,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  return { query, loading: blocking || query.isPending || query.isFetching };
}

export function useThread(threadId: string, enabled = true) {
  return useQuery({
    queryKey: mailboxKeys.thread(threadId),
    queryFn: ({ signal }) => mailboxApi.thread(threadId, signal),
    enabled: threadId !== "" && enabled,
  });
}

function invalidateMailboxState(client: QueryClient) {
  const lists = refreshQueries(client, mailboxKeys.lists());
  void refreshQueries(client, mailboxKeys.counts());
  void refreshQueries(client, mailboxKeys.threads());
  void refreshQueries(client, statsKeys.all);
  return Promise.all([lists, refreshQueries(client, glanceKeys.all)]);
}

function storeMessageDetail(client: QueryClient, updated: V1MessageDetailDto) {
  const queryKey = mailboxKeys.detail(updated.id);
  const state = client.getQueryState<V1MessageDetailDto>(queryKey);
  if (messageGone(state?.error) || (state?.data && state.data.syncSeq > updated.syncSeq)) return;
  // A delayed PATCH cannot establish that a previously invalidated body is safe.
  // Restart the check after the write, even when the first GET hasn't finished.
  if (state && (state.isInvalidated || state.status === "error" || state.fetchStatus !== "idle")) {
    return refreshQueries(client, queryKey);
  }
  client.setQueryData(queryKey, updated);
}

type PatchInput = { id: string; patch: Parameters<typeof mailboxApi.patch>[1] };

// Keep the row and the reader in sync even when several messages are updated at once.
export function usePendingFollowUps() {
  const ids = useMutationState({
    filters: { mutationKey: mailboxKeys.patch(), status: "pending" },
    select: (mutation) => {
      const { id, patch } = mutation.state.variables as PatchInput;
      return patch.followUp ? id : undefined;
    },
  });
  return new Set(ids.filter((id) => id !== undefined));
}

export function usePatchMessage(onError?: (error: Error) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: mailboxKeys.patch(),
    mutationFn: ({ id, patch }: PatchInput) => mailboxApi.patch(id, patch),
    onError: (error, { id }) => {
      onError?.(error);
      return Promise.all([
        refreshQueries(client, mailboxKeys.detail(id)),
        invalidateMailboxState(client),
      ]);
    },
    onSuccess: (updated, { patch }) => {
      const detail = storeMessageDetail(client, updated);
      const refresh = invalidateMailboxState(client);
      if (patch.followUp) return Promise.all([detail, refresh]);
    },
  });
}

interface BatchInput {
  ids: string[];
  op: BatchOp;
  expectedFollowUpById?: ExpectedFollowUps;
}

export function batchMessageOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: ({ ids, op, expectedFollowUpById }: BatchInput) =>
      mailboxApi.batch(ids, op, expectedFollowUpById),
    onSettled: (_res, _error, { ids, op }) => {
      if (op === "delete") {
        void client.invalidateQueries({ queryKey: policyKeys.rules() });
        for (const id of ids) {
          client.removeQueries({ queryKey: mailboxKeys.detail(id) });
          client.removeQueries({ queryKey: [...mailboxKeys.bodies(), id] });
        }
      } else {
        void refreshQueries(client, mailboxKeys.details());
      }
      return invalidateMailboxState(client);
    },
  });
}

export function useBatchMessages() {
  return useMutation(batchMessageOptions(useQueryClient()));
}

export function useMessageFeedback() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: mailboxKeys.feedback(),
    mutationFn: (input: FeedbackInput) => mailboxApi.feedback(input),
    onSettled: (result, _error, input) => {
      // A lost response says nothing about whether the message or sender rule
      // changed. Keep a pending block in force until its classification is known.
      const detail = result?.message
        ? storeMessageDetail(client, result.message)
        : refreshQueries(client, mailboxKeys.detail(input.id));
      void invalidateMailboxState(client);
      if (result?.senderRule || input.createSenderRule) {
        void refreshQueries(client, policyKeys.rules());
      }
      return detail;
    },
  });
}

export function useAiDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AiDraftInput) => mailboxApi.aiDraft(input),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
    },
  });
}

export function useDrafts(enabled = true) {
  return useQuery({
    queryKey: mailboxKeys.drafts(),
    queryFn: ({ signal }) => mailboxApi.listDrafts(signal),
    enabled,
  });
}

function storeDraft(client: QueryClient, draft: DraftRecord) {
  client.setQueryData<{ items: DraftRecord[] }>(
    mailboxKeys.drafts(),
    (current) =>
      current && { items: [draft, ...current.items.filter((item) => item.id !== draft.id)] },
  );
  void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
}

export function useCreateDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDraftInput) => mailboxApi.createDraft(input),
    onSuccess: (draft) => storeDraft(client, draft),
  });
}

export function useUpdateDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateDraftInput) => mailboxApi.updateDraft(input),
    onSuccess: (draft) => storeDraft(client, draft),
  });
}

export function useDeleteDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => mailboxApi.deleteDraft(id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
    },
  });
}

export function useAiPolishDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AiPolishInput) => mailboxApi.polishDraft(input),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
    },
  });
}

function draftRecipientsChanged(error: unknown) {
  return (
    isApiError(error) &&
    error.status === 409 &&
    (error.body as ApiErrorBody | null)?.reason === DRAFT_RECIPIENTS_CHANGED
  );
}

export function useSendDraft() {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ draftId, idempotencyKey, expectedRecipients }: SendDraftInput) =>
      mailboxApi.sendDraft(draftId, idempotencyKey, expectedRecipients),
    onError: (error) => {
      if (draftRecipientsChanged(error)) return refreshQueries(client, mailboxKeys.drafts());
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
      invalidateMailboxState(client);
    },
  });
  return { ...mutation, recipientsChanged: draftRecipientsChanged(mutation.error) };
}

export function useSendMail() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: SendMailPayload) => mailboxApi.sendMail(payload),
    onSuccess: () => {
      invalidateMailboxState(client);
    },
  });
}

export function useUploadAttachment() {
  return useMutation({
    mutationFn: (file: File) => mailboxApi.uploadAttachment(file),
  });
}
