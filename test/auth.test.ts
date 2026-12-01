import { describe, expect, it } from "vitest";
import { parseAuthResults } from "../src/mail/auth";

const h = (key: string, value: string) => ({ key, value });

describe("parseAuthResults", () => {
  it("读取可信 MX 写入的结果", () => {
    const r = parseAuthResults(
      [
        h(
          "authentication-results",
          "mx.cloudflare.net; dkim=pass header.d=a.com; spf=softfail (comment) smtp.mailfrom=a.com; dmarc=fail (p=reject) header.from=a.com",
        ),
      ],
      "cloudflare.net",
    );
    expect(r).toEqual({
      spf: "softfail",
      dkim: "pass",
      dmarc: "fail",
      authservId: "mx.cloudflare.net",
    });
  });

  it("忽略发件人伪造的结果，只取可信的第一份", () => {
    const r = parseAuthResults(
      [
        h("authentication-results", "evil.example; spf=pass; dkim=pass; dmarc=pass"),
        h("authentication-results", "mx.cloudflare.net; spf=fail; dkim=none; dmarc=fail"),
        h("authentication-results", "mx.cloudflare.net; spf=pass; dkim=pass; dmarc=pass"),
      ],
      "cloudflare.net",
    );
    expect(r.dmarc).toBe("fail");
    expect(r.spf).toBe("fail");
  });

  it("不把形似后缀的域名当成可信", () => {
    const r = parseAuthResults(
      [h("authentication-results", "evilcloudflare.net; dmarc=pass")],
      "cloudflare.net",
    );
    expect(r.authservId).toBeNull();
    expect(r.dmarc).toBe("unknown");
  });

  it("支持 ARC-Authentication-Results 的 i= 前缀", () => {
    const r = parseAuthResults(
      [h("arc-authentication-results", "i=1; mx.cloudflare.net; dkim=pass; spf=pass; dmarc=pass")],
      "cloudflare.net",
    );
    expect(r.dmarc).toBe("pass");
  });

  it("多个 DKIM 签名任一通过即通过，缺失的方法记为 none", () => {
    const r = parseAuthResults(
      [h("authentication-results", "mx.cloudflare.net; dkim=fail; dkim=pass")],
      "cloudflare.net",
    );
    expect(r.dkim).toBe("pass");
    expect(r.spf).toBe("none");
  });

  it("没有任何结果时返回 unknown", () => {
    expect(parseAuthResults([], "cloudflare.net").dmarc).toBe("unknown");
  });
});
