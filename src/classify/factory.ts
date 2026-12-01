import type { ClassifierMode } from "../policy/schema";
import type { Classifier } from "../ports";
import { ClairicClassifier } from "./clairic/classifier";
import type { AiInstructions } from "./instructions";
import { LlmClassifier } from "./llm/classifier";
import type { AiRunner, GatewaySettings } from "./runtime";
import { TieredClassifier } from "./tiered/classifier";
import type { EscalationPolicy } from "./tiered/escalation";

export { CLASSIFIER_MODES, type ClassifierMode } from "../policy/schema";

const CLAIRIC_TIMEOUT_MS = 30_000;

export interface ClassifierSettings {
  mode: ClassifierMode;
  llmModel: string;
  clairicModel: string;
  escalation: EscalationPolicy;
  instructions: AiInstructions;
  maxBodyChars: number;
  clairicMaxBodyChars: number;
  gateway: GatewaySettings | null;
}

export function createClassifier(ai: AiRunner, s: ClassifierSettings): Classifier {
  const common = {
    maxBodyChars: s.maxBodyChars,
    gateway: s.gateway,
    instructions: s.instructions,
  };
  const llm = () => new LlmClassifier(ai, { ...common, model: s.llmModel });
  const clairic = () =>
    new ClairicClassifier(ai, {
      ...common,
      model: s.clairicModel,
      maxBodyChars: s.clairicMaxBodyChars,
      timeoutMs: CLAIRIC_TIMEOUT_MS,
    });

  switch (s.mode) {
    case "llm":
      return llm();
    case "clairic":
      return clairic();
    case "tiered":
      return new TieredClassifier(clairic(), llm(), s.escalation);
  }
}
