import glanceSystemTemplate from "../../prompts/glance/system.txt";
import glanceUserTemplate from "../../prompts/glance/user.txt";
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

export interface GlanceExistingTodoPromptVar extends TemplateRecord {
  fingerprint: string;
  status: string;
  title: string;
  sourceIds: string;
}

export interface GlanceMessagePromptVar extends TemplateRecord {
  index: number;
  id: string;
  threadId: string;
  action: string;
  category: string;
  importance: string;
  receivedAt: string;
  sender: string;
  subject: string;
  summary: string;
  keyInfoText: string;
  excerpt: string;
}

export interface GlanceUserVars {
  now: string;
  timezone: string;
  windowRange: string;
  windowStart: string;
  windowEnd: string;
  messageCount: number;
  focusCount: number;
  normalCount: number;
  existingTodos: readonly GlanceExistingTodoPromptVar[];
  messages: readonly GlanceMessagePromptVar[];
}

export function renderGlanceSystem(): string {
  return renderTemplate(glanceSystemTemplate.trimEnd(), {}, PARTIALS);
}

export function renderGlanceUser(vars: GlanceUserVars): string {
  return renderTemplate(glanceUserTemplate.trimEnd(), { ...vars }, PARTIALS);
}

export const PROMPT_TEMPLATES = {
  partials: PARTIALS,
  remoteImagesState: remoteImagesStateTemplate,
  remoteImagesInstructions: remoteImagesInstructionsTemplate,
  glanceSystem: glanceSystemTemplate,
  glanceUser: glanceUserTemplate,
} as const;
