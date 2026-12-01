import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config";

const base = {
  DESTINATION_ADDRESS: "Me@Example.com",
  SENDER_ADDRESS: "assistant@mydomain.com",
};

describe("loadConfig", () => {
  it("解析默认值和名单", () => {
    const c = loadConfig({ ...base, ALLOWLIST: " Boss@Corp.com , @bank.com ,," });
    expect(c.destination).toBe("me@example.com");
    expect(c.allowlist).toEqual(["boss@corp.com", "@bank.com"]);
    expect(c.immediateDelivery).toBe("summary");
    expect(c.spamConfidenceThreshold).toBe(0.8);
  });

  it("缺字段或值非法时报错", () => {
    expect(() => loadConfig({ ...base, DESTINATION_ADDRESS: "nope" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, IMMEDIATE_DELIVERY: "sometimes" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, TIMEZONE: "Mars/Base" })).toThrow(/TIMEZONE/);
    expect(() => loadConfig({ ...base, ALLOWLIST: "github.com" })).toThrow(ConfigError);
  });

  it("AI Gateway 默认关闭，配置后默认不记录内容", () => {
    expect(loadConfig(base).aiGateway).toBeNull();
    expect(loadConfig({ ...base, AI_GATEWAY_ID: "mail-gw" }).aiGateway).toEqual({
      id: "mail-gw",
      collectLog: false,
    });
    expect(
      loadConfig({ ...base, AI_GATEWAY_ID: "mail-gw", AI_GATEWAY_COLLECT_LOG: "true" }).aiGateway
        ?.collectLog,
    ).toBe(true);
    expect(() => loadConfig({ ...base, AI_GATEWAY_ID: "bad id/" })).toThrow(ConfigError);
  });

  it("分类器默认分层，模型和阈值可配置", () => {
    const c = loadConfig(base);
    expect(c.classifierMode).toBe("tiered");
    expect(c.clairicModel).toBe("@cf/cloudflare/clairic");
    expect(c.escalationConfidence).toBe(0.8);
    expect(() => loadConfig({ ...base, CLASSIFIER_MODE: "magic" })).toThrow(ConfigError);
  });
});
