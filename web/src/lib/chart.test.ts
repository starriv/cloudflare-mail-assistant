import { describe, expect, it } from "vitest";
import { dailyRows, labelEvery, niceScale, showDayLabel } from "./chart";
import { createDateFormatters } from "./format";

const { dayKey } = createDateFormatters("Asia/Shanghai");

describe("dailyRows", () => {
  it("补齐没有数据的日期并按处理方式累加", () => {
    const rows = dailyRows(
      [
        { day: "2026-11-30", action: "forward", count: 2 },
        { day: "2026-11-30", action: "quarantine", count: 1 },
        { day: "2026-11-28", action: "digest", count: 5 },
        { day: "2026-10-01", action: "digest", count: 9 },
      ],
      3,
      "2026-11-30T04:00:00Z",
      dayKey,
    );
    expect(rows).toEqual([
      { day: "2026-11-28", forward: 0, digest: 5, quarantine: 0, total: 5 },
      { day: "2026-11-29", forward: 0, digest: 0, quarantine: 0, total: 0 },
      { day: "2026-11-30", forward: 2, digest: 0, quarantine: 1, total: 3 },
    ]);
  });

  it("按服务端时区划分日期", () => {
    const rows = dailyRows([], 1, "2026-11-29T17:00:00Z", dayKey);
    expect(rows[0]?.day).toBe("2026-11-30");
  });
});

describe("niceScale", () => {
  it("刻度都是整数", () => {
    expect(niceScale(0)).toEqual({ step: 1, max: 1, ticks: [0, 1] });
    expect(niceScale(3).ticks).toEqual([0, 1, 2, 3]);
    expect(niceScale(37)).toEqual({ step: 10, max: 40, ticks: [0, 10, 20, 30, 40] });
  });
});

describe("labelEvery", () => {
  it("天数越多标签越稀", () => {
    expect(labelEvery(7)).toBe(1);
    expect(labelEvery(30)).toBe(5);
  });

  it("从今天往前等距标注，今天一定有标签", () => {
    const shown = Array.from({ length: 30 }, (_, i) => i).filter((i) => showDayLabel(i, 30));
    expect(shown).toEqual([4, 9, 14, 19, 24, 29]);
  });
});
