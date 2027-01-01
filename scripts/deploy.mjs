import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const key = "OUTBOUND_ENCRYPTION_KEY";
const cli = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));

function wrangler(args, options = {}) {
  return execFileSync(process.execPath, [cli, ...args], { stdio: "inherit", ...options });
}

function ensureOutboundKey(target) {
  // 只检查名称。权限、网络或解析出错时必须停止，避免覆盖已有密钥。
  const json = wrangler(["secret", "list", ...target, "--format", "json"], {
    stdio: ["inherit", "pipe", "inherit"],
    encoding: "utf8",
  });
  const list = JSON.parse(json);
  if (!Array.isArray(list) || list.some((item) => typeof item?.name !== "string")) {
    throw new Error("无法确认 Worker Secret 列表，已跳过密钥初始化");
  }
  if (list.some((item) => item.name === key)) return;

  // 不将密钥写入文件、命令行参数或日志。只有部署端持有 Cloudflare 管理权限。
  wrangler(["secret", "put", key, ...target], {
    stdio: ["pipe", "inherit", "inherit"],
    input: randomBytes(32).toString("base64"),
  });
}

const args = process.argv.slice(2);
const migrate = args[0] === "--migrate";
if (migrate) args.shift();
// 统一 Wrangler 和 Node 对 -e=prod、--e prod 等写法的解释。每个命令都只用规范化后的目标参数。
function normalizeFlag(arg) {
  return arg
    .replace(/^--?e(?==|$)/, "--env")
    .replace(/^--?c(?==|$)/, "--config")
    .replace(/^--envFile(?==|$)/, "--env-file");
}

const options = {
  config: { type: "string", short: "c" },
  env: { type: "string", short: "e" },
  "env-file": { type: "string", multiple: true },
  cwd: { type: "string" },
  profile: { type: "string" },
  name: { type: "string" },
};
const normalized = args.map(normalizeFlag);
const { values, tokens } = parseArgs({
  args: normalized,
  tokens: true,
  strict: false,
  options: {
    ...options,
    help: { type: "boolean", short: "h" },
    version: { type: "boolean", short: "v" },
  },
});
// -help 会被拆为同一位置的 -h 和 -e lp。查询必须独立退出，绝不能进入发布路径。
const help = values.help || values.h;
if (help || values.version || values.v) {
  wrangler(["deploy", help ? "--help" : "--version"]);
  process.exit(0);
}

const consumed = new Set();
const seen = new Set();
const envFiles = [];
for (const token of tokens) {
  if (token.kind !== "option" || !Object.hasOwn(options, token.name)) continue;
  const { name, value, index, inlineValue } = token;
  if (!normalized[index].startsWith(token.rawName)) {
    throw new Error("部署目标不能与其他短选项合写");
  }
  if (!value?.trim() || value.startsWith("-") || (seen.has(name) && !options[name].multiple)) {
    throw new Error(`--${name} 参数缺失、无效或重复，请明确指定部署目标`);
  }
  seen.add(name);
  consumed.add(index);
  if (!inlineValue) consumed.add(index + 1);
  if (name !== "env-file") continue;
  // Wrangler 会把连续的文件名全都读入数组，parseArgs 只收第一个。
  envFiles.push(value);
  for (let i = index + (inlineValue ? 1 : 2); i < args.length && !args[i].startsWith("-"); i++) {
    if (!args[i].trim()) throw new Error("--env-file 不能包含空路径");
    envFiles.push(args[i]);
    consumed.add(i);
  }
}
if (envFiles.length) values["env-file"] = envFiles;

// Wrangler 在子进程内加载 .env，此时已无法为所有命令统一名称。只允许 CI 直接传入。
const defaults = [".env", ".env.local"];
if (values.env) defaults.push(`.env.${values.env}`, `.env.${values.env}.local`);
for (const file of values["env-file"] ?? defaults) {
  const path = resolve(values.cwd ?? ".", file);
  if (!existsSync(path)) continue;
  if (/^\s*(?:export\s+)?WRANGLER_CI_OVERRIDE_NAME\s*[=:]/m.test(readFileSync(path, "utf8"))) {
    throw new Error("请从环境文件移除 WRANGLER_CI_OVERRIDE_NAME，改由 CI 直接设置");
  }
}

// secret list/put 只操作普通 Worker，也不会自动使用 Workers Builds 覆盖的名称。
if (values["dispatch-namespace"] !== undefined || values.dispatchNamespace !== undefined) {
  throw new Error("项目部署脚本不支持 --dispatch-namespace，无法为该目标初始化密钥");
}
const ciName = process.env.WRANGLER_CI_OVERRIDE_NAME;
if (
  ciName !== undefined &&
  (!ciName.trim() || ciName.startsWith("-") || (values.name && values.name !== ciName))
) {
  throw new Error("WRANGLER_CI_OVERRIDE_NAME 为空、无效或与 --name 冲突");
}
const name = ciName ?? values.name;
// Wrangler deploy 使用 name，secret list/put 使用 name-env。任何远程操作前先拒绝歧义目标。
if (name !== undefined && values.env !== undefined) {
  throw new Error("不能同时指定 --name 和 --env (-e)，请在目标环境的配置中设置 Worker 名称");
}
const target = [];
for (const flag of ["config", "env", "env-file", "cwd", "profile"]) {
  for (const value of [values[flag]].flat()) {
    if (value) target.push(`--${flag}`, value);
  }
}
const simulate = values["dry-run"] || values.dryRun || values.temporary;
if (migrate && !simulate) wrangler(["d1", "migrations", "apply", "DB", "--remote", ...target]);

// 先发布，确保首次安装时 Worker 已存在。CI 的迁移仍由工作流控制。
if (name) target.push("--name", name);
const extra = args.filter((_, i) => !consumed.has(i));
// 独立的入口脚本要放在 --env-file 前面，否则 Wrangler 会将其当成另一个环境文件。
const entry = extra.length && !extra[0].startsWith("-") ? [extra.shift()] : [];
wrangler(["deploy", ...entry, ...target, ...extra]);
if (!simulate) ensureOutboundKey(target);
