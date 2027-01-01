import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it } from "vitest";

// 独立工作目录只含模拟 CLI，测试永远不会加载用户的 Wrangler 配置或访问 Cloudflare。
const root = mkdtempSync(join(tmpdir(), "mail-deploy-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, "scripts"));
mkdirSync(join(root, "node_modules/wrangler/bin"), { recursive: true });
copyFileSync("scripts/deploy.mjs", join(root, "scripts/deploy.mjs"));
copyFileSync("scripts/dev-key.mjs", join(root, "scripts/dev-key.mjs"));
writeFileSync(
  join(root, "node_modules/wrangler/bin/wrangler.js"),
  `
const fs = require("node:fs");
const list = fs.readFileSync("list.json","utf8");
const args = process.argv.slice(2);
fs.appendFileSync("calls.log", JSON.stringify(args)+"\\n");
const action = args.slice(0,2).join(" ");
if (action === "secret list") {
  if (list === "denied") process.exit(1);
  console.log(list);
} else {
  console.log(args.join(" "));
  if (args[0] === "deploy" && list === "deploy-failed") process.exit(1);
  if (action === "secret put") {
    const value = fs.readFileSync(0,"utf8");
    if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) process.exit(1);
  }
}
`,
);

function run(args: string[], list = "[]", ciName?: string) {
  writeFileSync(join(root, "list.json"), list);
  writeFileSync(join(root, "calls.log"), "");
  return spawnSync(process.execPath, ["scripts/deploy.mjs", ...args], {
    cwd: root,
    env: { ...process.env, WRANGLER_CI_OVERRIDE_NAME: ciName },
    encoding: "utf8",
  });
}

describe("部署时初始化发信密钥", () => {
  it("本地开发仅补齐已启用看板的 .dev.vars，重启时复用密钥", () => {
    const path = join(root, ".dev.vars");
    const start = () => {
      const result = spawnSync(process.execPath, ["scripts/dev-key.mjs"], {
        cwd: root,
        encoding: "utf8",
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("");
    };
    start();
    expect(existsSync(path)).toBe(false);
    writeFileSync(path, "# DEV_ACCESS_EMAIL=me@example.org");
    start();
    expect(readFileSync(path, "utf8")).not.toContain("OUTBOUND_ENCRYPTION_KEY");
    const initial = "DEV_ACCESS_EMAIL=me@example.org\nTELEGRAM_BOT_TOKEN=fake";
    writeFileSync(path, initial);
    start();
    const first = readFileSync(path, "utf8");
    expect(first.startsWith(initial)).toBe(true);
    expect(first).toMatch(/\nOUTBOUND_ENCRYPTION_KEY=[A-Za-z0-9+/]{43}=\n$/);
    start();
    expect(readFileSync(path, "utf8")).toBe(first);
  });

  it("迁移并部署到指定目标后，通过标准输入创建独立的 32 字节密钥", () => {
    const result = run(
      ["--migrate", "-c", "wrangler.local.jsonc", "-e", "test"],
      '[{"name":"TELEGRAM_BOT_TOKEN"}]',
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split("\n")).toEqual([
      "d1 migrations apply DB --remote --config wrangler.local.jsonc --env test",
      "deploy --config wrangler.local.jsonc --env test",
      "secret put OUTBOUND_ENCRYPTION_KEY --config wrangler.local.jsonc --env test",
    ]);
    expect(result.stderr).toBe("");
  });

  it.each([
    ["--name", "app", "-e", "test"],
    ["--env=test", "--name=app"],
    ["--name=app", "-etest"],
    ["--name=app", "--e", "test"],
    ["--name", "app", "--e=test"],
  ])("拒绝歧义目标，迁移、部署和密钥命令均未执行 (%s)", (...args) => {
    const result = run(["--migrate", ...args]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/--name.*--env/);
    expect(readFileSync(join(root, "calls.log"), "utf8")).toBe("");
  });

  it.each([
    ["--name", "app"],
    ["-e", "test"],
  ])("用锁定的 Wrangler 名称解析函数核对部署、查询和写入目标 (%s)", (...args) => {
    expect(run(args).status).toBe(0);
    const cli = readFileSync("node_modules/wrangler/wrangler-dist/cli.js", "utf8");
    const calls = readFileSync(join(root, "calls.log"), "utf8").trim().split("\n");
    const names = calls.map((line) => {
      const command = JSON.parse(line) as string[];
      const { values } = parseArgs({
        args: command,
        strict: false,
        options: { name: { type: "string" }, env: { type: "string", short: "e" } },
      });
      const fn = command[0] === "deploy" ? "getScriptName" : "getLegacyScriptName";
      const start = cli.indexOf(`function ${fn}(`);
      expect(start).toBeGreaterThan(0);
      const code = cli.slice(start, cli.indexOf("\n}", start) + 2);
      return runInNewContext(`(${code})(args,config)`, {
        args: values,
        config: { name: values.env ? "configured-test" : "default" },
      });
    });
    const expected = args[0] === "--name" ? "app" : "configured-test";
    expect(names).toEqual([expected, expected, expected]);
  });

  it.each([
    ["-c=stage.jsonc", "-e=staging"],
    ["--c", "stage.jsonc", "--e", "staging"],
    ["--config=stage.jsonc", "--env=staging"],
    ["-c", "stage.jsonc", "-e", "staging"],
  ])("部署、迁移和两条密钥命令使用同一组标准参数（%s）", (...args) => {
    const result = run(["--migrate", ...args]);
    expect(result.status).toBe(0);
    const target = ["--config", "stage.jsonc", "--env", "staging"];
    const calls = readFileSync(join(root, "calls.log"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(calls).toEqual([
      ["d1", "migrations", "apply", "DB", "--remote", ...target],
      ["deploy", ...target],
      ["secret", "list", ...target, "--format", "json"],
      ["secret", "put", "OUTBOUND_ENCRYPTION_KEY", ...target],
    ]);
  });

  it.each([
    ["-e", "prod", "--env=test"],
    ["--env="],
    ["--config", "--name", "other"],
    ["--name=foo", "--name=bar"],
  ])("目标参数缺失或重复时提前失败（%s）", (...args) => {
    expect(run(["--migrate", ...args]).status).not.toBe(0);
    expect(readFileSync(join(root, "calls.log"), "utf8")).toBe("");
  });

  it("CI 不重复迁移或替换已存在的密钥", () => {
    const result = run(["-c", "wrangler.ci.jsonc"], '[{"name":"OUTBOUND_ENCRYPTION_KEY"}]');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("deploy --config wrangler.ci.jsonc");
  });

  it.each([
    { args: ["--dispatch-namespace", "tenant"] },
    { args: ["--dispatchNamespace=tenant"] },
    { args: ["--name", "another"], ciName: "ci-worker" },
    { args: ["-e", "test"], ciName: "ci-worker" },
    { args: [], ciName: "" },
  ])("密钥目标无法与发布目标对齐时，在迁移前停止 $args $ciName", ({ args, ciName }) => {
    expect(run(["--migrate", ...args], "[]", ciName).status).not.toBe(0);
    expect(readFileSync(join(root, "calls.log"), "utf8")).toBe("");
  });

  it.each([
    { file: ".env", args: [] },
    { file: ".env.staging.local", args: ["-e", "staging"] },
    { file: "extra.env", args: ["--env-file", "base.env", "--envFile", "extra.env"] },
  ])("Wrangler 读取 $file 时不能暗中改写发布目标", ({ file, args }) => {
    const cwd = mkdtempSync(join(root, "env-"));
    writeFileSync(join(cwd, "base.env"), "# test\n");
    writeFileSync(join(cwd, file), "export WRANGLER_CI_OVERRIDE_NAME=other\n");
    const flags = args.map((arg) => (arg.endsWith(".env") ? join(cwd, arg) : arg));
    const result = run(["--migrate", "--cwd", cwd, ...flags]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("WRANGLER_CI_OVERRIDE_NAME");
    expect(readFileSync(join(root, "calls.log"), "utf8")).toBe("");
  });

  it("CI 覆盖名称同时传给发布、密钥查询和写入", () => {
    expect(run([], "[]", "ci-worker").status).toBe(0);
    expect(
      readFileSync(join(root, "calls.log"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toEqual([
      ["deploy", "--name", "ci-worker"],
      ["secret", "list", "--name", "ci-worker", "--format", "json"],
      ["secret", "put", "OUTBOUND_ENCRYPTION_KEY", "--name", "ci-worker"],
    ]);
  });

  it("一个 --env-file 后的多个文件都要校验，入口脚本不能被当作环境文件", () => {
    const base = join(root, "base.env");
    const extra = join(root, "extra.env");
    writeFileSync(base, "EXAMPLE=1\n");
    writeFileSync(extra, "WRANGLER_CI_OVERRIDE_NAME=other\n");
    const flags = ["--migrate", "--env-file", base, extra];
    expect(run(flags).status).not.toBe(0);
    expect(readFileSync(join(root, "calls.log"), "utf8")).toBe("");

    writeFileSync(extra, "EXAMPLE=2\n");
    expect(run(["--migrate", "worker.js", ...flags.slice(1)]).status).toBe(0);
    const target = ["--env-file", base, "--env-file", extra];
    const calls = readFileSync(join(root, "calls.log"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(calls).toEqual([
      ["d1", "migrations", "apply", "DB", "--remote", ...target],
      ["deploy", "worker.js", ...target],
      ["secret", "list", ...target, "--format", "json"],
      ["secret", "put", "OUTBOUND_ENCRYPTION_KEY", ...target],
    ]);
  });

  it.each([
    ["-help", "--help"],
    ["-he", "--help", "test"],
    ["-hc", "--help", "stage.jsonc"],
    ["--h", "--help"],
    ["--help", "--help"],
    ["-version", "--version"],
    ["-ve", "--version", "test"],
    ["--version", "--version"],
  ])("帮助和版本参数 %s 只能查询，不能变成真实部署", (flag, expected, ...rest) => {
    const result = run(["--migrate", flag, ...rest], "denied");
    expect(result.status).toBe(0);
    expect(readFileSync(join(root, "calls.log"), "utf8").trim()).toBe(
      JSON.stringify(["deploy", expected]),
    );
  });

  it("dry-run 不修改数据库或读写 Secret", () => {
    const result = run(["--migrate", "--dry-run"], "denied");
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("deploy --dry-run");
  });

  it.each(["denied", "invalid-json", "{}", "[{}]", "deploy-failed"])(
    "部署或查询异常时不覆盖密钥 (%s)",
    (response) => {
      const result = run([], response);
      expect(result.status).not.toBe(0);
      expect(result.stdout).not.toContain("secret put");
    },
  );
});
