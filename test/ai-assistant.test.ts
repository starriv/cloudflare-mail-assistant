import { describe, expect, it } from "vitest";
import { extractDraftResult, WorkersAiMailAssistant } from "../src/api/ai-assistant";
import type { AiRunner } from "../src/classify/runtime";
import type { MessageRecord } from "../src/domain/types";

function makeRecord(): MessageRecord {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    receivedAt: "2026-12-02T00:00:00.000Z",
    messageId: "<m1@example.com>",
    fromAddress: "alice@example.com",
    fromName: "Alice",
    toAddress: "assistant@starriv.net",
    subject: "Project Sync",
    category: "personal",
    importance: "normal",
    confidence: 0.9,
    summary: "Sync request",
    keyInfo: {},
    action: "forward",
    decisionSource: "ai",
    decisionReason: "personal",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    classifierTrace: null,
    senderRuleId: null,
    rawKey: null,
    digestedAt: null,
    direction: "inbound",
    threadId: "t1",
    inReplyTo: null,
    references: [],
    cc: [],
    bcc: [],
    replyTo: null,
    snippet: "Hello",
    hasAttachments: false,
    isRead: false,
    isStarred: false,
    archivedAt: null,
    snoozedUntil: null,
    updatedAt: "2026-12-02T00:00:00.000Z",
    deletedAt: null,
    syncSeq: 1,
  };
}

describe("WorkersAiMailAssistant & extractDraftResult", () => {
  it("handles pre-parsed object in response (Workers AI Llama 3.3 JSON behavior)", async () => {
    const ai: AiRunner = {
      async run() {
        return {
          response: {
            subject: "关于边缘邮件发送服务的测试说明",
            textBody: "您好，\n\n这是一封来自 Cloudflare 边缘节点的正式测试邮件。",
          },
        };
      },
    };
    const assistant = new WorkersAiMailAssistant(ai, "@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      id: "mail-assistant",
      collectLog: false,
    });

    const polished = await assistant.polishDraft({
      subject: "测试",
      textBody: "这是一封来自 Cloudflae 边缘的邮件发送测试",
      instruction: "改为更正式、专业的商务邮件语气",
    });

    expect(polished.subject).toBe("关于边缘邮件发送服务的测试说明");
    expect(polished.textBody).toContain("Cloudflare 边缘节点");
  });

  it("handles markdown-fenced JSON string and prose-wrapped JSON", () => {
    const fenced = extractDraftResult(
      {
        response: '```json\n{"subject":"Polished Subject","textBody":"Polished body."}\n```',
      },
      "Fallback",
    );
    expect(fenced).toEqual({ subject: "Polished Subject", textBody: "Polished body." });

    const embedded = extractDraftResult(
      {
        response: 'Here is the result:\n{"subject":"","textBody":"Body with fallback subject"}',
      },
      "Original Subject",
    );
    expect(embedded).toEqual({
      subject: "Original Subject",
      textBody: "Body with fallback subject",
    });
  });

  it("handles OpenAI chat.completion choices shape", () => {
    const res = extractDraftResult(
      {
        choices: [
          {
            message: {
              content: '{"subject":"Re: Sync","textBody":"Confirmed for Thursday 2pm."}',
            },
          },
        ],
      },
      "Re: Fallback",
    );
    expect(res).toEqual({
      subject: "Re: Sync",
      textBody: "Confirmed for Thursday 2pm.",
    });
  });

  it("falls back to plain text when model returns prose instead of JSON", () => {
    const res = extractDraftResult(
      { response: "Dear team,\n\nThanks for the update." },
      "Weekly Update",
    );
    expect(res).toEqual({
      subject: "Weekly Update",
      textBody: "Dear team,\n\nThanks for the update.",
    });
  });

  it("throws instead of returning empty body when model returns empty output", async () => {
    const ai: AiRunner = {
      async run() {
        return { response: "   " };
      },
    };
    const assistant = new WorkersAiMailAssistant(
      ai,
      "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      null,
    );
    await expect(
      assistant.generateReplyDraft({
        original: makeRecord(),
        originalBody: "Hello",
        instruction: "Reply politely",
      }),
    ).rejects.toThrow("AI 模型未返回有效的邮件内容");
  });
});
