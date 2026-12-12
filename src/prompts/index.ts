import assistantPolishSystemTemplate from "../../prompts/assistant/polish-system.txt";
import assistantPolishUserTemplate from "../../prompts/assistant/polish-user.txt";
import assistantReplySystemTemplate from "../../prompts/assistant/reply-system.txt";
import assistantReplyUserTemplate from "../../prompts/assistant/reply-user.txt";
import attachmentTemplate from "../../prompts/classify/attachment.txt";
import attachmentsTemplate from "../../prompts/classify/attachments.txt";
import clairicFieldAmountTemplate from "../../prompts/classify/clairic-fields/amount.txt";
import clairicFieldCategoryTemplate from "../../prompts/classify/clairic-fields/category.txt";
import clairicFieldDeadlineTemplate from "../../prompts/classify/clairic-fields/deadline.txt";
import clairicFieldImportanceTemplate from "../../prompts/classify/clairic-fields/importance.txt";
import clairicFieldNeedsFollowUpTemplate from "../../prompts/classify/clairic-fields/needs-follow-up.txt";
import clairicFieldSummaryTemplate from "../../prompts/classify/clairic-fields/summary.txt";
import clairicFieldTrackingNumberTemplate from "../../prompts/classify/clairic-fields/tracking-number.txt";
import clairicFieldVerificationCodeTemplate from "../../prompts/classify/clairic-fields/verification-code.txt";
import clairicStateTemplate from "../../prompts/classify/clairic-state.txt";
import contentTemplate from "../../prompts/classify/content.txt";
import documentsTemplate from "../../prompts/classify/documents.txt";
import llmSystemTemplate from "../../prompts/classify/llm-system.txt";
import llmUserTemplate from "../../prompts/classify/llm-user.txt";
import glanceKeyInfoTemplate from "../../prompts/glance/key-info.txt";
import glanceRangeTemplate from "../../prompts/glance/range.txt";
import glanceSystemTemplate from "../../prompts/glance/system.txt";
import glanceUserTemplate from "../../prompts/glance/user.txt";
import draftJsonRulePartial from "../../prompts/partials/draft-json-rule.txt";
import imageDimensionsPartial from "../../prompts/partials/image-dimensions.txt";
import mailAuthPartial from "../../prompts/partials/mail-auth.txt";
import senderTemplate from "../../prompts/partials/sender.txt";
import remoteImagesInstructionsTemplate from "../../prompts/remote-images/instructions.txt";
import remoteImagesStateTemplate from "../../prompts/remote-images/state.txt";
import type { KeyInfo } from "../domain/types";
import { PromptTemplateError, renderTemplate, type TemplateRecord } from "./engine";
import { glanceLine, neutralizePromptText, promptLine } from "./sanitize";

export { PromptTemplateError, renderTemplate } from "./engine";

const PARTIALS: Record<string, string> = {
  "mail-auth": mailAuthPartial.trimEnd(),
  "draft-json-rule": draftJsonRulePartial.trimEnd(),
  "image-dimensions": imageDimensionsPartial.trimEnd(),
};

export function renderSender(name: string | null, address: string): string {
  const displayName = promptLine(name ?? "", 120);
  return neutralizePromptText(
    renderTemplate(senderTemplate.trimEnd(), {
      hasName: Boolean(displayName),
      name: displayName,
      address: promptLine(address, 254),
    }),
  );
}

export interface RemoteImageSampleVars {
  host: string;
  path: string;
  width: number | null;
  height: number | null;
  alt: string;
  hasQuery: boolean;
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
  if (!Array.isArray(vars.images)) throw new PromptTemplateError("远程图片必须是数组");
  const images = vars.images.map(({ width, height, ...image }: RemoteImageSampleVars) => ({
    ...image,
    noQuery: !image.hasQuery,
    missingAlt: !image.alt,
    width: width === null ? 0 : width,
    height: height === null ? 0 : height,
    both: width !== null && height !== null,
    neither: width === null && height === null,
    widthOnly: width !== null && height === null,
    heightOnly: width === null && height !== null,
  }));
  return renderTemplate(
    remoteImagesStateTemplate.trimEnd(),
    { ...vars, images },
    PARTIALS,
  ).trimEnd();
}

export function renderRemoteImagesInstructions(): string {
  return renderTemplate(remoteImagesInstructionsTemplate.trimEnd(), {}, PARTIALS).trimEnd();
}

export interface GlanceExistingTodoPromptVar {
  fingerprint: string;
  status: string;
  title: string;
  refs: readonly number[];
}

export interface GlanceMessagePromptVar {
  index: number;
  threadRef: number;
  action: string;
  category: string;
  importance: string;
  receivedAt: string;
  sender: string;
  subject: string;
  content: string;
  keyInfo: KeyInfo;
}

export interface GlanceUserVars {
  now: string;
  timezone: string;
  windowHours: number;
  windowStart: string;
  windowEnd: string;
  messageCount: number;
  focusCount: number;
  normalCount: number;
  existingTodos: readonly GlanceExistingTodoPromptVar[];
  messages: readonly GlanceMessagePromptVar[];
}

export function renderGlanceSystem(): string {
  return renderTemplate(glanceSystemTemplate.trimEnd(), {}, PARTIALS).trimEnd();
}

export function renderGlanceUser(vars: GlanceUserVars): string {
  const { windowHours, messages, existingTodos, ...rest } = vars;
  const inDays = windowHours >= 48 && windowHours % 24 === 0;
  const windowRange = renderTemplate(glanceRangeTemplate.trimEnd(), {
    duration: inDays ? windowHours / 24 : windowHours,
    inDays,
    inHours: !inDays,
  });
  if (!Array.isArray(vars.messages) || !Array.isArray(vars.existingTodos)) {
    throw new PromptTemplateError("AI 速览需要邮件和待办列表");
  }
  return renderTemplate(
    glanceUserTemplate.trimEnd(),
    {
      ...rest,
      windowRange,
      existingTodos: existingTodos.map((t) => ({
        ...t,
        refs: t.refs.map((index, i) => ({ index, separator: i > 0 })),
        fingerprint: glanceLine(t.fingerprint, 120),
        title: glanceLine(t.title, 80),
      })),
      messages: messages.map(({ keyInfo, ...m }) => ({
        ...m,
        showContent: m.category !== "verification",
        noSubject: !m.subject,
        noContent: !m.content,
        sender: glanceLine(m.sender, 100),
        subject: glanceLine(m.subject, 140),
        content: glanceLine(m.content, 200),
        keyInfoText: renderGlanceKeyInfo(keyInfo),
      })),
    },
    PARTIALS,
  ).trimEnd();
}

function renderGlanceKeyInfo(info: KeyInfo): string {
  if (!info || typeof info !== "object") throw new PromptTemplateError("速览邮件缺少关键信息");
  const {
    verificationCode: code = "",
    amount = "",
    deadline = "",
    trackingNumber: tracking = "",
  } = info;
  return glanceLine(
    renderTemplate(glanceKeyInfoTemplate.trimEnd(), {
      code,
      amount,
      deadline,
      tracking,
      hasCode: Boolean(code),
      hasAmount: Boolean(amount),
      hasDeadline: Boolean(deadline),
      hasTracking: Boolean(tracking),
      empty: !code && !amount && !deadline && !tracking,
    }),
    160,
  );
}

export function renderAttachment(vars: { filename: string; text: string }): string {
  return renderTemplate(attachmentTemplate.trimEnd(), vars);
}

export function renderAttachments(
  files: readonly { filename: string; mimeType: string; sizeKb: number; separator: boolean }[],
): string {
  return renderTemplate(attachmentsTemplate.trimEnd(), { files, empty: files.length === 0 });
}

export function renderDocuments(blocks: readonly string[]): string {
  return renderTemplate(documentsTemplate.trimEnd(), {
    documents: blocks.map((text, i) => ({ text, separator: i > 0 })),
  });
}

export function renderMailContent(body: string, documents: string): string {
  return renderTemplate(contentTemplate.trimEnd(), {
    body,
    documents,
    empty: !body && !documents,
    hasBoth: Boolean(body && documents),
  });
}

export interface ClassifyCategoryPromptVar extends TemplateRecord {
  name: string;
  description: string;
}

export interface ClassifyGuidanceLineVar extends TemplateRecord {
  line: string;
}

export interface ClassifyLlmSystemVars {
  categories: readonly ClassifyCategoryPromptVar[];
  hasGuidance: boolean;
  guidanceLines: readonly ClassifyGuidanceLineVar[];
}

export interface ClassifyLlmUserVars extends ClassifyClairicStateVars {
  allowlisted: boolean;
}

export function renderClassifyLlmSystem(vars: ClassifyLlmSystemVars): string {
  return renderTemplate(llmSystemTemplate.trimEnd(), { ...vars }, PARTIALS).trimEnd();
}

export function renderClassifyLlmUser(vars: ClassifyLlmUserVars): string {
  return renderTemplate(
    llmUserTemplate.trimEnd(),
    { ...vars, notBulk: !vars.bulk, notAllowlisted: !vars.allowlisted },
    PARTIALS,
  ).trimEnd();
}

export interface ClassifyClairicStateVars {
  spf: string;
  dkim: string;
  dmarc: string;
  bulk: boolean;
  allowlistSpoofSuspected: boolean;
  hasDetectedOtp: boolean;
  detectedOtp: string;
  sender: string;
  subject: string;
  date: string;
  attachments: string;
  content: string;
}

export function renderClassifyClairicState(vars: ClassifyClairicStateVars): string {
  return renderTemplate(
    clairicStateTemplate.trimEnd(),
    { ...vars, notBulk: !vars.bulk },
    PARTIALS,
  ).trimEnd();
}

export interface ClairicFieldInstructionsVars {
  categories: readonly ClassifyCategoryPromptVar[];
  hasGuidance: boolean;
  guidance: string;
}

export interface ClairicFieldInstructions {
  category: string;
  importance: string;
  needsFollowUp: string;
  summary: string;
  amount: string;
  deadline: string;
  verificationCode: string;
  trackingNumber: string;
}

export function renderClairicFieldInstructions(
  vars: ClairicFieldInstructionsVars,
): ClairicFieldInstructions {
  const flatVars = { ...vars };
  return {
    category: renderTemplate(clairicFieldCategoryTemplate.trimEnd(), flatVars, PARTIALS).trimEnd(),
    importance: renderTemplate(
      clairicFieldImportanceTemplate.trimEnd(),
      flatVars,
      PARTIALS,
    ).trimEnd(),
    needsFollowUp: renderTemplate(
      clairicFieldNeedsFollowUpTemplate.trimEnd(),
      {},
      PARTIALS,
    ).trimEnd(),
    summary: renderTemplate(clairicFieldSummaryTemplate.trimEnd(), {}, PARTIALS).trimEnd(),
    amount: renderTemplate(clairicFieldAmountTemplate.trimEnd(), {}, PARTIALS).trimEnd(),
    deadline: renderTemplate(clairicFieldDeadlineTemplate.trimEnd(), {}, PARTIALS).trimEnd(),
    verificationCode: renderTemplate(
      clairicFieldVerificationCodeTemplate.trimEnd(),
      {},
      PARTIALS,
    ).trimEnd(),
    trackingNumber: renderTemplate(
      clairicFieldTrackingNumberTemplate.trimEnd(),
      {},
      PARTIALS,
    ).trimEnd(),
  };
}

export interface AssistantReplySystemVars {
  hasTone: boolean;
  tone: string;
  hasLanguage: boolean;
  language: string;
  useDefaultLanguage: boolean;
}

export interface AssistantReplyUserVars {
  sender: string;
  subject: string;
  body: string;
  instruction: string;
}

export interface AssistantPolishSystemVars {
  hasTone: boolean;
  tone: string;
  hasLanguage: boolean;
  language: string;
}

export interface AssistantPolishUserVars {
  subject: string;
  body: string;
  instruction: string;
}

export function renderAssistantReplySystem(vars: AssistantReplySystemVars): string {
  return renderTemplate(assistantReplySystemTemplate.trimEnd(), { ...vars }, PARTIALS).trimEnd();
}

export function renderAssistantReplyUser(vars: AssistantReplyUserVars): string {
  return renderTemplate(assistantReplyUserTemplate.trimEnd(), { ...vars }, PARTIALS).trimEnd();
}

export function renderAssistantPolishSystem(vars: AssistantPolishSystemVars): string {
  return renderTemplate(assistantPolishSystemTemplate.trimEnd(), { ...vars }, PARTIALS).trimEnd();
}

export function renderAssistantPolishUser(vars: AssistantPolishUserVars): string {
  return renderTemplate(assistantPolishUserTemplate.trimEnd(), { ...vars }, PARTIALS).trimEnd();
}

export const PROMPT_TEMPLATES = {
  partials: PARTIALS,
  sender: senderTemplate,
  attachment: attachmentTemplate,
  attachments: attachmentsTemplate,
  content: contentTemplate,
  documents: documentsTemplate,
  glanceRange: glanceRangeTemplate,
  glanceKeyInfo: glanceKeyInfoTemplate,
  remoteImagesState: remoteImagesStateTemplate,
  remoteImagesInstructions: remoteImagesInstructionsTemplate,
  glanceSystem: glanceSystemTemplate,
  glanceUser: glanceUserTemplate,
  llmSystem: llmSystemTemplate,
  llmUser: llmUserTemplate,
  clairicState: clairicStateTemplate,
  clairicFields: {
    category: clairicFieldCategoryTemplate,
    importance: clairicFieldImportanceTemplate,
    needsFollowUp: clairicFieldNeedsFollowUpTemplate,
    summary: clairicFieldSummaryTemplate,
    amount: clairicFieldAmountTemplate,
    deadline: clairicFieldDeadlineTemplate,
    verificationCode: clairicFieldVerificationCodeTemplate,
    trackingNumber: clairicFieldTrackingNumberTemplate,
  },
  assistantReplySystem: assistantReplySystemTemplate,
  assistantReplyUser: assistantReplyUserTemplate,
  assistantPolishSystem: assistantPolishSystemTemplate,
  assistantPolishUser: assistantPolishUserTemplate,
} as const;
