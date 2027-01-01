import { OutboundUpdate } from "../outbound/schema";
import type { OutboundSettings } from "../outbound/settings";
import { BadRequest, json, readJson } from "./http";

// 仅限通过 Access 的看板用户。不要将此接口挂到设备的 policy:write 路由。
export async function handleOutboundApi(request: Request, settings: OutboundSettings) {
  if (request.method === "PUT") {
    const parsed = OutboundUpdate.safeParse(await readJson(request));
    if (!parsed.success) throw new BadRequest("发信服务或密钥格式无效");
    const result = await settings.save(parsed.data);
    if (result === "conflict") return json({ error: "发信设置已更新", latest: null }, 409);
    if (result === "migration") throw new BadRequest("请先执行 D1 数据库迁移（0004、0005）", 503);
    if (result === "locked") throw new BadRequest("发信加密密钥不可用，请检查部署", 503);
    if (result === "missingKey") throw new BadRequest("请填写 Resend API Key");
  } else if (request.method !== "GET") {
    throw new BadRequest("Method not allowed", 405);
  }
  return json((await settings.read()).status);
}
