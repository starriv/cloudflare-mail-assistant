import { describe, expect, it } from "vitest";
import { matchesList } from "../src/lib/address";
import { parseMail } from "../src/mail/parse";
import { computeSignals } from "../src/mail/signals";
import { CF_AUTH, eml, senderRule, testConfig } from "./helpers";

describe("matchesList", () => {
  it("匹配完整地址和域名（含子域名）", () => {
    expect(matchesList("a@b.com", ["a@b.com"])).toBe(true);
    expect(matchesList("x@mail.b.com", ["@b.com"])).toBe(true);
    expect(matchesList("x@notb.com", ["@b.com"])).toBe(false);
  });
});

describe("computeSignals", () => {
  it("白名单需要 DMARC 通过才生效", async () => {
    const config = testConfig();
    const rules = [senderRule({ match: "domain", value: "example.com", action: "trust" })];
    const ok = computeSignals(await parseMail(eml()), "alice@example.com", config, rules);
    expect(ok.allowlisted).toBe(true);

    const spoofed = computeSignals(
      await parseMail(eml({ auth: CF_AUTH("fail", "fail", "fail") })),
      "x@evil.com",
      config,
      rules,
    );
    expect(spoofed.allowlisted).toBe(false);
    expect(spoofed.allowlistSpoofSuspected).toBe(true);
  });

  it("识别群发邮件和黑名单", async () => {
    const mail = await parseMail(
      eml({ headers: { "List-Unsubscribe": "<mailto:u@example.com>" } }),
    );
    const s = computeSignals(mail, "bounce@sender.net", testConfig(), [
      senderRule({ match: "domain", value: "sender.net", action: "quarantine" }),
    ]);
    expect(s.bulk).toBe(true);
    expect(s.blocklisted).toBe(true);
  });
});

describe("parseMail", () => {
  it("没有纯文本时从 HTML 提取正文", async () => {
    const mail = await parseMail(
      eml({ html: "<html><style>p{}</style><p>账单&nbsp;金额 &yen;</p><p>第二段</p></html>" }),
    );
    expect(mail.text).toContain("账单 金额");
    expect(mail.text).toContain("第二段");
    expect(mail.text).not.toContain("p{}");
  });

  it("解码非 ASCII 主题", async () => {
    const mail = await parseMail(eml({ subject: "=?UTF-8?B?5L2g5aW9?=" }));
    expect(mail.subject).toBe("你好");
  });
});
