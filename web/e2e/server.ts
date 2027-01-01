import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname } from "node:path";
import { gzipSync } from "node:zlib";
import { OUTPUT } from "./build";
import { counts, glance, messages, rules, settings, summaries } from "./fixtures";

export type Release = "one" | "two";
type Router = (request: Request, deps: unknown) => Promise<Response | null>;

interface Entry {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
  body: string;
}

const MIME: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};
const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child: () => logger,
};

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export class MailServer {
  release: Release = "one";
  unreachable = false;
  gateway = 0;
  delay = 0;
  delayed: RegExp | null = null;
  drop: RegExp | null = null;
  tamper: ((path: string) => Response | undefined | Promise<Response | undefined>) | null = null;
  unread = counts.focusUnread;
  readonly log: Entry[] = [];
  readonly drafts = new Map<string, Record<string, unknown>>();
  readonly sent: Record<string, unknown>[] = [];
  private readonly delivered = new Map<string, unknown>();
  private readonly server: Server;
  private handle!: Router;

  constructor() {
    this.server = createServer((request, response) => void this.serve(request, response));
  }

  async start(port = 0) {
    const router = `${OUTPUT}/router/router.mjs`;
    ({ handleDashboard: this.handle } = (await import(router)) as { handleDashboard: Router });
    await new Promise<void>((resolve) => this.server.listen(port, resolve));
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  get port() {
    return (this.server.address() as AddressInfo).port;
  }
  get origin() {
    return `http://localhost:${this.port}`;
  }
  get login() {
    return `http://127.0.0.1:${this.port}`;
  }

  requests(method: string, path: RegExp) {
    return this.log.filter((entry) => entry.method === method && path.test(entry.path));
  }

  private asset = async (request: Request) => {
    let { pathname } = new URL(request.url);
    if (pathname.endsWith("/")) pathname += "index.html";
    const file = `${OUTPUT}/${this.release}${pathname}`;
    if (pathname.includes("..") || !existsSync(file) || !statSync(file).isFile()) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(readFileSync(file), {
      headers: { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" },
    });
  };

  private api(method: string, url: URL, headers: Headers, body: string): Response | null {
    const route = url.pathname.replace("/dashboard/api", "");
    const input = () => JSON.parse(body || "{}") as Record<string, unknown>;
    if (route === "/me") return null;
    if (route === "/settings") return json(settings);
    if (route === "/rules") return json(rules);
    if (route === "/mailbox/counts") return json({ ...counts, focusUnread: this.unread });
    if (route === "/mailbox/glance") return json(glance);
    if (route === "/mailbox/messages" && method === "GET") {
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const start = Number(url.searchParams.get("cursor") ?? 0);
      const found = summaries.filter((item) => item.subject.toLowerCase().includes(q));
      const next = start + 30;
      return json({
        items: found.slice(start, next),
        nextCursor: next < found.length ? String(next) : null,
      });
    }
    if (route === "/mailbox/messages/send") {
      const key = headers.get("idempotency-key") ?? "";
      if (!this.delivered.has(key)) {
        this.sent.push(input());
        this.delivered.set(key, { message: messages[0] });
      }
      return json(this.delivered.get(key));
    }
    const sentDraft = /^\/mailbox\/drafts\/([^/]+)\/send$/.exec(route)?.[1];
    if (sentDraft) {
      const key = `${sentDraft}:${headers.get("idempotency-key")}`;
      const draft = this.drafts.get(sentDraft);
      if (!this.delivered.has(key)) {
        if (!draft) return json({ error: "Not found" }, 404);
        this.sent.push(draft);
        this.drafts.delete(sentDraft);
        this.delivered.set(key, { message: messages[0] });
      }
      return json(this.delivered.get(key));
    }
    if (route === "/mailbox/drafts" && method === "GET") {
      return json({ items: [...this.drafts.values()] });
    }
    if (route === "/mailbox/drafts" && method === "POST") {
      const { id } = input() as { id: string };
      const existing = this.drafts.get(id);
      if (existing) return json(existing);
      const now = new Date().toISOString();
      const draft = {
        cc: [],
        bcc: [],
        attachments: [],
        ...input(),
        id,
        updatedAt: now,
        revision: crypto.randomUUID(),
      };
      this.drafts.set(id, draft);
      return json(draft, 201);
    }
    const draftId = /^\/mailbox\/drafts\/([^/]+)$/.exec(route)?.[1];
    if (draftId && !this.drafts.has(draftId)) return json({ error: "Not found" }, 404);
    if (draftId && method === "DELETE") {
      const match = headers.get("If-Match");
      if (match !== null && match !== `"${this.drafts.get(draftId)?.revision}"`) {
        return json({ error: "Draft changed" }, 412);
      }
      return json({ deleted: this.drafts.delete(draftId) });
    }
    if (draftId && method === "PATCH") {
      const draft = {
        ...this.drafts.get(draftId),
        ...input(),
        id: draftId,
        revision: crypto.randomUUID(),
      };
      this.drafts.set(draftId, draft);
      return json(draft);
    }
    const [, id, part] = /^\/mailbox\/messages\/([^/]+)(\/body)?$/.exec(route) ?? [];
    const message = messages.find((item) => item.id === id);
    if (message && part) {
      return json({
        id,
        text: "Hello, this fictional message is only used in tests.",
        html: `<h2>Hello</h2><p>This fictional message is only used in tests.</p>${"<p>Paragraph with enough text to scroll the reader on a small screen.</p>".repeat(12)}`,
        hasRemoteImages: false,
        remoteImagesShown: false,
        remoteImagesDecision: null,
        attachments: [],
      });
    }
    if (message) return json(method === "PATCH" ? { ...message, ...input() } : message);
    const thread = /^\/mailbox\/threads\/(.+)$/.exec(route)?.[1];
    if (thread) return json({ threadId: thread, subject: "", count: 1, items: [] });
    return json({ error: "Not found" }, 404);
  }

  private access(request: Request, url: URL): Response | null {
    const user = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(
      request.headers.get("cookie") ?? "",
    )?.[1];
    if (url.pathname === "/cdn-cgi/access/logout") {
      return new Response("<title>Signed out</title><h1>Signed out</h1>", {
        headers: {
          "Content-Type": "text/html",
          "Set-Cookie": "CF_Authorization=; Path=/; Max-Age=0",
        },
      });
    }
    if (url.pathname === "/cdn-cgi/access/authorized") {
      return new Response(null, {
        status: 302,
        headers: {
          Location: url.searchParams.get("to") ?? "/dashboard/",
          "Set-Cookie": `CF_Authorization=${url.searchParams.get("as")}; Path=/; HttpOnly; SameSite=Lax`,
        },
      });
    }
    if (user) return null;
    if (request.headers.get("x-requested-with") === "XMLHttpRequest") {
      return new Response("Unauthorized", { status: 401 });
    }
    return new Response(null, {
      status: 302,
      headers: { Location: `${this.login}/login?to=${encodeURIComponent(url.pathname)}` },
    });
  }

  private async respond(request: Request, body: string): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === "127.0.0.1") {
      const to = encodeURIComponent(url.searchParams.get("to") ?? "/dashboard/");
      return new Response(
        `<title>Sign in</title><h1>Sign in</h1><a href="${this.origin}/cdn-cgi/access/authorized?as=ada@mail.example&to=${to}">Continue</a>`,
        { headers: { "Content-Type": "text/html" } },
      );
    }
    if (this.gateway) return new Response("Gateway error", { status: this.gateway });
    const denied = this.access(request, url);
    if (denied) return denied;
    const replaced = await this.tamper?.(url.pathname);
    if (replaced) return replaced;
    if (url.pathname.startsWith("/dashboard/api/")) {
      const response = this.api(request.method, url, request.headers, body);
      if (response) return response;
    }
    const deps = {
      access: {
        verify: async (incoming: Request) => {
          const email = /CF_Authorization=([^;]+)/.exec(incoming.headers.get("cookie") ?? "")?.[1];
          return email ? { email, sub: email } : null;
        },
      },
      assets: { fetch: this.asset },
      logger,
      now: () => new Date(),
      timezone: "Asia/Shanghai",
    };
    return (await this.handle(request, deps)) ?? new Response("Not found", { status: 404 });
  }

  private async serve(incoming: IncomingMessage, outgoing: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const method = incoming.method ?? "GET";
    const path = incoming.url ?? "/";
    this.log.push({ method, path, headers: incoming.headers, body: body.toString() });
    if (this.unreachable) {
      incoming.socket.destroy();
      return;
    }
    const wait = this.delay + (this.delayed?.test(path) ? 600 : 0);
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    const request = new Request(`http://${incoming.headers.host}${path}`, {
      method,
      headers: incoming.headers as Record<string, string>,
      ...(body.length ? { body } : {}),
    });
    const response = await this.respond(request, body.toString());
    if (this.drop?.test(`${method} ${path}`)) {
      incoming.socket.destroy();
      return;
    }
    const payload = Buffer.from(await response.arrayBuffer());
    const headers = Object.fromEntries(response.headers);
    const text = /text|javascript|json|svg/.test(headers["content-type"] ?? "");
    const zip = text && /gzip/.test(incoming.headers["accept-encoding"]?.toString() ?? "");
    outgoing.writeHead(response.status, zip ? { ...headers, "content-encoding": "gzip" } : headers);
    outgoing.end(method === "HEAD" ? undefined : zip ? gzipSync(payload) : payload);
  }
}
