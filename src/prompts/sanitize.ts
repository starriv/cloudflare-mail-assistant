import { singleLine, truncate } from "../lib/text";
import { PromptTemplateError } from "./engine";

// 外部文本不能伪造模板的分节标签，包括带属性、空白、大小写变体的写法。
const BOUNDARY =
  /<\s*(?:\/\s*)?(email|untrusted_email|user_instruction|draft|unread_emails|existing_todos|system|assistant|user)(?=[\s/>]|$)(?:[^<>]*>)?/gi;

export function neutralizePromptText(value: string): string {
  return value
    .replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu, "")
    .replace(BOUNDARY, (_, tag: string) =>
      tag.toLowerCase() === "email" ? "[email-tag]" : "[tag]",
    )
    .replace(/【\s*系统\s*检测\s*】/g, "[系统 检测]")
    .replaceAll("【", "[")
    .replaceAll("】", "]")
    .replace(/\[\s*附件内容\s*[：:]/g, "(附件内容：");
}

export function promptLine(value: string, limit: number): string {
  if (typeof value !== "string") throw new PromptTemplateError("模板文本必须是字符串");
  return truncate(neutralizePromptText(singleLine(value)), limit);
}

export function glanceLine(value: string, limit: number): string {
  return promptLine(value, limit)
    .replace(/\[\s*#\s*(\d+)\s*\]/g, "($1)")
    .replaceAll("|", "｜");
}
