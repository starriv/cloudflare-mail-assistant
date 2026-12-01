import type { Logger } from "../lib/logger";
import type { EnvDefaults } from "../policy/defaults";
import { defaultsFor, normalize, resolve } from "../policy/policy";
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
  VersionResponse,
  VersionsResponse,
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

const HISTORY_LIMIT = 50;

export async function handlePolicyApi(
  method: string,
  route: string,
  request: Request,
  deps: PolicyApiDeps,
  identity: AccessIdentity,
): Promise<Response | null> {
  const m = /^\/(settings|rules)(?:\/(versions|test)(?:\/(\d{1,9}))?)?$/.exec(route);
  if (!m) return null;
  const kind = m[1] as PolicyKind;
  const sub = m[2];
  const versionParam = m[3];

  try {
    if (!sub && method === "GET") return json(await current(kind, deps));
    if (!sub && method === "PUT") return await save(kind, request, deps, identity);
    if (sub === "versions" && !versionParam && method === "GET") {
      return json<VersionsResponse>({ items: await deps.store.list(kind, HISTORY_LIMIT) });
    }
    if (sub === "versions" && versionParam && method === "GET") {
      return await version(kind, Number(versionParam), deps);
    }
    if (kind === "rules" && sub === "test" && !versionParam && method === "POST") {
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
    version: r.meta,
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
  const baseVersion = body?.baseVersion;
  if (typeof baseVersion !== "number" || !Number.isInteger(baseVersion) || baseVersion < 0) {
    throw new BadRequest("缺少 baseVersion");
  }
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 100) : "";

  const parsed = POLICY_SCHEMAS[kind].safeParse(body?.data);
  if (!parsed.success) {
    return json<ValidationBody>(
      { error: "有字段没有通过校验", issues: issuesOf(parsed.error) },
      422,
    );
  }

  const result = await deps.store.append(kind, parsed.data, {
    createdBy: identity.email,
    createdAt: deps.now().toISOString(),
    note,
    baseVersion,
  });
  if (result === "conflict") {
    const latest = await deps.store.latest(kind);
    return json<ConflictBody>(
      {
        error: "保存失败：在你编辑期间有人保存了新版本",
        latest: latest
          ? {
              version: latest.version,
              createdBy: latest.createdBy,
              createdAt: latest.createdAt,
              note: latest.note,
            }
          : null,
      },
      409,
    );
  }
  deps.logger.info("policy_saved", { kind, version: result, by: identity.email });
  const saved = await deps.store.get(kind, result);
  return json<SaveResponse>({
    version: saved
      ? { version: saved.version, createdBy: saved.createdBy, createdAt: saved.createdAt, note }
      : { version: result, createdBy: identity.email, createdAt: deps.now().toISOString(), note },
  });
}

async function version(kind: PolicyKind, v: number, deps: PolicyApiDeps): Promise<Response> {
  const stored = await deps.store.get(kind, v);
  if (!stored) return json({ error: "版本不存在" }, 404);
  const { data, ...meta } = stored;
  return json<VersionResponse<typeof kind>>({
    version: meta,
    data: normalize(kind, data, defaultsFor(kind, deps.env)),
  });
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
