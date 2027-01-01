import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// 只在已启用本地看板的 .dev.vars 中补齐密钥，不创建会遮蔽 .env 的文件。
const file = ".dev.vars";
if (existsSync(file)) {
  const vars = parseEnv(readFileSync(file, "utf8"));
  if (vars.DEV_ACCESS_EMAIL && !("OUTBOUND_ENCRYPTION_KEY" in vars)) {
    const key = randomBytes(32).toString("base64");
    appendFileSync(file, `\nOUTBOUND_ENCRYPTION_KEY=${key}\n`);
  }
}
