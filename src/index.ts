import { toInboundEmail } from "./adapters/cloudflare-email";
import { handleV1Api } from "./api/router";
import {
  createDashboardDeps,
  createEmailDeps,
  createGlanceServiceFromConfig,
  createMaintenanceDeps,
  createOutboundSettings,
  createV1ApiDeps,
} from "./container";
import { handleDashboard } from "./dashboard/router";
import { createLogger, errorFields } from "./lib/logger";
import { handleResendWebhook } from "./outbound/webhook";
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
      if (!outcome.saved || outcome.decision.action === "quarantine" || !settings?.glanceEnabled)
        return;
      // 收信已完成，速览的构造、调度或执行失败都不能让邮件重复投递。
      const refresh = async () => {
        // 给同一批邮件留出入库时间，让它们共享一次汇总。
        await new Promise((resolve) => setTimeout(resolve, 350));
        const svc = createGlanceServiceFromConfig(env, deps.config, settings, logger);
        await svc.refreshOnEmail(outcome.id);
      };
      try {
        ctx.waitUntil(
          refresh().catch((err) => {
            logger.warn("glance_background_failed", errorFields(err));
          }),
        );
      } catch (err) {
        logger.warn("glance_schedule_failed", errorFields(err));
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
    if (url.pathname === "/webhooks/resend") {
      return handleResendWebhook(request, env.DB, createOutboundSettings(env));
    }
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
