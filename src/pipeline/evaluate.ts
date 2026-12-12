import type { ClassifyInput } from "../classify/input";
import type { Config } from "../config";
import type {
  Classification,
  ClassifierTrace,
  Decision,
  ExtractedAttachment,
  ParsedMail,
  Signals,
} from "../domain/types";
import { errorFields, type Logger } from "../lib/logger";
import { computeSignals } from "../mail/signals";
import type { Rules } from "../policy/schema";
import type { Classifier, DocumentExtractor } from "../ports";
import { aiDecision, fallbackDecision, ruleDecision } from "./decide";

export interface EvaluateContext {
  config: Pick<Config, "trustedAuthservSuffix" | "timezone">;
  rules: Rules;
  classifier: Classifier;
  extractor?: DocumentExtractor;
  requestId: string;
  receivedAt: Date;
  logger: Logger;
}

export interface Evaluation {
  signals: Signals;
  classification: Classification | null;
  decision: Decision;
  classifyError: string | null;
}

export async function evaluate(
  mail: ParsedMail,
  envelopeFrom: string,
  ctx: EvaluateContext,
): Promise<Evaluation> {
  const signals = computeSignals(mail, envelopeFrom, ctx.config, ctx.rules.senderRules);
  ctx.logger.info("signals", {
    senderDomain: signals.senderDomain,
    spf: signals.auth.spf,
    dkim: signals.auth.dkim,
    dmarc: signals.auth.dmarc,
    bulk: signals.bulk,
    allowlisted: signals.allowlisted,
    senderRule: signals.senderRule?.id ?? null,
  });

  const ruled = ruleDecision(signals);
  if (ruled) return { signals, classification: null, decision: ruled, classifyError: null };

  const extractedAttachments = await extractAttachments(mail, ctx);

  try {
    const classification = withTrace(
      await ctx.classifier.classify(
        toClassifyInput(
          mail,
          signals,
          extractedAttachments,
          ctx.requestId,
          isoDateIn(ctx.receivedAt, ctx.config.timezone),
        ),
      ),
      ctx.classifier.name,
    );
    ctx.logger.info("classified", {
      category: classification.category,
      importance: classification.importance,
      confidence: classification.confidence,
      resolvedBy: classification.trace.resolvedBy,
      escalation: classification.trace.escalation,
    });
    return {
      signals,
      classification,
      decision: aiDecision(classification, signals, ctx.rules, mail.otp),
      classifyError: null,
    };
  } catch (err) {
    ctx.logger.warn("classify_failed", errorFields(err));
    return {
      signals,
      classification: null,
      decision: fallbackDecision("AI 暂时不可用"),
      classifyError: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 单模型分类器不自带 trace；补一条单步 trace，让记录的处理路径是具体模型名而不是笼统的 "ai"。 */
function withTrace(
  c: Classification,
  classifier: string,
): Classification & { trace: ClassifierTrace } {
  if (c.category === "verification" && c.needsFollowUp !== false) {
    c = { ...c, needsFollowUp: false };
  }
  if (c.trace) return c as Classification & { trace: ClassifierTrace };
  return {
    ...c,
    trace: {
      resolvedBy: classifier,
      escalation: null,
      steps: [{ classifier, ok: true, category: c.category, confidence: c.confidence }],
    },
  };
}

async function extractAttachments(
  mail: ParsedMail,
  ctx: EvaluateContext,
): Promise<ExtractedAttachment[]> {
  if (!ctx.extractor || !mail.attachments.some((a) => a.content && a.content.byteLength > 0)) {
    return [];
  }
  try {
    const docs = await ctx.extractor.extract(mail.attachments, ctx.requestId);
    if (docs.length > 0) {
      ctx.logger.info("attachments_extracted", {
        count: docs.length,
        files: docs.map((d) => d.filename),
        chars: docs.reduce((sum, d) => sum + d.text.length, 0),
      });
    }
    return docs;
  } catch (err) {
    ctx.logger.warn("attachment_extract_failed", errorFields(err));
    return [];
  }
}

function toClassifyInput(
  mail: ParsedMail,
  signals: Signals,
  extractedAttachments: ExtractedAttachment[],
  requestId: string,
  referenceDate: string,
): ClassifyInput {
  return {
    requestId,
    referenceDate,
    fromAddress: signals.senderAddress,
    fromName: mail.from?.name ?? null,
    subject: mail.subject,
    date: mail.date,
    body: mail.text,
    attachments: mail.attachments.map(({ filename, mimeType, size }) => ({
      filename,
      mimeType,
      size,
    })),
    ...(extractedAttachments.length ? { extractedAttachments } : {}),
    signals,
    detectedOtp: mail.otp,
  };
}

export function isoDateIn(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
