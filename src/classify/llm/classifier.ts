import type { Classification } from "../../domain/types";
import type { Classifier } from "../../ports";
import type { ClassifyInput } from "../input";
import type { AiInstructions } from "../instructions";
import { type AiRunner, ClassificationError, callModel, type ModelCallOptions } from "../runtime";
import { buildMessages } from "./prompt";
import { CLASSIFICATION_JSON_SCHEMA, ClassificationSchema } from "./schema";

export class LlmClassifier implements Classifier {
  readonly name = "llm";

  constructor(
    private readonly ai: AiRunner,
    private readonly opts: ModelCallOptions & { instructions?: AiInstructions },
  ) {}

  async classify(input: ClassifyInput): Promise<Classification> {
    const res = await callModel(
      this.ai,
      this.opts,
      {
        messages: buildMessages(input, this.opts.maxBodyChars, this.opts.instructions),
        response_format: { type: "json_schema", json_schema: CLASSIFICATION_JSON_SCHEMA },
        max_tokens: 800,
        temperature: 0.1,
      },
      input.requestId,
    );
    return parseClassification(extractPayload(res));
  }
}

export function parseClassification(payload: unknown): Classification {
  const result = ClassificationSchema.safeParse(payload);
  if (!result.success) {
    throw new ClassificationError(`模型输出不符合结构：${result.error.issues[0]?.message ?? ""}`);
  }
  return result.data;
}

export function extractPayload(res: unknown): unknown {
  if (!res || typeof res !== "object" || !("response" in res)) {
    throw new ClassificationError("模型返回缺少 response 字段");
  }
  const r = (res as { response: unknown }).response;
  if (r && typeof r === "object") return r;
  if (typeof r !== "string") throw new ClassificationError("模型 response 类型异常");
  const start = r.indexOf("{");
  const end = r.lastIndexOf("}");
  if (start < 0 || end <= start) throw new ClassificationError("模型输出中没有 JSON");
  try {
    return JSON.parse(r.slice(start, end + 1));
  } catch {
    throw new ClassificationError("模型输出的 JSON 无法解析");
  }
}
