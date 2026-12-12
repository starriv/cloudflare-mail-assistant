import type { Classification, ClassifierStep, ClassifierTrace } from "../../domain/types";
import type { Classifier } from "../../ports";
import type { ClassifyInput } from "../input";
import { errorMessage } from "../runtime";
import { type EscalationPolicy, escalationReason } from "./escalation";
import { mergeClassifications } from "./merge";

export class TieredClassifier implements Classifier {
  readonly name: string;

  constructor(
    private readonly extractor: Classifier,
    private readonly reviewer: Classifier,
    private readonly policy: EscalationPolicy,
  ) {
    this.name = `tiered(${extractor.name}>${reviewer.name})`;
  }

  async classify(input: ClassifyInput): Promise<Classification> {
    const steps: ClassifierStep[] = [];

    let first: Classification;
    try {
      first = enforceFollowUp(await this.extractor.classify(input));
      steps.push(okStep(this.extractor.name, first));
    } catch (err) {
      steps.push(failStep(this.extractor.name, err));
      const second = await this.runReviewer(input, steps);
      return withTrace(second, {
        resolvedBy: this.reviewer.name,
        escalation: `${this.extractor.name} 失败`,
        steps,
      });
    }

    const reason = escalationReason(first, this.policy);
    if (!reason) {
      return withTrace(first, { resolvedBy: this.extractor.name, escalation: null, steps });
    }

    try {
      const second = await this.runReviewer(input, steps);
      return withTrace(mergeClassifications(first, second), {
        resolvedBy: `${this.extractor.name}+${this.reviewer.name}`,
        escalation: reason,
        steps,
      });
    } catch {
      return withTrace(first, { resolvedBy: this.extractor.name, escalation: reason, steps });
    }
  }

  private async runReviewer(
    input: ClassifyInput,
    steps: ClassifierStep[],
  ): Promise<Classification> {
    try {
      const c = enforceFollowUp(await this.reviewer.classify(input));
      steps.push(okStep(this.reviewer.name, c));
      return c;
    } catch (err) {
      steps.push(failStep(this.reviewer.name, err));
      throw err;
    }
  }
}

function enforceFollowUp(c: Classification): Classification {
  return c.category === "verification" ? { ...c, needsFollowUp: false } : c;
}

function okStep(classifier: string, c: Classification): ClassifierStep {
  return { classifier, ok: true, category: c.category, confidence: c.confidence };
}

function failStep(classifier: string, err: unknown): ClassifierStep {
  return { classifier, ok: false, error: errorMessage(err).slice(0, 200) };
}

function withTrace(c: Classification, trace: ClassifierTrace): Classification {
  return { ...c, trace };
}
