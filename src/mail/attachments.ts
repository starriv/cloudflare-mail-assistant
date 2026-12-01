export const MAX_DOC_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_DOC_BYTES = 8 * 1024 * 1024;
export const MAX_DOC_ATTACHMENTS = 3;

const EXT_TO_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xlsm": "application/vnd.ms-excel.sheet.macroenabled.12",
  ".xlsb": "application/vnd.ms-excel.sheet.binary.macroenabled.12",
  ".xls": "application/vnd.ms-excel",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".csv": "text/csv",
  ".numbers": "application/vnd.apple.numbers",
};

const SUPPORTED_MIMES = new Set<string>(Object.values(EXT_TO_MIME));

const MIME_TO_EXT: Record<string, string> = Object.fromEntries(
  Object.entries(EXT_TO_MIME).map(([ext, mime]) => [mime, ext]),
);

const GENERIC_MIMES = new Set(["", "application/octet-stream", "binary/octet-stream"]);

export function ensureDocumentFilename(filename: string, mimeType: string): string {
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) return filename;
  const trimmed = filename.trim();
  if (trimmed.toLowerCase().endsWith(ext)) return trimmed;
  return trimmed && trimmed !== "(未命名)" ? `${trimmed}${ext}` : `attachment${ext}`;
}

export function resolveDocumentMime(filename: string, rawMimeType: string): string | null {
  const mime = rawMimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (SUPPORTED_MIMES.has(mime)) return mime;
  if (mime && !GENERIC_MIMES.has(mime)) return null;

  const lower = filename.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return null;
  return EXT_TO_MIME[lower.slice(dot)] ?? null;
}

export function isExtractableDocument(filename: string, mimeType: string, size: number): boolean {
  return size > 0 && size <= MAX_DOC_BYTES && resolveDocumentMime(filename, mimeType) !== null;
}
