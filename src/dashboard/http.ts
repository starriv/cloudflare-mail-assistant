export const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

export function json<T>(data: T, status = 200): Response {
  return withHeaders(Response.json(data, { status }));
}

export function text(body: string, status: number): Response {
  return withHeaders(
    new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } }),
  );
}

export function withHeaders(res: Response, extra: Record<string, string> = {}): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) out.headers.set(k, v);
  return out;
}

const MAX_BODY_BYTES = 256 * 1024;

export class BadRequest extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new BadRequest("请求必须是 JSON", 415);
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) throw new BadRequest("请求体过大", 413);
  const body = await readUtf8Bounded(request, MAX_BODY_BYTES);
  try {
    return JSON.parse(body);
  } catch {
    throw new BadRequest("请求体不是有效的 JSON");
  }
}

export async function readUtf8Bounded(
  request: Request | Response,
  maxBytes: number,
  exact = false,
): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { ignoreBOM: exact, fatal: exact });
  let total = 0;
  let out = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new BadRequest("请求体过大", 413);
      }
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
    return out;
  } finally {
    reader.releaseLock();
  }
}
