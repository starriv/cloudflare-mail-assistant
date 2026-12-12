import { describe, expect, it } from "vitest";
import { localizeValidationMessage } from "./index";
import { en } from "./locales/en";
import { zhCN } from "./locales/zh-CN";
import { zhTW } from "./locales/zh-TW";

function placeholders(value: unknown): unknown {
  if (typeof value === "string") {
    expect(value.trim().length).toBeGreaterThan(0);
    return (value.match(/{{[^{}]+}}/g) ?? []).sort();
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, v]) => [key, placeholders(v)]),
  );
}
describe("三语文案", () => {
  it("词条和替换参数完全对齐", () => {
    const expected = placeholders(zhCN);
    expect(placeholders(zhTW)).toEqual(expected);
    expect(placeholders(en)).toEqual(expected);
  });
  it("速览时间和邮件数量错误有对应译文", () => {
    for (const msg of ["至少 1 小时", "不超过 168 小时", "至少 5 封", "不超过 100 封"]) {
      expect(localizeValidationMessage(msg, "en")).toMatch(/^(?:Min|Max) /);
      expect(localizeValidationMessage(msg, "zh-TW")).not.toMatch(/时|过/);
    }
  });
});
