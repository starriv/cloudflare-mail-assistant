import type { TokenStore } from "../api/auth";
import { importDevicePublicKey } from "../api/request-signing";
import { CreateTokenSchema } from "../api/schemas";
import type { Logger } from "../lib/logger";
import { issuesOf } from "../policy/schema";
import type { AccessIdentity } from "./access";
import type { ApiErrorBody, ValidationBody } from "./contract";
import { json, readJson } from "./http";

export interface TokensApiDeps {
  tokens: TokenStore;
  logger: Logger;
  now: () => Date;
}

export async function handleTokensApi(
  method: string,
  route: string,
  request: Request,
  deps: TokensApiDeps,
  identity: AccessIdentity,
): Promise<Response | null> {
  if (route === "/tokens") {
    if (method === "GET") {
      return json({ items: await deps.tokens.list() });
    }
    if (method === "POST") {
      const raw = await readJson(request);
      const parsed = CreateTokenSchema.safeParse(raw);
      if (!parsed.success) {
        return json<ValidationBody>(
          { error: "令牌参数未通过校验", issues: issuesOf(parsed.error) },
          422,
        );
      }
      const validKey = await importDevicePublicKey(parsed.data.devicePublicKey);
      if (!validKey) {
        return json<ApiErrorBody>(
          {
            error:
              "devicePublicKey 必须是 65 字节非压缩 P-256 公钥（0x04 || X || Y）的 Base64URL 编码",
          },
          422,
        );
      }
      const created = await deps.tokens.create(
        {
          name: parsed.data.name,
          scopes: parsed.data.scopes,
          devicePublicKey: parsed.data.devicePublicKey,
          createdBy: identity.email,
          ...(parsed.data.expiresAt !== undefined ? { expiresAt: parsed.data.expiresAt } : {}),
        },
        deps.now(),
      );
      deps.logger.info("api_token_created", {
        tokenId: created.id,
        name: created.name,
        by: identity.email,
      });
      return json(created, 201);
    }
    return json<ApiErrorBody>({ error: "Method not allowed" }, 405);
  }

  const m = /^\/tokens\/([0-9a-f-]{8,64})$/i.exec(route);
  if (m?.[1]) {
    if (method === "DELETE") {
      const revoked = await deps.tokens.revoke(m[1], deps.now());
      if (!revoked) return json<ApiErrorBody>({ error: "Token 不存在或已吊销" }, 404);
      deps.logger.info("api_token_revoked", { tokenId: m[1], by: identity.email });
      return json({ revoked: true });
    }
    return json<ApiErrorBody>({ error: "Method not allowed" }, 405);
  }

  return null;
}
