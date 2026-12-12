import { describe, expect, it } from "vitest";
import { aiDecision, ruleDecision } from "../src/pipeline/decide";
import { classification, signals, testRules } from "./helpers";

const cfg = testRules();

describe("ruleDecision", () => {
  it("黑名单和 DMARC 失败直接隔离", () => {
    expect(ruleDecision(signals({ blocklisted: true }))?.action).toBe("quarantine");
    expect(
      ruleDecision(
        signals({
          auth: { spf: "pass", dkim: "fail", dmarc: "fail", authservId: "mx.cloudflare.net" },
        }),
      )?.action,
    ).toBe("quarantine");
  });

  it("白名单优先于黑名单，交给 AI", () => {
    expect(ruleDecision(signals({ allowlisted: true, blocklisted: true }))).toBeNull();
  });

  it("鉴权未知时不做判断", () => {
    expect(
      ruleDecision(
        signals({ auth: { spf: "unknown", dkim: "unknown", dmarc: "unknown", authservId: null } }),
      ),
    ).toBeNull();
  });
});

describe("aiDecision", () => {
  it("高把握的垃圾隔离，低把握的进普通收件", () => {
    expect(
      aiDecision(classification({ category: "spam", confidence: 0.95 }), signals(), cfg, null)
        .action,
    ).toBe("quarantine");
    expect(
      aiDecision(classification({ category: "phishing", confidence: 0.5 }), signals(), cfg, null)
        .action,
    ).toBe("inbox");
  });

  it("白名单发件人不会被隔离", () => {
    const d = aiDecision(
      classification({ category: "spam", confidence: 0.99 }),
      signals({ allowlisted: true }),
      cfg,
      null,
    );
    expect(d.action).toBe("forward");
  });

  it("验证码、重要、个人邮件即时推送", () => {
    expect(
      aiDecision(classification({ category: "verification" }), signals(), cfg, null).action,
    ).toBe("forward");
    expect(aiDecision(classification(), signals(), cfg, "123456").action).toBe("forward");
    expect(aiDecision(classification({ importance: "high" }), signals(), cfg, null).action).toBe(
      "forward",
    );
    expect(aiDecision(classification({ category: "personal" }), signals(), cfg, null).action).toBe(
      "forward",
    );
  });

  it("普通通知、订阅、推广静默进普通收件，需要本人跟进时动态升为重点", () => {
    for (const category of ["notification", "newsletter", "promotion", "transaction"] as const) {
      expect(aiDecision(classification({ category }), signals(), cfg, null).action).toBe("inbox");
    }
    expect(
      aiDecision(
        classification({ category: "notification", needsFollowUp: true }),
        signals(),
        cfg,
        null,
      ).action,
    ).toBe("forward");
    expect(
      aiDecision(
        classification({ category: "promotion", needsFollowUp: true }),
        signals(),
        cfg,
        null,
      ).action,
    ).toBe("inbox");
    expect(
      aiDecision(
        classification({ category: "verification", needsFollowUp: true }),
        signals(),
        {
          ...cfg,
          forwardVerification: false,
          categories: {
            ...cfg.categories,
            verification: { ...cfg.categories.verification, action: "inbox" },
          },
        },
        null,
      ).action,
    ).toBe("inbox");
  });
});
