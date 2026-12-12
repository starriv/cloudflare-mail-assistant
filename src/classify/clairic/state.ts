import { renderClassifyClairicState } from "../../prompts";
import { type ClassifyInput, classifyPromptVars } from "../input";

export function buildState(input: ClassifyInput, maxBodyChars: number): string {
  return renderClassifyClairicState(classifyPromptVars(input, maxBodyChars));
}
