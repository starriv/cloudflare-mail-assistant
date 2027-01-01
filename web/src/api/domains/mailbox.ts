import type {
  BatchOp,
  KeyInfoField,
  MailboxCounts,
  MailboxView,
  RemoteImagesDecision,
  RemoteImagesMode,
  V1MessageDetailDto,
  V1MessageSummaryDto,
} from "@server/api/contract";
import type { MessagesResponse, RangeKey } from "@server/dashboard/contract";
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
  infiniteQueryOptions,
  mutationOptions,
  type QueryClient,
  queryOptions,
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { http } from "../core/http";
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
      archived?: boolean;
      snoozedUntil?: string | null;
      action?: Action;
    },
  ) => http.patch<V1MessageDetailDto>(`/mailbox/messages/${encodeURIComponent(id)}`, patch),

  async batch(ids: string[], op: BatchOp) {
    // 搜索结果可跨页全选，接口每次最多接收 100 个 ID。
    const unique = [...new Set(ids)];
    let affected = 0;
    for (let start = 0; start < unique.length; start += 100) {
      const result = await http.post<{ affected: number }>("/mailbox/messages/batch", {
        ids: unique.slice(start, start + 100),
        op,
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
    http.post<DraftRecord & { revision: string }>("/mailbox/drafts", body, { keepalive }),

  updateDraft: ({ id, payload, keepalive }: UpdateDraftInput) =>
    http.patch<DraftRecord & { revision: string }>(
      `/mailbox/drafts/${encodeURIComponent(id)}`,
      payload,
      { keepalive },
    ),

  deleteDraft: ({ id, revision }: { id: string; revision?: string }) =>
    http.delete<{ deleted: boolean }>(`/mailbox/drafts/${encodeURIComponent(id)}`, {
      headers: revision ? { "If-Match": `"${revision}"` } : undefined,
    }),

  polishDraft: ({ draftId, ...body }: AiPolishInput) =>
    http.post<AiPolishResponse>(`/mailbox/drafts/${encodeURIComponent(draftId)}/ai-polish`, body),

  sendDraft: (draftId: string, idempotencyKey: string) =>
    http.post<{ message: V1MessageDetailDto }>(
      `/mailbox/drafts/${encodeURIComponent(draftId)}/send`,
      undefined,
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

export function useMailboxMessage(id: string) {
  return useQuery({
    ...queryOptions({
      queryKey: mailboxKeys.detail(id),
      queryFn: ({ signal }) => mailboxApi.detail(id, signal),
    }),
    enabled: id !== "",
    // Match the body query. Refocusing the inbox should not recreate the
    // reader iframe and contact external image hosts a second time.
    refetchOnWindowFocus: false,
  });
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
  const lists = client.invalidateQueries({ queryKey: mailboxKeys.lists() });
  void client.invalidateQueries({ queryKey: mailboxKeys.counts() });
  void client.invalidateQueries({ queryKey: mailboxKeys.threads() });
  void client.invalidateQueries({ queryKey: statsKeys.all });
  return Promise.all([lists, client.invalidateQueries({ queryKey: glanceKeys.all })]);
}

function storeMessageDetail(client: QueryClient, updated: V1MessageDetailDto) {
  // A delayed read or auto-mark-as-read response must not undo a newer block.
  const queryKey = mailboxKeys.detail(updated.id);
  const previous = client.getQueryData<V1MessageDetailDto>(queryKey);
  if (previous && previous.syncSeq > updated.syncSeq) return;
  void client.cancelQueries({ queryKey });
  client.setQueryData(queryKey, updated);
}

export function usePatchMessage(onError?: (error: Error) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof mailboxApi.patch>[1] }) =>
      mailboxApi.patch(id, patch),
    onError,
    onSuccess: (updated) => {
      // An older PATCH must not cancel a required recheck or make a failed
      // recheck look successful. In either case the previous data is invalid.
      if (!client.getQueryState(mailboxKeys.detail(updated.id))?.isInvalidated) {
        storeMessageDetail(client, updated);
      }
      invalidateMailboxState(client);
    },
  });
}

export function batchMessageOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: ({ ids, op }: { ids: string[]; op: BatchOp }) => mailboxApi.batch(ids, op),
    onSettled: (_res, _error, { ids, op }) => {
      if (op === "delete") {
        void client.invalidateQueries({ queryKey: policyKeys.rules() });
        for (const id of ids) {
          client.removeQueries({ queryKey: mailboxKeys.detail(id) });
          client.removeQueries({ queryKey: [...mailboxKeys.bodies(), id] });
        }
      } else {
        void client.invalidateQueries({ queryKey: mailboxKeys.details() });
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
    onSuccess: (res) => {
      if (res.message) {
        storeMessageDetail(client, res.message);
      }
      invalidateMailboxState(client);
      if (res.senderRule) {
        void client.invalidateQueries({ queryKey: policyKeys.rules() });
      }
    },
    onSettled: async (result, _error, input) => {
      // The write may have succeeded even if its response was lost. Keep the
      // block pending until the reader has checked the current classification.
      if (input.action === "quarantine" && !result?.message) {
        await client.invalidateQueries({ queryKey: mailboxKeys.detail(input.id) });
      }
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
    mutationFn: mailboxApi.deleteDraft,
    onSettled: () => {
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

export function useSendDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ draftId, idempotencyKey }: { draftId: string; idempotencyKey: string }) =>
      mailboxApi.sendDraft(draftId, idempotencyKey),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
      invalidateMailboxState(client);
    },
  });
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
