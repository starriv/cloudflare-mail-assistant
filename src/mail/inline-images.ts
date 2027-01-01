import { toBase64 } from "../lib/base64";
import type { ParsedMailBody } from "./parse";

type ImagePart = Pick<ParsedMailBody["attachments"][number], "contentId" | "mimeType" | "content">;

// Limit the extra bytes in the HTML response, including repeated references to the same part.
const MAX_INLINE_BYTES = 2 * 1024 * 1024;

function rasterType(bytes: Uint8Array): string | null {
  const header = String.fromCharCode(...bytes.subarray(0, 12));
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (header.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (header.startsWith("GIF87a") || header.startsWith("GIF89a")) return "image/gif";
  if (header.startsWith("RIFF") && header.slice(8) === "WEBP") return "image/webp";
  return null;
}

function contentId(value: string): string {
  const id = value.trim();
  return id.startsWith("<") && id.endsWith(">") ? id.slice(1, -1) : id;
}

/** Only resolve references to bitmap parts of this message. MIME disposition can be absent. */
export function createInlineImageResolver(parts: readonly ImagePart[]) {
  const images = new Map<string, { prefix: string; bytes: Uint8Array; url?: string }>();
  for (const part of parts) {
    if (!part.contentId) continue;
    const id = contentId(part.contentId);
    const type = rasterType(part.content);
    if (!id || !type || type !== part.mimeType.toLowerCase().replace(/^image\/jpg$/, "image/jpeg"))
      continue;
    images.set(id, { prefix: `data:${type};base64,`, bytes: part.content });
  }

  let remaining = MAX_INLINE_BYTES;
  return (src: string): string | null => {
    if (!/^cid:/i.test(src) || !images.size) return null;
    let id: string;
    try {
      id = contentId(decodeURIComponent(src.slice(4)));
    } catch {
      return null;
    }
    const image = images.get(id);
    if (!image) return null;
    const size = image.prefix.length + 4 * Math.ceil(image.bytes.length / 3);
    if (size > remaining) return null;
    remaining -= size;
    image.url ??= image.prefix + toBase64(image.bytes);
    return image.url;
  };
}
