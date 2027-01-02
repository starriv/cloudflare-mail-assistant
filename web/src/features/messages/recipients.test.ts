import { describe, expect, it } from "vitest";
import { formatAddressList, parseAddressList, replyAddressHint } from "./recipients";

describe("compose address input", () => {
  it("keeps quoted names intact with Latin and Chinese separators", () => {
    const parsed = parseAddressList(
      '"Chen, Mei" <Mei@example.com>；lin@example.org，王 <w@demo.net>',
    );
    expect(parsed.invalid).toBe(false);
    expect(parsed.valid).toEqual([
      { name: "Chen, Mei", address: "mei@example.com" },
      { address: "lin@example.org" },
      { name: "王", address: "w@demo.net" },
    ]);
  });
  it("round trips draft names containing quotes, backslashes and separators", () => {
    const list = [{ name: 'Mei "M" Chen, Jr. @work \\ 產品；業務', address: "a@example.com" }];
    expect(parseAddressList(formatAddressList(list))).toMatchObject({
      invalid: false,
      valid: list,
    });
  });
  it.each([
    "mei@example.com>",
    "a..b@example.com",
    "a@example.com <b@example.com>",
    '"Mei <a@example.com>',
    "a@x.com; broken",
    "，;",
  ])("rejects malformed input %s", (raw) => {
    expect(parseAddressList(raw).invalid).toBe(true);
  });
  it("allows blank drafts and enforces the API limit per field", () => {
    expect(parseAddressList(" ").invalid).toBe(false);
    const list = Array.from({ length: 51 }, (_, i) => `${i}@example.org`);
    expect(parseAddressList(list.join(";"))).toMatchObject({ invalid: true, tooMany: true });
    expect(parseAddressList(list.slice(1).join(";")).invalid).toBe(false);
  });
});

describe("reply address hints", () => {
  const source = { fromAddress: "sender@example.com", replyTo: "Billing@Example.com" };
  const recipients = { to: source.fromAddress, cc: "", bcc: "" };

  it.each(["to", "cc", "bcc"] as const)("identifies the reply target in %s", (field) => {
    expect(
      replyAddressHint(source, {
        ...recipients,
        [field]: 'other@example.com；"Billing, Inc." <BILLING@example.com>',
      }),
    ).toEqual({ sender: source.fromAddress, target: "billing@example.com", fields: [field] });
  });

  it("only flags a different Reply-To address that will actually receive the message", () => {
    expect(replyAddressHint(null, recipients)).toBeNull();
    expect(replyAddressHint({ fromAddress: source.fromAddress }, recipients)).toBeNull();
    expect(replyAddressHint({ ...source, replyTo: "Sender@example.com" }, recipients)).toBeNull();
    expect(
      replyAddressHint(source, { ...recipients, cc: '"billing@example.com" <other@example.com>' }),
    ).toBeNull();
  });
});
