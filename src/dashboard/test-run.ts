import type { Config } from "../config";
import type { Logger } from "../lib/logger";
import { parseMail } from "../mail/parse";
import { evaluate } from "../pipeline/evaluate";
import type { Rules } from "../policy/schema";
import type { Classifier, DocumentExtractor } from "../ports";
import type { TestRunResponse } from "./contract";
import { pathOf } from "./dto";
import type { DashboardRepository } from "./repository";

export type RawArchiveEntry = Uint8Array | { raw: Uint8Array; envelopeFrom?: string | undefined };

export interface TestRunDeps {
  repo: Pick<DashboardRepository, "get">;
  readRaw: (key: string) => Promise<RawArchiveEntry | null>;
  makeClassifier: (rules: Rules) => Promise<Classifier>;
  makeExtractor?: () => Promise<DocumentExtractor>;
  config: Pick<Config, "trustedAuthservSuffix" | "timezone">;
  logger: Logger;
  now: () => Date;
}

export class TestRunError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function runTest(
  messageId: string,
  rules: Rules,
  deps: TestRunDeps,
): Promise<TestRunResponse> {
  const record = await deps.repo.get(messageId);
  if (!record) throw new TestRunError("记录不存在或已过期清理", 404);
  if (!record.rawKey) throw new TestRunError("没有原文，无法试跑", 422);
  const archived = await deps.readRaw(record.rawKey);
  if (!archived) throw new TestRunError("原文已过期，无法试跑", 422);
  const raw = archived instanceof Uint8Array ? archived : archived.raw;
  const metaEnvelopeFrom =
    archived instanceof Uint8Array ? undefined : archived.envelopeFrom?.trim().toLowerCase();

  const started = deps.now().getTime();
  const mail = await parseMail(raw);
  const envelopeFrom = metaEnvelopeFrom || mail.returnPath || record.fromAddress;
  const [classifier, extractor] = await Promise.all([
    deps.makeClassifier(rules),
    deps.makeExtractor ? deps.makeExtractor() : Promise.resolve(undefined),
  ]);
  const result = await evaluate(mail, envelopeFrom, {
    config: deps.config,
    rules,
    classifier,
    ...(extractor ? { extractor } : {}),
    requestId: `test-${record.id}`,
    receivedAt: new Date(record.receivedAt),
    logger: deps.logger.child({ testRun: record.id }),
  });
  const c = result.classification;

  return {
    message: {
      id: record.id,
      subject: record.subject,
      fromAddress: record.fromAddress,
      receivedAt: record.receivedAt,
    },
    before: {
      action: record.action === "sent" ? "forward" : record.action,
      reason: record.decisionReason,
      category: record.category,
      confidence: record.confidence,
      path: pathOf(record),
    },
    after: {
      action: result.decision.action,
      reason: result.decision.reason,
      source: result.decision.source,
      category: c?.category ?? null,
      importance: c?.importance ?? null,
      confidence: c?.confidence ?? null,
      summary: c?.summary ?? null,
      path: c?.trace?.resolvedBy ?? result.decision.source,
      senderRule: result.signals.senderRule,
      trace: c?.trace ?? null,
      error: result.classifyError,
    },
    durationMs: deps.now().getTime() - started,
  };
}
