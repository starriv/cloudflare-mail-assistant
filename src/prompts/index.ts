import mailAuthPartial from "../../prompts/partials/mail-auth.txt";
import remoteImagesInstructionsTemplate from "../../prompts/remote-images/instructions.txt";
import remoteImagesStateTemplate from "../../prompts/remote-images/state.txt";
import { renderTemplate, type TemplateRecord } from "./engine";

export { PromptTemplateError, renderTemplate } from "./engine";

const PARTIALS: Record<string, string> = {
  "mail-auth": mailAuthPartial.trimEnd(),
};

export interface RemoteImageSampleVars extends TemplateRecord {
  host: string;
  path: string;
  dimensions: string;
  alt: string;
  hasQuery: string;
  count: number;
}

export interface RemoteImagesStateVars {
  spf: string;
  dkim: string;
  dmarc: string;
  action: string;
  decisionSource: string;
  category: string;
  importance: string;
  sender: string;
  subject: string;
  summary: string;
  totalImages: number;
  trackingPixelCount: number;
  contentImageCount: number;
  images: readonly RemoteImageSampleVars[];
  bodyExcerpt: string;
}

export function renderRemoteImagesState(vars: RemoteImagesStateVars): string {
  return renderTemplate(remoteImagesStateTemplate.trimEnd(), { ...vars }, PARTIALS);
}

export function renderRemoteImagesInstructions(): string {
  return renderTemplate(remoteImagesInstructionsTemplate.trimEnd(), {}, PARTIALS);
}

export const PROMPT_TEMPLATES = {
  partials: PARTIALS,
  remoteImagesState: remoteImagesStateTemplate,
  remoteImagesInstructions: remoteImagesInstructionsTemplate,
} as const;
