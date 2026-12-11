import { toInboundEmail } from "./adapters/cloudflare-email";
import { handleV1Api } from "./api/router";
import {
  createDashboardDeps,
  createEmailDeps,
  createGlanceServiceFromConfig,
  createMaintenanceDeps,
  createV1ApiDeps,
} from "./container";
import { handleDashboard } from "./dashboard/router";
import { createLogger, errorFields } from "./lib/logger";
import { handleEmail } from "./pipeline/handle-email";
import { runMaintenance } from "./pipeline/run-maintenance";

export default {
  async email(message, env, ctx) {
    const logger = createLogger({ handler: "email" });
    const inbound = toInboundEmail(message);
    try {
      const deps = await createEmailDeps(env, logger);
      const outcome = await handleEmail(inbound, deps);
      const settings = deps.policy.settings;
      if (outcome.decision.action !== "quarantine" && settings?.glanceEnabled !== false) {
        const svc = createGlanceServiceFromConfig(
          env,
          deps.config,
          settings ?? { glanceEnabled: true, glanceWindowHours: 24, glanceMaxMessages: 50 },
          logger,
        );
        ctx.waitUntil(
          svc
            .refresh({
              trigger: "email",
              triggerMessageId: outcome.id,
            })
            .catch((err) => {
              logger.warn("glance_background_failed", errorFields(err));
            }),
        );
      }
    } catch (err) {
      logger.error("email_failed", errorFields(err));
      throw err;
    }
  },

  async scheduled(controller, env, ctx) {
    const logger = createLogger({ handler: "scheduled", cron: controller.cron });
    ctx.waitUntil(
      createMaintenanceDeps(env, logger)
        .then(runMaintenance)
        .catch((err) => {
          logger.error("maintenance_failed", errorFields(err));
          throw err;
        }),
    );
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ ok: true });
    if (url.pathname === "/") {
      return new Response(null, { status: 303, headers: { Location: "/dashboard/" } });
    }
    const waitUntil = (p: Promise<unknown>) => ctx.waitUntil(p);
    if (url.pathname === "/api/v1" || url.pathname.startsWith("/api/v1/")) {
      const v1 = await handleV1Api(
        request,
        await createV1ApiDeps(env, createLogger({ handler: "api-v1" }), waitUntil),
      );
      if (v1) return v1;
    }
    const dashboard = await handleDashboard(
      request,
      createDashboardDeps(env, createLogger({ handler: "dashboard" }), waitUntil),
    );
    return dashboard ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
