import type { Classification } from "../../domain/types";
import type { Classifier } from "../../ports";
import type { ClassifyInput } from "../input";
import type { AiInstructions } from "../instructions";
import { type AiRunner, callModel, type ModelCallOptions } from "../runtime";
import { buildClairicFields } from "./fields";
import { extractAnswers, toClassification } from "./response";
import { buildState } from "./state";

export class ClairicClassifier implements Classifier {
  readonly name = "clairic";

  constructor(
    private readonly ai: AiRunner,
    private readonly opts: ModelCallOptions & { instructions?: AiInstructions },
  ) {}

  async classify(input: ClassifyInput): Promise<Classification> {
    const res = await callModel(
      this.ai,
      this.opts,
      {
        state: buildState(input, this.opts.maxBodyChars),
        fields: buildClairicFields(this.opts.instructions),
        ...(input.referenceDate ? { reference_date: input.referenceDate } : {}),
      },
      input.requestId,
    );
    return toClassification(extractAnswers(res), input);
  }
}
