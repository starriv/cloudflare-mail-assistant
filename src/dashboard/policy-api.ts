import type { Logger } from "../lib/logger";
import type { EnvDefaults } from "../policy/defaults";
import { defaultsFor, resolve } from "../policy/policy";
import { issuesOf, POLICY_SCHEMAS, type PolicyKind, RulesSchema } from "../policy/schema";
import type { PolicyStore } from "../policy/store";
import type { AccessIdentity } from "./access";
import type {
  ConflictBody,
  ReadonlySettings,
  RulesResponse,
  SaveResponse,
  SettingsResponse,
  TestRunResponse,
  ValidationBody,
} from "./contract";
import { BadRequest, json, readJson } from "./http";
import type { DashboardRepository } from "./repository";
import { runTest, type TestRunDeps, TestRunError } from "./test-run";

export interface PolicyApiDeps {
  store: PolicyStore;
  env: EnvDefaults;
  readonly: ReadonlySettings;
  repo: Pick<DashboardRepository, "ruleHits">;
  tester: TestRunDeps | null;
  logger: Logger;
  now: () => Date;
}

export async function handlePolicyApi(
  method: string,
  route: string,
  request: Request,
  deps: PolicyApiDeps,
  identity: AccessIdentity,
): Promise<Response | null> {
  const m = /^\/(settings|rules)(?:\/(test))?$/.exec(route);
  if (!m) return null;
  const kind = m[1] as PolicyKind;
  const sub = m[2];

  try {
    if (!sub && method === "GET") return json(await current(kind, deps));
    if (!sub && method === "PUT") return await save(kind, request, deps, identity);
    if (kind === "rules" && sub === "test" && method === "POST") {
      return await testRun(request, deps);
    }
  } catch (err) {
    if (err instanceof BadRequest) return json({ error: err.message }, err.status);
    throw err;
  }
  return json({ error: "Method not allowed" }, 405);
}

async function current(kind: PolicyKind, deps: PolicyApiDeps) {
  const r = await resolve(deps.store, kind, deps.env, deps.logger);
  const base = {
    kind,
    data: r.data,
    meta: r.meta,
    invalid: r.invalid,
    defaults: defaultsFor(kind, deps.env),
  };
  if (kind === "settings") {
    return { ...base, readonly: deps.readonly } as SettingsResponse;
  }
  return { ...base, hits: await deps.repo.ruleHits() } as RulesResponse;
}

async function save(
  kind: PolicyKind,
  request: Request,
  deps: PolicyApiDeps,
  identity: AccessIdentity,
): Promise<Response> {
  const body = (await readJson(request)) as Record<string, unknown> | null;
  const base = body?.baseUpdatedAt;
  if (base !== null && typeof base !== "string") {
    throw new BadRequest("缺少 baseUpdatedAt");
  }
  const parsed = POLICY_SCHEMAS[kind].safeParse(body?.data);
  if (!parsed.success) {
    return json<ValidationBody>(
      { error: "有字段没有通过校验", issues: issuesOf(parsed.error) },
      422,
    );
  }

  const meta = {
    updatedBy: identity.email,
    updatedAt: deps.now().toISOString(),
  };
  if (!(await deps.store.put(kind, parsed.data, meta, base))) {
    const latest = await deps.store.get(kind);
    return json<ConflictBody>(
      {
        error: "保存失败：在你编辑期间有人保存了新配置",
        latest: latest ? { updatedBy: latest.updatedBy, updatedAt: latest.updatedAt } : null,
      },
      409,
    );
  }
  deps.logger.info("policy_saved", { kind, by: identity.email });
  return json<SaveResponse>({ meta });
}

async function testRun(request: Request, deps: PolicyApiDeps): Promise<Response> {
  if (!deps.tester) return json({ error: "试跑不可用" }, 503);
  const body = (await readJson(request)) as Record<string, unknown> | null;
  const messageId = body?.messageId;
  if (typeof messageId !== "string" || !/^[0-9a-f-]{8,64}$/i.test(messageId)) {
    throw new BadRequest("缺少 messageId");
  }
  const parsed = RulesSchema.safeParse(body?.rules);
  if (!parsed.success) {
    return json<ValidationBody>(
      { error: "规则草稿有字段没有通过校验", issues: issuesOf(parsed.error) },
      422,
    );
  }
  try {
    return json<TestRunResponse>(await runTest(messageId, parsed.data, deps.tester));
  } catch (err) {
    if (err instanceof TestRunError) return json({ error: err.message }, err.status);
    throw err;
  }
}
