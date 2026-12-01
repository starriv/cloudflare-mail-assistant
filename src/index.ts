import { toInboundEmail } from "./adapters/cloudflare-email";
import { createDashboardDeps, createDigestDeps, createEmailDeps } from "./container";
import { handleDashboard } from "./dashboard/router";
import { createLogger, errorFields } from "./lib/logger";
import { handleEmail } from "./pipeline/handle-email";
import { runDigest } from "./pipeline/run-digest";

export default {
  async email(message, env, _ctx) {
    const logger = createLogger({ handler: "email" });
    const inbound = toInboundEmail(message);
    try {
      const deps = await createEmailDeps(env, logger);
      await handleEmail(inbound, deps);
    } catch (err) {
      logger.error("email_failed", errorFields(err));
      throw err;
    }
  },

  async scheduled(controller, env, ctx) {
    const logger = createLogger({ handler: "scheduled", cron: controller.cron });
    ctx.waitUntil(
      createDigestDeps(env, logger)
        .then(runDigest)
        .catch((err) => {
          logger.error("digest_failed", errorFields(err));
          throw err;
        }),
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ ok: true });
    if (url.pathname === "/") {
      return new Response(null, { status: 303, headers: { Location: "/dashboard/" } });
    }
    const dashboard = await handleDashboard(
      request,
      createDashboardDeps(env, createLogger({ handler: "dashboard" })),
    );
    return dashboard ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
