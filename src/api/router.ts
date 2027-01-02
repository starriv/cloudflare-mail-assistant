import { ClassificationError } from "../classify/runtime";
import { handlePolicyApi, type PolicyApiDeps } from "../dashboard/policy-api";
import type { ApiScope, DraftAttachment, MessageRecord } from "../domain/types";
import type { GlanceRepository } from "../glance/repository";
import { attachTodoSources, GlanceModelError, type GlanceService } from "../glance/service";
import { domainOf } from "../lib/address";
import type { Logger } from "../lib/logger";
import { createInlineImageResolver } from "../mail/inline-images";
import { type ParsedMailBody, parseMailBody } from "../mail/parse";
import { sanitizeMailHtml } from "../mail/sanitize-html";
import { resolve } from "../policy/policy";
import { issuesOf, RulesSchema, type SenderRule } from "../policy/schema";
import type { Mailer, MessageStore, RawArchive } from "../ports";
import type { AiMailAssistant, DraftGenerationResult } from "./ai-assistant";
import { type AttachmentsRepository, toPublicAttachment } from "./attachments-repo";
import { type ApiPrincipal, authenticateV1, hasScope, type TokenStore } from "./auth";
import {
  DRAFT_RECIPIENTS_CHANGED,
  type PatchGlanceTodoResponse,
  type RemoteImagesDecision,
} from "./contract";
import type { DevicesRepository } from "./devices-repo";
import type { DraftsRepository } from "./drafts-repo";
import { toV1DetailDto, toV1SummaryDto } from "./dto";
import {
  ApiError,
  apiError,
  apiHeaders,
  apiJson,
  parseJsonBytes,
  preflightResponse,
  safeDecodeFilename,
} from "./http";
import type { IdempotencyRepository } from "./idempotency-repo";
import type { MailboxRepository } from "./mailbox-repo";
import {
  importDevicePublicKey,
  MAX_CLOCK_SKEW_SEC,
  type NonceStore,
  SIG_VERSION,
  sha256Base64Url,
  verifyRequestSignature,
} from "./request-signing";
import {
  AiDraftSchema,
  AiPolishSchema,
  BatchMessagesSchema,
  CreateDraftSchema,
  CreateTokenSchema,
  FeedbackSchema,
  PatchGlanceTodoSchema,
  PatchMessageSchema,
  parseSyncQuery,
  parseV1MessageQuery,
  RefreshGlanceSchema,
  SendDraftSchema,
  SendMailSchema,
  UpdateDraftSchema,
  UpsertDeviceSchema,
} from "./schemas";
import { sendOutboundMail } from "./send-service";

export interface V1RawStorage {
  get(key: string): Promise<ReadableStream | null>;
  put(key: string, data: Uint8Array, meta: Record<string, string>): Promise<void>;
  delete?(keys: string[]): Promise<void>;
}

export interface V1ApiDeps {
  tokens: TokenStore;
  nonces: NonceStore;
  mailbox: MailboxRepository;
  store: MessageStore;
  drafts: DraftsRepository;
  attachments: AttachmentsRepository;
  idempotency: IdempotencyRepository;
  devices: DevicesRepository;
  raw: V1RawStorage;
  archive: RawArchive;
  mailer: Mailer;
  ai?: AiMailAssistant;
  glance?: GlanceService;
  glanceRepo?: GlanceRepository;
  policy?: PolicyApiDeps;
  sender: { address: string; name: string };
  destination: string;
  timezone: string;
  retentionDays: number;
  maxAttachBytes: number;
  logger: Logger;
  now: () => Date;
  newId: () => string;
  waitUntil?: (promise: Promise<unknown>) => void;
}

const BASE = "/api/v1";
const ID_RE = /^[0-9a-f-]{8,64}$/i;
const DEFAULT_SIGNED_BODY_MAX = 1024 * 1024;

export async function handleV1Api(request: Request, deps: V1ApiDeps): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path !== BASE && !path.startsWith(`${BASE}/`)) return null;

  const method = request.method.toUpperCase();
  if (method === "OPTIONS") return preflightResponse();

  const requestId = deps.newId();
  const route = path.slice(BASE.length) || "/";

  const withRequestId = (res: Response): Response => {
    const out = new Response(res.body, res);
    out.headers.set("X-Request-Id", requestId);
    return out;
  };

  try {
    const auth = await authenticateV1(request, {
      tokens: deps.tokens,
      now: deps.now,
      ...(deps.waitUntil ? { waitUntil: deps.waitUntil } : {}),
    });
    if (!auth.ok) {
      if (auth.reason === "SESSION_ENDED") {
        throw new ApiError(401, "UNAUTHORIZED", "会话已失效或令牌已被吊销，请重新绑定", {
          reason: "SESSION_ENDED",
        });
      }
      throw new ApiError(401, "UNAUTHORIZED", "需要有效的 Bearer Token 认证");
    }

    const maxBodyBytes =
      route === "/attachments" && method === "POST" ? deps.maxAttachBytes : DEFAULT_SIGNED_BODY_MAX;

    const { bodyBytes } = await verifyRequestSignature({
      request,
      tokenId: auth.principal.id,
      rawToken: auth.rawToken,
      devicePublicKey: auth.devicePublicKey,
      nonceStore: deps.nonces,
      maxBodyBytes,
      now: deps.now(),
      requestId,
      logger: deps.logger,
    });

    const res = await dispatch(
      method,
      route,
      url.searchParams,
      request,
      bodyBytes,
      auth.principal,
      deps,
    );
    return withRequestId(res);
  } catch (err) {
    if (err instanceof ApiError) {
      return withRequestId(apiError(err.status, err.code, err.message, err.details));
    }
    deps.logger.error("v1_api_failed", { requestId, method, route, error: String(err) });
    return withRequestId(apiError(500, "INTERNAL_ERROR", "服务端处理失败，请稍后重试"));
  }
}

function requireScope(principal: ApiPrincipal, scope: ApiScope): void {
  if (!hasScope(principal, scope)) {
    throw new ApiError(403, "FORBIDDEN", `缺少所需权限：${scope}`);
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse(
      v: unknown,
    ): { success: true; data: T } | { success: false; error: { issues: unknown[] } };
  },
  input: unknown,
): T {
  const res = schema.safeParse(input);
  if (!res.success) {
    throw new ApiError(422, "VALIDATION_ERROR", "请求参数校验失败", { issues: res.error.issues });
  }
  return res.data;
}

function readJson(request: Request, bodyBytes: Uint8Array): unknown {
  return parseJsonBytes(request.headers.get("content-type"), bodyBytes);
}

export async function dispatchAuthenticatedV1(args: {
  method: string;
  route: string;
  params: URLSearchParams;
  request: Request;
  bodyBytes: Uint8Array;
  principal: ApiPrincipal;
  deps: V1ApiDeps;
}): Promise<Response> {
  return dispatch(
    args.method,
    args.route,
    args.params,
    args.request,
    args.bodyBytes,
    args.principal,
    args.deps,
  );
}

async function dispatch(
  method: string,
  route: string,
  params: URLSearchParams,
  request: Request,
  bodyBytes: Uint8Array,
  principal: ApiPrincipal,
  deps: V1ApiDeps,
): Promise<Response> {
  // --- Account, Session & Capabilities ---
  if (route === "/me" && method === "GET") {
    return apiJson({
      id: principal.id,
      email: principal.email,
      scopes: principal.scopes,
      timezone: deps.timezone,
      sender: deps.sender,
      destination: deps.destination,
    });
  }

  if (route === "/auth/logout" && method === "POST") {
    await deps.tokens.revoke(principal.id, deps.now());
    return apiJson({ revoked: true });
  }

  if (route === "/capabilities" && method === "GET") {
    return apiJson({
      version: "v1",
      outboundMail: { enabled: true, provider: "cloudflare" },
      aiDraft: { enabled: Boolean(deps.ai) },
      aiPolish: { enabled: Boolean(deps.ai) },
      aiGlance: { enabled: Boolean(deps.glance) },
      push: { devices: true },
      requestSigning: {
        version: SIG_VERSION,
        required: true,
        algorithm: "ECDSA-P256-SHA256",
        maxClockSkewSeconds: MAX_CLOCK_SKEW_SEC,
      },
      retentionDays: deps.retentionDays,
      maxAttachmentBytes: deps.maxAttachBytes,
    });
  }

  if (route === "/identities" && method === "GET") {
    requireScope(principal, "mail:read");
    return apiJson({
      items: [
        {
          address: deps.sender.address,
          name: deps.sender.name,
          domain: domainOf(deps.sender.address),
          default: true,
        },
      ],
    });
  }

  if (route === "/counts" && method === "GET") {
    requireScope(principal, "mail:read");
    return apiJson(await deps.mailbox.counts(deps.now()));
  }

  // --- Messages Collection & Sync ---
  if (route === "/messages" && method === "GET") {
    requireScope(principal, "mail:read");
    const query = parseV1MessageQuery(params);
    const now = deps.now();
    const page = await deps.mailbox.list(query, now);
    return apiJson({
      items: page.items.map((record) => toV1SummaryDto(record, now)),
      nextCursor: page.nextCursor,
    });
  }

  if (route === "/messages/sync" && method === "GET") {
    requireScope(principal, "mail:read");
    const q = parseSyncQuery(params);
    const now = deps.now();
    const page = await deps.mailbox.sync(q.afterSeq, q.cursor, q.limit);
    return apiJson({
      updated: page.updated.map((record) => toV1SummaryDto(record, now)),
      deletedIds: page.deletedIds,
      nextCursor: page.nextCursor,
      latestSeq: page.latestSeq,
      resyncRequired: page.resyncRequired,
    });
  }

  if (route === "/messages/batch" && method === "POST") {
    requireScope(principal, "mail:write");
    const body = parseOrThrow(BatchMessagesSchema, readJson(request, bodyBytes));
    const { affected, rawKeys } = await deps.mailbox.batch(
      body.ids,
      body.op,
      deps.now(),
      body.expectedFollowUpById,
    );
    scheduleRawDelete(deps, rawKeys);
    return apiJson({ affected });
  }

  if (route === "/messages/send" && method === "POST") {
    requireScope(principal, "mail:send");
    return withIdempotency(request, bodyBytes, principal.id, "messages:send", deps, async () => {
      const body = parseOrThrow(SendMailSchema, readJson(request, bodyBytes));
      const record = await sendOutboundMail(
        {
          ...(body.from ? { from: body.from } : {}),
          to: body.to,
          ...(body.cc ? { cc: body.cc } : {}),
          ...(body.bcc ? { bcc: body.bcc } : {}),
          subject: body.subject,
          textBody: body.textBody,
          ...(body.htmlBody !== undefined ? { htmlBody: body.htmlBody } : {}),
          ...(body.replyToMessageId !== undefined
            ? { replyToMessageId: body.replyToMessageId }
            : {}),
          ...(body.attachmentIds ? { attachmentIds: body.attachmentIds } : {}),
        },
        makeSendDeps(deps),
      );
      return { status: 201, data: { message: toV1DetailDto(record, deps.now()) } };
    });
  }

  // --- Single Message Routes ---
  const msgMatch = /^\/messages\/([^/]+)(?:\/(body|raw|feedback|ai-draft))?$/.exec(route);
  if (msgMatch?.[1]) {
    const id = msgMatch[1];
    const sub = msgMatch[2];
    if (!ID_RE.test(id)) throw new ApiError(400, "BAD_REQUEST", "无效的邮件 ID");

    if (!sub && method === "GET") {
      requireScope(principal, "mail:read");
      const record = await deps.mailbox.get(id);
      if (!record) throw new ApiError(404, "NOT_FOUND", "邮件不存在");
      return apiJson(toV1DetailDto(record, deps.now()));
    }

    if (!sub && method === "PATCH") {
      requireScope(principal, "mail:write");
      const body = parseOrThrow(PatchMessageSchema, readJson(request, bodyBytes));
      const updated = await deps.mailbox.patch(id, body, deps.now());
      if (!updated) throw new ApiError(404, "NOT_FOUND", "邮件不存在");
      return apiJson(toV1DetailDto(updated, deps.now()));
    }

    if (!sub && method === "DELETE") {
      requireScope(principal, "mail:write");
      const { affected, rawKeys } = await deps.mailbox.batch([id], "delete", deps.now());
      if (!affected) throw new ApiError(404, "NOT_FOUND", "邮件不存在");
      scheduleRawDelete(deps, rawKeys);
      return apiJson({ deleted: affected });
    }

    if (sub === "body" && method === "GET") {
      requireScope(principal, "mail:read");
      const record = await deps.mailbox.get(id);
      if (!record) throw new ApiError(404, "NOT_FOUND", "邮件不存在");
      if (!record.rawKey) {
        return apiJson({
          id: record.id,
          text: record.snippet ?? record.summary ?? "",
          html: null,
          hasRemoteImages: false,
          remoteImagesShown: false,
          remoteImagesDecision: null,
          attachments: [],
        });
      }
      const stream = await deps.raw.get(record.rawKey);
      if (!stream) throw new ApiError(404, "NOT_FOUND", "邮件原文已过期删除");
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      const parsed = await parseMailBody(bytes);
      const resolvedHtml = await resolveBodyHtml({
        record,
        rawHtml: parsed.html,
        attachments: parsed.attachments,
        textExcerpt: parsed.text,
        remoteImagesParam: params.get("remoteImages"),
        deps,
      });
      return apiJson({
        id: record.id,
        text: parsed.text,
        html: resolvedHtml.html,
        hasRemoteImages: resolvedHtml.hasRemoteImages,
        remoteImagesShown: resolvedHtml.remoteImagesShown,
        remoteImagesDecision: resolvedHtml.remoteImagesDecision,
        attachments: parsed.attachments.map((a) => ({
          id: a.id,
          filename: a.filename,
          mimeType: a.mimeType,
          size: a.size,
          inline: a.inline,
          contentId: a.contentId,
        })),
      });
    }

    if (sub === "raw" && method === "GET") {
      requireScope(principal, "mail:read");
      const record = await deps.mailbox.get(id);
      if (!record) throw new ApiError(404, "NOT_FOUND", "邮件不存在");
      if (!record.rawKey) throw new ApiError(404, "NOT_FOUND", "这封邮件没有归档原文");
      const stream = await deps.raw.get(record.rawKey);
      if (!stream) throw new ApiError(404, "NOT_FOUND", "原文已过期删除");
      return new Response(stream, {
        status: 200,
        headers: {
          ...apiHeaders(),
          "Content-Type": "message/rfc822",
          "Content-Disposition": `attachment; filename="${record.id}.eml"`,
        },
      });
    }

    if (sub === "feedback" && method === "POST") {
      requireScope(principal, "mail:write");
      const body = parseOrThrow(FeedbackSchema, readJson(request, bodyBytes));
      const record = await deps.mailbox.get(id);
      if (!record) throw new ApiError(404, "NOT_FOUND", "邮件不存在");

      if (record.direction === "outbound") {
        throw new ApiError(422, "VALIDATION_ERROR", "已发送邮件无法更改收件分类");
      }

      let createdRule: SenderRule | null = null;
      if (body.createSenderRule) {
        if (!deps.policy) {
          throw new ApiError(503, "SERVICE_UNAVAILABLE", "规则存储未就绪");
        }
        requireScope(principal, "policy:write");
        createdRule = await upsertSenderRuleWithRetry({
          policy: deps.policy,
          fromAddress: record.fromAddress,
          subject: record.subject,
          action: body.action,
          matchType: body.createSenderRule.match,
          ...(body.createSenderRule.note ? { note: body.createSenderRule.note } : {}),
          updatedBy: principal.email,
          deps,
        });
      }

      const updated = await deps.mailbox.patch(
        id,
        {
          action: body.action,
          decisionSource: "user",
          decisionReason: "你手动修改过",
          ...(createdRule ? { senderRuleId: createdRule.id } : {}),
        },
        deps.now(),
      );
      return apiJson({
        message: updated ? toV1DetailDto(updated, deps.now()) : null,
        senderRule: createdRule,
      });
    }

    if (sub === "ai-draft" && method === "POST") {
      requireScope(principal, "mail:write");
      if (!deps.ai) throw new ApiError(503, "SERVICE_UNAVAILABLE", "AI 写信能力未启用");
      const body = parseOrThrow(AiDraftSchema, readJson(request, bodyBytes));
      const record = await deps.mailbox.get(id);
      if (!record) throw new ApiError(404, "NOT_FOUND", "邮件不存在");

      let originalBody = record.summary ?? record.snippet ?? "";
      if (record.rawKey) {
        const stream = await deps.raw.get(record.rawKey);
        if (stream) {
          const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
          const parsed = await parseMailBody(bytes);
          if (parsed.text) originalBody = parsed.text;
        }
      }

      let generated: DraftGenerationResult;
      try {
        generated = await deps.ai.generateReplyDraft({
          original: record,
          originalBody,
          instruction: body.instruction,
          ...(body.tone ? { tone: body.tone } : {}),
          ...(body.language ? { language: body.language } : {}),
        });
      } catch (err) {
        deps.logger.error("ai_assist_failed", { op: "draft", id, error: String(err) });
        throw new ApiError(
          502,
          "AI_ERROR",
          err instanceof ClassificationError ? err.message : "AI 起草失败，请稍后重试",
        );
      }

      const replyAddr = record.replyTo || record.fromAddress;
      const to = [
        {
          address: replyAddr,
          ...(record.fromName && replyAddr === record.fromAddress ? { name: record.fromName } : {}),
        },
      ];

      if (body.saveAsDraft) {
        const draft = await deps.drafts.create(
          {
            threadId: record.threadId || record.id,
            replyToMessageId: record.id,
            fromAddress: deps.sender.address,
            fromName: deps.sender.name,
            to,
            subject: generated.subject,
            textBody: generated.textBody,
          },
          deps.now(),
        );
        return apiJson({ draft, generated }, 201);
      }

      return apiJson({ draft: null, generated });
    }
  }

  // --- Attachment Download on Message ---
  const attMatch = /^\/messages\/([^/]+)\/attachments\/([^/]+)$/.exec(route);
  if (attMatch?.[1] && attMatch?.[2] && method === "GET") {
    requireScope(principal, "mail:read");
    const [, msgId, attId] = attMatch;
    if (!ID_RE.test(msgId)) throw new ApiError(400, "BAD_REQUEST", "无效的邮件 ID");
    const record = await deps.mailbox.get(msgId);
    if (!record?.rawKey) throw new ApiError(404, "NOT_FOUND", "附件不存在");
    const stream = await deps.raw.get(record.rawKey);
    if (!stream) throw new ApiError(404, "NOT_FOUND", "邮件原文已过期删除");
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const parsed = await parseMailBody(bytes);
    const att = parsed.attachments.find((a) => a.id === attId);
    if (!att) throw new ApiError(404, "NOT_FOUND", "附件不存在");
    return new Response(att.content, {
      status: 200,
      headers: {
        ...apiHeaders(),
        "Content-Type": att.mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(att.filename)}`,
      },
    });
  }

  // --- Threads ---
  const threadMatch = /^\/threads\/(.+)$/.exec(route);
  if (threadMatch?.[1] && method === "GET") {
    requireScope(principal, "mail:read");
    let threadId: string;
    try {
      threadId = decodeURIComponent(threadMatch[1]);
    } catch {
      throw new ApiError(400, "BAD_REQUEST", "无效的 threadId 编码");
    }
    const now = deps.now();
    const items = await deps.mailbox.getThread(threadId);
    if (!items.length) throw new ApiError(404, "NOT_FOUND", "会话不存在");
    return apiJson({
      threadId,
      subject: items[0]?.subject ?? "",
      count: items.length,
      items: items.map((record) => toV1DetailDto(record, now)),
    });
  }

  // --- AI Glance ---
  if (route === "/glance" && method === "GET") {
    requireScope(principal, "mail:read");
    if (!deps.glance) throw new ApiError(503, "SERVICE_UNAVAILABLE", "AI 速览服务未启用");
    return apiJson(await deps.glance.getGlance());
  }

  if (route === "/glance/refresh" && method === "POST") {
    requireScope(principal, "mail:read");
    requireScope(principal, "mail:write");
    if (!deps.glance) throw new ApiError(503, "SERVICE_UNAVAILABLE", "AI 速览服务未启用");
    const body = bodyBytes.byteLength
      ? parseOrThrow(RefreshGlanceSchema, readJson(request, bodyBytes))
      : {};
    try {
      const data = await deps.glance.refresh({
        trigger: "manual",
        force: true,
        ...(body.windowHours !== undefined ? { windowHours: body.windowHours } : {}),
      });
      return apiJson(data);
    } catch (err) {
      if (!(err instanceof GlanceModelError)) throw err;
      throw new ApiError(502, "AI_ERROR", "整理失败，请稍后重试。");
    }
  }

  const glanceTodoMatch = /^\/glance\/todos\/([^/]+)$/.exec(route);
  if (glanceTodoMatch?.[1] && method === "PATCH") {
    requireScope(principal, "mail:read");
    requireScope(principal, "mail:write");
    if (!deps.glanceRepo) throw new ApiError(503, "SERVICE_UNAVAILABLE", "AI 速览存储未启用");
    const todoId = glanceTodoMatch[1];
    if (!ID_RE.test(todoId)) throw new ApiError(400, "BAD_REQUEST", "无效的待办 ID");
    const body = parseOrThrow(PatchGlanceTodoSchema, readJson(request, bodyBytes));
    const updated = await deps.glanceRepo.patchTodo(
      todoId,
      body.status,
      deps.now(),
      body.markMessagesRead,
    );
    if (!updated) throw new ApiError(404, "NOT_FOUND", "待办不存在");
    const sources = await deps.glanceRepo.getSourcePreviews(updated.todo.sourceMessageIds);
    return apiJson<PatchGlanceTodoResponse>({
      todo: attachTodoSources(updated.todo, sources),
      markedReadCount: updated.markedReadCount,
    });
  }
  if (route === "/glance" || route === "/glance/refresh" || glanceTodoMatch) {
    throw new ApiError(405, "METHOD_NOT_ALLOWED", "该接口不支持此请求方法");
  }

  // --- Drafts ---
  if (route === "/drafts" && method === "GET") {
    requireScope(principal, "mail:read");
    return apiJson({ items: await deps.drafts.list() });
  }

  if (route === "/drafts" && method === "POST") {
    requireScope(principal, "mail:write");
    const body = parseOrThrow(CreateDraftSchema, readJson(request, bodyBytes));
    const existing = body.id ? await deps.drafts.get(body.id) : null;
    if (existing) return apiJson(existing);
    const attachments = body.attachmentIds
      ? await resolveDraftAttachments(body.attachmentIds, deps)
      : undefined;
    const { attachmentIds: _ignored, ...rest } = body;
    const draft = await deps.drafts.create(
      {
        ...rest,
        ...(attachments ? { attachments } : {}),
      },
      deps.now(),
    );
    return apiJson(draft, 201);
  }

  const draftMatch = /^\/drafts\/([^/]+)(?:\/(send|ai-polish))?$/.exec(route);
  if (draftMatch?.[1]) {
    const draftId = draftMatch[1];
    const sub = draftMatch[2];
    if (!ID_RE.test(draftId)) throw new ApiError(400, "BAD_REQUEST", "无效的草稿 ID");

    if (!sub && method === "GET") {
      requireScope(principal, "mail:read");
      const draft = await deps.drafts.get(draftId);
      if (!draft) throw new ApiError(404, "NOT_FOUND", "草稿不存在");
      return apiJson(draft);
    }

    if (!sub && method === "PATCH") {
      requireScope(principal, "mail:write");
      const body = parseOrThrow(UpdateDraftSchema, readJson(request, bodyBytes));
      const existing = await deps.drafts.get(draftId);
      if (!existing) throw new ApiError(404, "NOT_FOUND", "草稿不存在");

      let attachments: DraftAttachment[] | undefined;
      if (body.attachmentIds !== undefined) {
        attachments = await resolveDraftAttachments(body.attachmentIds, deps);
        const nextSet = new Set(attachments.map((a) => a.id));
        const removedIds = existing.attachments.map((a) => a.id).filter((id) => !nextSet.has(id));
        if (removedIds.length) {
          scheduleAttachmentCleanup(deps, removedIds);
        }
      }

      const { attachmentIds: _ignored, ...rest } = body;
      const updated = await deps.drafts.update(
        draftId,
        {
          ...rest,
          ...(attachments !== undefined ? { attachments } : {}),
        },
        deps.now(),
      );
      if (!updated) throw new ApiError(404, "NOT_FOUND", "草稿不存在");
      return apiJson(updated);
    }

    if (!sub && method === "DELETE") {
      requireScope(principal, "mail:write");
      const existing = await deps.drafts.get(draftId);
      if (!existing) throw new ApiError(404, "NOT_FOUND", "草稿不存在");
      await deps.drafts.delete(draftId);
      if (existing.attachments.length) {
        scheduleAttachmentCleanup(
          deps,
          existing.attachments.map((a) => a.id),
        );
      }
      return apiJson({ deleted: true });
    }

    if (sub === "send" && method === "POST") {
      requireScope(principal, "mail:send");
      return withIdempotency(
        request,
        bodyBytes,
        principal.id,
        `drafts:send:${draftId}`,
        deps,
        async () => {
          const { expectedRecipients } = parseOrThrow(
            SendDraftSchema,
            bodyBytes.byteLength ? readJson(request, bodyBytes) : {},
          );
          const draft = await deps.drafts.get(draftId);
          if (!draft) throw new ApiError(404, "NOT_FOUND", "草稿不存在");
          if (expectedRecipients) {
            // Compare the same snapshot passed to the mailer. Display names
            // do not affect delivery, but moving a Bcc into Cc exposes it.
            for (const field of ["to", "cc", "bcc"] as const) {
              const actual = draft[field];
              const expected = expectedRecipients[field];
              if (
                actual.length !== expected.length ||
                actual.some(({ address }, i) => address.toLowerCase() !== expected[i]?.address)
              ) {
                throw new ApiError(
                  409,
                  "CONFLICT",
                  "草稿的收件人已变更，邮件未发送。请重新打开草稿并核对收件人。",
                  {
                    reason: DRAFT_RECIPIENTS_CHANGED,
                  },
                );
              }
            }
          }
          if (!draft.to.length) {
            throw new ApiError(422, "VALIDATION_ERROR", "草稿缺少收件人");
          }
          if (!draft.subject.trim()) {
            throw new ApiError(422, "VALIDATION_ERROR", "草稿缺少主题");
          }
          const record = await sendOutboundMail(
            {
              ...(draft.fromAddress
                ? {
                    from: {
                      address: draft.fromAddress,
                      ...(draft.fromName ? { name: draft.fromName } : {}),
                    },
                  }
                : {}),
              to: draft.to,
              cc: draft.cc,
              bcc: draft.bcc,
              subject: draft.subject,
              textBody: draft.textBody,
              htmlBody: draft.htmlBody,
              replyToMessageId: draft.replyToMessageId,
              attachmentIds: draft.attachments.map((a) => a.id),
              draftId: draft.id,
            },
            makeSendDeps(deps),
          );
          return { status: 201, data: { message: toV1DetailDto(record, deps.now()) } };
        },
      );
    }

    if (sub === "ai-polish" && method === "POST") {
      requireScope(principal, "mail:write");
      if (!deps.ai) throw new ApiError(503, "SERVICE_UNAVAILABLE", "AI 润色能力未启用");
      const body = parseOrThrow(AiPolishSchema, readJson(request, bodyBytes));
      const draft = await deps.drafts.get(draftId);
      if (!draft) throw new ApiError(404, "NOT_FOUND", "草稿不存在");

      let polished: DraftGenerationResult;
      try {
        polished = await deps.ai.polishDraft({
          subject: draft.subject,
          textBody: draft.textBody,
          instruction: body.instruction,
          ...(body.tone ? { tone: body.tone } : {}),
          ...(body.language ? { language: body.language } : {}),
        });
      } catch (err) {
        deps.logger.error("ai_assist_failed", { op: "polish", draftId, error: String(err) });
        throw new ApiError(
          502,
          "AI_ERROR",
          err instanceof ClassificationError ? err.message : "AI 润色失败，请稍后重试",
        );
      }

      if (body.applyToDraft) {
        const updated = await deps.drafts.update(
          draftId,
          { subject: polished.subject, textBody: polished.textBody },
          deps.now(),
        );
        return apiJson({ draft: updated, polished });
      }
      return apiJson({ draft, polished });
    }
  }

  // --- Upload Attachment for Drafts / Outbound ---
  if (route === "/attachments" && method === "POST") {
    requireScope(principal, "mail:write");
    const uploaded = await handleAttachmentUpload(request, bodyBytes, deps);
    return apiJson(uploaded, 201);
  }

  // --- Push Devices ---
  if (route === "/devices" && method === "GET") {
    requireScope(principal, "mail:read");
    return apiJson({ items: await deps.devices.list() });
  }

  if (route === "/devices" && method === "POST") {
    requireScope(principal, "mail:write");
    const body = parseOrThrow(UpsertDeviceSchema, readJson(request, bodyBytes));
    const device = await deps.devices.upsert(body, deps.now());
    return apiJson(device, 201);
  }

  const devMatch = /^\/devices\/([^/]+)$/.exec(route);
  if (devMatch?.[1] && method === "DELETE") {
    requireScope(principal, "mail:write");
    const ok = await deps.devices.delete(devMatch[1]);
    if (!ok) throw new ApiError(404, "NOT_FOUND", "设备不存在");
    return apiJson({ deleted: true });
  }

  // --- API Tokens Management (Admin-scoped signed tokens) ---
  if (route === "/tokens" && method === "GET") {
    requireScope(principal, "admin");
    return apiJson({ items: await deps.tokens.list() });
  }

  if (route === "/tokens" && method === "POST") {
    requireScope(principal, "admin");
    const body = parseOrThrow(CreateTokenSchema, readJson(request, bodyBytes));
    const validKey = await importDevicePublicKey(body.devicePublicKey);
    if (!validKey) {
      throw new ApiError(
        422,
        "VALIDATION_ERROR",
        "devicePublicKey 必须是 65 字节非压缩 P-256 公钥（0x04 || X || Y）的 Base64URL 编码",
      );
    }
    const created = await deps.tokens.create(
      {
        name: body.name,
        scopes: body.scopes,
        devicePublicKey: body.devicePublicKey,
        createdBy: principal.email,
        ...(body.expiresAt !== undefined ? { expiresAt: body.expiresAt } : {}),
      },
      deps.now(),
    );
    return apiJson(created, 201);
  }

  const tokenMatch = /^\/tokens\/([^/]+)$/.exec(route);
  if (tokenMatch?.[1] && method === "DELETE") {
    requireScope(principal, "admin");
    const ok = await deps.tokens.revoke(tokenMatch[1], deps.now());
    if (!ok) throw new ApiError(404, "NOT_FOUND", "Token 不存在或已吊销");
    return apiJson({ revoked: true });
  }

  // --- Policy (Settings & Rules) Delegation ---
  if (deps.policy && /^\/(settings|rules)(?:\/test)?$/.test(route)) {
    requireScope(principal, method === "GET" ? "policy:read" : "policy:write");
    const policyReq = new Request(request.url, {
      method,
      headers: request.headers,
      ...(method !== "GET" && method !== "HEAD" && bodyBytes.byteLength > 0
        ? { body: bodyBytes }
        : {}),
    });
    const res = await handlePolicyApi(method, route, policyReq, deps.policy, {
      email: principal.email,
      sub: principal.id,
    });
    if (res) {
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(apiHeaders())) out.headers.set(k, v);
      return out;
    }
  }

  throw new ApiError(404, "NOT_FOUND", "接口不存在");
}

async function resolveBodyHtml(args: {
  record: MessageRecord;
  rawHtml: string | null;
  attachments: ParsedMailBody["attachments"];
  textExcerpt: string;
  remoteImagesParam: string | null;
  deps: V1ApiDeps;
}): Promise<{
  html: string | null;
  hasRemoteImages: boolean;
  remoteImagesShown: boolean;
  remoteImagesDecision: RemoteImagesDecision | null;
}> {
  const { rawHtml, attachments } = args;
  if (!rawHtml) {
    return {
      html: null,
      hasRemoteImages: false,
      remoteImagesShown: false,
      remoteImagesDecision: null,
    };
  }

  const sanitize = (allowRemoteImages: boolean) =>
    sanitizeMailHtml(rawHtml, {
      allowRemoteImages,
      resolveInlineImage: createInlineImageResolver(attachments),
    });

  const mode = args.remoteImagesParam;
  if (mode === "1" || mode === "show") {
    const sanitized = sanitize(true);
    return {
      html: sanitized.html,
      hasRemoteImages: sanitized.hasRemoteImages,
      remoteImagesShown: sanitized.hasRemoteImages,
      remoteImagesDecision: sanitized.hasRemoteImages
        ? { decision: "show", source: "manual" }
        : null,
    };
  }

  if (mode === "0" || mode === "block") {
    const sanitized = sanitize(false);
    return {
      html: sanitized.html,
      hasRemoteImages: sanitized.hasRemoteImages,
      remoteImagesShown: false,
      remoteImagesDecision: sanitized.hasRemoteImages
        ? { decision: "block", source: "manual" }
        : null,
    };
  }

  const blocked = sanitize(false);
  if (!blocked.hasRemoteImages) {
    return {
      html: blocked.html,
      hasRemoteImages: false,
      remoteImagesShown: false,
      remoteImagesDecision: null,
    };
  }

  if (mode !== "auto") {
    return {
      html: blocked.html,
      hasRemoteImages: true,
      remoteImagesShown: false,
      remoteImagesDecision: { decision: "block", source: "default" },
    };
  }

  if (args.record.direction === "outbound") {
    const allowed = sanitize(true);
    return {
      html: allowed.html,
      hasRemoteImages: true,
      remoteImagesShown: true,
      remoteImagesDecision: { decision: "show", source: "rule" },
    };
  }

  if (
    args.record.action === "quarantine" ||
    args.record.category === "spam" ||
    args.record.category === "phishing"
  ) {
    return {
      html: blocked.html,
      hasRemoteImages: true,
      remoteImagesShown: false,
      remoteImagesDecision: { decision: "block", source: "rule" },
    };
  }

  if (!args.deps.ai) {
    return {
      html: blocked.html,
      hasRemoteImages: true,
      remoteImagesShown: false,
      remoteImagesDecision: { decision: "block", source: "fallback" },
    };
  }

  try {
    const aiResult = await args.deps.ai.decideRemoteImages({
      record: args.record,
      textExcerpt: args.textExcerpt,
      remoteImages: blocked.remoteImages,
    });
    if (aiResult.allow) {
      const allowed = sanitize(true);
      return {
        html: allowed.html,
        hasRemoteImages: true,
        remoteImagesShown: true,
        remoteImagesDecision: { decision: "show", source: "ai", confidence: aiResult.confidence },
      };
    }
    return {
      html: blocked.html,
      hasRemoteImages: true,
      remoteImagesShown: false,
      remoteImagesDecision: { decision: "block", source: "ai", confidence: aiResult.confidence },
    };
  } catch (err) {
    args.deps.logger.warn("remote_images_decision_failed", {
      id: args.record.id,
      error: String(err),
    });
    return {
      html: blocked.html,
      hasRemoteImages: true,
      remoteImagesShown: false,
      remoteImagesDecision: { decision: "block", source: "fallback" },
    };
  }
}

function makeSendDeps(deps: V1ApiDeps) {
  return {
    mailer: deps.mailer,
    store: deps.store,
    mailbox: deps.mailbox,
    drafts: deps.drafts,
    attachments: deps.attachments,
    archive: deps.archive,
    rawStorage: deps.raw,
    sender: deps.sender,
    maxAttachBytes: deps.maxAttachBytes,
    logger: deps.logger,
    now: deps.now,
    newId: deps.newId,
  };
}

async function resolveDraftAttachments(
  ids: readonly string[],
  deps: V1ApiDeps,
): Promise<DraftAttachment[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const found = await deps.attachments.getMany(unique);
  if (found.length !== unique.length) {
    throw new ApiError(404, "NOT_FOUND", "部分附件不存在或已过期，请重新上传");
  }
  const totalSize = found.reduce((acc, a) => acc + a.size, 0);
  if (totalSize > deps.maxAttachBytes) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "所有附件总大小超过单封邮件上限");
  }
  return found.map(toPublicAttachment);
}

function scheduleRawDelete(deps: V1ApiDeps, keys: string[]): void {
  if (!keys.length || !deps.raw.delete) return;
  const task = deps.raw.delete(keys).catch((err) => {
    deps.logger.warn("v1_raw_delete_failed", { count: keys.length, error: String(err) });
  });
  if (deps.waitUntil) deps.waitUntil(task);
}

function scheduleAttachmentCleanup(deps: V1ApiDeps, attachmentIds: string[]): void {
  if (!attachmentIds.length) return;
  const task = deps.attachments
    .deleteMany(attachmentIds)
    .then((r2Keys) => {
      if (r2Keys.length && deps.raw.delete) return deps.raw.delete(r2Keys);
      return undefined;
    })
    .catch((err) => {
      deps.logger.warn("v1_attachment_cleanup_failed", { error: String(err) });
    });
  if (deps.waitUntil) deps.waitUntil(task);
}

async function upsertSenderRuleWithRetry(args: {
  policy: PolicyApiDeps;
  fromAddress: string;
  subject: string;
  action: "forward" | "inbox" | "quarantine";
  matchType: "address" | "domain";
  note?: string;
  updatedBy: string;
  deps: V1ApiDeps;
}): Promise<SenderRule> {
  const matchValue =
    args.matchType === "domain" ? domainOf(args.fromAddress) : args.fromAddress.toLowerCase();
  const ruleAction: SenderRule["action"] = args.action === "forward" ? "trust" : args.action;

  for (let attempt = 0; attempt < 3; attempt++) {
    const resolved = await resolve(args.policy.store, "rules", args.policy.env, args.deps.logger);
    const existingIdx = resolved.data.senderRules.findIndex(
      (r) => r.match === args.matchType && r.value.toLowerCase() === matchValue,
    );
    const ruleId =
      existingIdx >= 0
        ? (resolved.data.senderRules[existingIdx]?.id ?? args.deps.newId().slice(0, 12))
        : args.deps.newId().replace(/-/g, "").slice(0, 12);
    const nextRule: SenderRule = {
      id: ruleId,
      enabled: true,
      match: args.matchType,
      value: matchValue,
      action: ruleAction,
      note: args.note ?? `从邮件详情添加 (${args.subject.slice(0, 30)})`,
    };
    const nextSenderRules = [...resolved.data.senderRules];
    if (existingIdx >= 0) nextSenderRules[existingIdx] = nextRule;
    else nextSenderRules.unshift(nextRule);

    // 与看板保存走同一份 RulesSchema 校验：写入不合规的规则会让下一次 resolve() 整体回退到默认规则
    const parsed = RulesSchema.safeParse({ ...resolved.data, senderRules: nextSenderRules });
    if (!parsed.success) {
      throw new ApiError(422, "VALIDATION_ERROR", "无法为该发件人创建规则", {
        reason: "SENDER_RULE_INVALID",
        issues: issuesOf(parsed.error),
      });
    }

    const saved = await args.policy.store.put(
      "rules",
      parsed.data,
      { updatedBy: args.updatedBy, updatedAt: args.deps.now().toISOString() },
      resolved.meta?.updatedAt ?? null,
    );
    if (saved) return nextRule;
  }

  throw new ApiError(409, "CONFLICT", "规则配置正在被并发修改，请稍后重试");
}

async function withIdempotency(
  request: Request,
  bodyBytes: Uint8Array,
  tokenId: string,
  scope: string,
  deps: V1ApiDeps,
  fn: () => Promise<{ status: number; data: unknown }>,
): Promise<Response> {
  const key = request.headers.get("idempotency-key")?.trim();
  if (!key) {
    const result = await fn();
    return apiJson(result.data, result.status);
  }
  if (key.length > 128) {
    throw new ApiError(400, "BAD_REQUEST", "Idempotency-Key 长度不能超过 128");
  }

  const requestHash = await sha256Base64Url(bodyBytes);
  const acquired = await deps.idempotency.acquire({
    tokenId,
    scope,
    key,
    requestHash,
    now: deps.now(),
  });

  if (acquired.kind === "payload_mismatch") {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "该 Idempotency-Key 已绑定不同的请求内容，请更换新的幂等键",
      { reason: "IDEMPOTENCY_PAYLOAD_MISMATCH" },
    );
  }
  if (acquired.kind === "in_progress") {
    throw new ApiError(409, "CONFLICT", "相同 Idempotency-Key 的发信请求正在处理中，请勿并发重发", {
      reason: "IDEMPOTENCY_IN_PROGRESS",
    });
  }
  if (acquired.kind === "replay") {
    return new Response(acquired.responseJson, {
      status: acquired.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Idempotency-Replayed": "true",
        ...apiHeaders(),
      },
    });
  }

  let result: { status: number; data: unknown };
  try {
    result = await fn();
  } catch (err) {
    await deps.idempotency.release(tokenId, scope, key).catch(() => undefined);
    throw err;
  }

  const serialized = JSON.stringify(result.data);
  // 操作已成功（邮件可能已发出）：记录失败也要返回成功结果，不能让客户端误以为需要重试。
  // 未完成的键会保持 in_progress 直到过期，期间重试得到 409 而不是重复发信。
  await deps.idempotency
    .complete({
      tokenId,
      scope,
      key,
      status: result.status,
      responseJson: serialized,
    })
    .catch((err: unknown) => {
      deps.logger.error("idempotency_complete_failed", { scope, error: String(err) });
    });

  return new Response(serialized, {
    status: result.status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...apiHeaders(),
    },
  });
}

async function handleAttachmentUpload(
  request: Request,
  bodyBytes: Uint8Array,
  deps: V1ApiDeps,
): Promise<DraftAttachment> {
  if (!bodyBytes.byteLength) {
    throw new ApiError(400, "BAD_REQUEST", "附件内容不能为空");
  }

  const contentType = request.headers.get("content-type") ?? "";
  let filename = "attachment";
  let mimeType = "application/octet-stream";
  let bytes: Uint8Array;

  if (contentType.toLowerCase().startsWith("multipart/form-data")) {
    const formReq = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: bodyBytes,
    });
    const form = await formReq.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new ApiError(400, "BAD_REQUEST", "multipart/form-data 必须包含 file 字段");
    }
    if (file.size > deps.maxAttachBytes) {
      throw new ApiError(413, "PAYLOAD_TOO_LARGE", "附件大小超过限制");
    }
    filename = safeDecodeFilename(file.name, "attachment");
    mimeType = file.type || "application/octet-stream";
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    if (bodyBytes.byteLength > deps.maxAttachBytes) {
      throw new ApiError(413, "PAYLOAD_TOO_LARGE", "附件大小超过限制");
    }
    filename = safeDecodeFilename(request.headers.get("x-filename"), "attachment");
    mimeType = contentType.split(";")[0]?.trim() || "application/octet-stream";
    bytes = bodyBytes;
  }

  if (!bytes.byteLength) {
    throw new ApiError(400, "BAD_REQUEST", "附件内容不能为空");
  }

  const id = deps.newId();
  const r2Key = `draft-attachments/${id}`;
  const createdAt = deps.now().toISOString();

  await deps.raw.put(r2Key, bytes, { filename, mimeType });
  await deps.attachments.create({
    id,
    filename,
    mimeType,
    size: bytes.byteLength,
    r2Key,
    createdAt,
  });

  return {
    id,
    filename,
    mimeType,
    size: bytes.byteLength,
  };
}
