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
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { http } from "../core/http";
import { glanceKeys } from "./glance-keys";
import { messageKeys } from "./messages";
import { policyKeys } from "./policy";
import { statsKeys } from "./stats";

export interface MailboxListParams {
  view: MailboxView;
  direction?: MessageDirection;
  q?: string;
  category?: Category | "";
  hasKeyInfo?: KeyInfoField | "";
  unreadOnly?: boolean;
}

export interface MailboxMessagesResponse {
  items: V1MessageSummaryDto[];
  nextCursor: string | null;
}

export type { RemoteImagesDecision, RemoteImagesMode };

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
        direction: filters.direction || undefined,
        q: filters.q || undefined,
        category: filters.category || undefined,
        hasKeyInfo: filters.hasKeyInfo || undefined,
        unreadOnly: filters.unreadOnly ? "1" : undefined,
        cursor: cursor ?? undefined,
      },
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

  createDraft: (body: SaveDraftPayload) => http.post<DraftRecord>("/mailbox/drafts", body),

  updateDraft: (id: string, body: SaveDraftPayload) =>
    http.patch<DraftRecord>(`/mailbox/drafts/${encodeURIComponent(id)}`, body),

  deleteDraft: (id: string) =>
    http.delete<{ deleted: boolean }>(`/mailbox/drafts/${encodeURIComponent(id)}`),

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
  details: () => [...mailboxKeys.all, "detail"] as const,
  detail: (id: string) => [...mailboxKeys.details(), id] as const,
  bodies: () => [...mailboxKeys.all, "body"] as const,
  body: (id: string, remoteImages: RemoteImagesMode) =>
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

export function useMailboxMessages(filters: MailboxListParams, enabled = true) {
  return useInfiniteQuery({
    ...infiniteQueryOptions({
      queryKey: mailboxKeys.list(filters),
      queryFn: ({ pageParam, signal }) => mailboxApi.list(filters, pageParam, signal),
      initialPageParam: null as string | null,
      getNextPageParam: (last) => last.nextCursor,
    }),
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
  });
}

export function useMessageBody(id: string, remoteImages: RemoteImagesMode, enabled = true) {
  return useQuery({
    queryKey: mailboxKeys.body(id, remoteImages),
    queryFn: ({ signal }) => mailboxApi.body(id, remoteImages, signal),
    enabled: id !== "" && enabled,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
}

export function useThread(threadId: string, enabled = true) {
  return useQuery({
    queryKey: mailboxKeys.thread(threadId),
    queryFn: ({ signal }) => mailboxApi.thread(threadId, signal),
    enabled: threadId !== "" && enabled,
  });
}

function invalidateMailboxState(client: QueryClient) {
  void client.invalidateQueries({ queryKey: mailboxKeys.lists() });
  void client.invalidateQueries({ queryKey: mailboxKeys.counts() });
  void client.invalidateQueries({ queryKey: mailboxKeys.threads() });
  void client.invalidateQueries({ queryKey: messageKeys.lists() });
  void client.invalidateQueries({ queryKey: statsKeys.all });
  return client.invalidateQueries({ queryKey: glanceKeys.all });
}

export function usePatchMessage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof mailboxApi.patch>[1] }) =>
      mailboxApi.patch(id, patch),
    onSuccess: (updated) => {
      client.setQueryData(mailboxKeys.detail(updated.id), updated);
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
          client.removeQueries({ queryKey: messageKeys.detail(id) });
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
    mutationFn: (input: FeedbackInput) => mailboxApi.feedback(input),
    onSuccess: (res) => {
      if (res.message) {
        client.setQueryData(mailboxKeys.detail(res.message.id), res.message);
      }
      invalidateMailboxState(client);
      if (res.senderRule) {
        void client.invalidateQueries({ queryKey: policyKeys.rules() });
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

export function useCreateDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: SaveDraftPayload) => mailboxApi.createDraft(payload),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
    },
  });
}

export function useUpdateDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: SaveDraftPayload }) =>
      mailboxApi.updateDraft(id, payload),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailboxKeys.drafts() });
    },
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
