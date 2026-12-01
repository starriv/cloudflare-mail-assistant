import { singleLine } from "../lib/text";

export function cleanShort(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = singleLine(v);
  return s && s.length <= max ? s : undefined;
}

export function cleanVerificationCode(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return /^[A-Za-z0-9-]{4,12}$/.test(s) ? s : undefined;
}

export const VERIFICATION_CODE_PATTERN = "^[A-Za-z0-9-]{4,12}$";
