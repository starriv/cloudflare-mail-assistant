import { renderClassifyLlmSystem, renderClassifyLlmUser } from "../../prompts";
import { type ClassifyInput, classifyPromptVars } from "../input";
import {
  type AiInstructions,
  categoryDescriptions,
  DEFAULT_INSTRUCTIONS,
  plainText,
} from "../instructions";

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

export function buildSystemPrompt(instr: AiInstructions = DEFAULT_INSTRUCTIONS): string {
  const guidanceLines = instr.guidance
    .split("\n")
    .map((l) => plainText(l))
    .filter(Boolean)
    .map((line) => ({ line }));

  return renderClassifyLlmSystem({
    categories: categoryDescriptions(instr),
    hasGuidance: guidanceLines.length > 0,
    guidanceLines,
  });
}

export function buildUserMessage(input: ClassifyInput, maxBodyChars: number): string {
  return renderClassifyLlmUser({
    ...classifyPromptVars(input, maxBodyChars),
    allowlisted: input.signals.allowlisted,
  });
}

export function buildMessages(
  input: ClassifyInput,
  maxBodyChars: number,
  instr: AiInstructions = DEFAULT_INSTRUCTIONS,
): ChatMessage[] {
  return [
    { role: "system", content: buildSystemPrompt(instr) },
    { role: "user", content: buildUserMessage(input, maxBodyChars) },
  ];
}
