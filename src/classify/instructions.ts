import { CATEGORIES, type Category } from "../domain/types";
import { DEFAULT_CATEGORY_DESCRIPTIONS } from "../policy/defaults";
import type { Rules } from "../policy/schema";

export interface AiInstructions {
  categories: Record<Category, string>;
  guidance: string;
}

export const DEFAULT_INSTRUCTIONS: AiInstructions = {
  categories: DEFAULT_CATEGORY_DESCRIPTIONS,
  guidance: "",
};

export function instructionsFrom(rules: Pick<Rules, "categories" | "guidance">): AiInstructions {
  return {
    categories: Object.fromEntries(
      CATEGORIES.map((c) => [c, rules.categories[c].description]),
    ) as Record<Category, string>,
    guidance: rules.guidance.trim(),
  };
}

export function plainText(s: string): string {
  return s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
}

export function categoryDescriptions(instr: AiInstructions) {
  return CATEGORIES.map((name) => ({
    name,
    description: plainText(instr.categories[name]),
  }));
}
