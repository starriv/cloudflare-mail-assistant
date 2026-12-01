import type { ClassifyInput } from "../classify/input";
import type { Config } from "../config";
import type { Classification, Decision, ParsedMail, Signals } from "../domain/types";
import { errorFields, type Logger } from "../lib/logger";
import { computeSignals } from "../mail/signals";
import type { Rules } from "../policy/schema";
import type { Classifier } from "../ports";
import { aiDecision, fallbackDecision, ruleDecision } from "./decide";

export interface EvaluateContext {
  config: Pick<Config, "trustedAuthservSuffix" | "timezone">;
  rules: Rules;
  classifier: Classifier;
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

  try {
    const classification = await ctx.classifier.classify(
      toClassifyInput(mail, signals, ctx.requestId, isoDateIn(ctx.receivedAt, ctx.config.timezone)),
    );
    ctx.logger.info("classified", {
      category: classification.category,
      importance: classification.importance,
      confidence: classification.confidence,
      resolvedBy: classification.trace?.resolvedBy ?? ctx.classifier.name,
      escalation: classification.trace?.escalation ?? null,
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
      decision: fallbackDecision("AI 分类不可用"),
      classifyError: err instanceof Error ? err.message : String(err),
    };
  }
}

function toClassifyInput(
  mail: ParsedMail,
  signals: Signals,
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
    attachments: mail.attachments,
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
