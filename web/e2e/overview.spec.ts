import type { StatsResponse } from "@server/dashboard/contract";
import { counts } from "./fixtures";
import { expect, responseGate, test } from "./test";

const stats: StatsResponse = {
  range: "7d",
  generatedAt: "2026-12-30T08:00:00.000Z",
  timezone: "Asia/Shanghai",
  total: 7,
  unread: 4,
  byAction: { forward: 3, inbox: 4, quarantine: 0 },
  byCategory: [{ category: "personal", count: 7 }],
  byPath: [{ path: "clairic", count: 7 }],
  escalated: 2,
  fallback: 0,
  daily: [
    { day: "2026-12-30", action: "forward", count: 3 },
    { day: "2026-12-30", action: "inbox", count: 4 },
  ],
  glanceSummary: {
    enabled: true,
    status: "ready",
    windowHours: 24,
    windowMaxMessages: 50,
    unreadInWindow: 2,
    openTodos: 1,
    importantCount: 1,
    lastSucceededAt: null,
    updatedAt: null,
    lastError: null,
  },
};
const endpoint = "/dashboard/api/stats";
const list = "/dashboard/api/mailbox/messages";
test.use({ reducedMotion: "reduce" });

test.beforeEach(async ({ mail }) => {
  mail.tamper = (path) => (path === endpoint ? Response.json(stats) : undefined);
});

test("mobile overview wakes snoozed mail on server time with the sidebar closed", async ({
  page,
  mail,
}) => {
  const now = Date.parse("2026-12-30T09:00:00Z");
  const until = new Date(now + 60_000).toISOString();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date(now - 600_000) });
  let due = false;
  mail.tamper = (path) => {
    if (path.endsWith("/mailbox/counts"))
      return Response.json({
        ...counts,
        generatedAt: due ? until : new Date(now).toISOString(),
        snoozedCount: due ? 0 : 1,
        nextSnoozedUntil: due ? null : until,
      });
    if (path === endpoint)
      return Response.json({
        ...stats,
        glanceSummary: { ...stats.glanceSummary, unreadInWindow: due ? 3 : 2 },
      });
  };
  const initialCounts = page.waitForResponse(/\/mailbox\/counts$/);
  await page.goto(`${mail.origin}/dashboard/`);
  await (await initialCounts).finished();
  const windowUnread = page
    .locator("main dl")
    .filter({ hasText: "Unread ·" })
    .locator("dd")
    .first();
  await expect(windowUnread).toHaveText("2");
  due = true;
  await page.clock.fastForward(65_000);
  await expect(windowUnread).toHaveText("3");
});

test("overview links preserve the period and apply only the chosen inbox filter", async ({
  page,
  mail,
}) => {
  await page.goto(`${mail.origin}/dashboard/`);
  const overview = page.getByRole("navigation", { name: "Incoming mail" });
  const links = overview.getByRole("link");
  await expect(links).toHaveCount(4);
  for (const [name, extra] of [
    ["Unread 4", "&unreadOnly=1"],
    ["Read 3", "&readOnly=1"],
    ["Focus 3", "&outcome=forward"],
    ["Total 7", ""],
  ] as const) {
    const link = overview.getByRole("link", { name, exact: true });
    const search = `?view=all&range=7d${extra}`;
    await expect(link).toHaveAttribute("href", `/dashboard/messages${search}`);
    const request = page.waitForRequest((r) => new URL(r.url()).pathname === list);
    await link.click();
    await expect(page).toHaveURL(`${mail.origin}/dashboard/messages${search}`);
    const params = new URL((await request).url()).searchParams;
    expect(Object.fromEntries(params)).toEqual({
      ...Object.fromEntries(new URLSearchParams(search)),
      direction: "inbound",
    });
    await page.goBack();
    await expect(overview).toBeVisible();
  }
});

test("read status is exclusive and can be removed without clearing the period", async ({
  page,
  mail,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${mail.origin}/dashboard/messages?view=all&range=7d&outcome=forward&readOnly=1`);
  const scopes = page.getByRole("button", { name: /^Remove filter ·/ });
  await expect(scopes).toHaveCount(3);
  const targets = await scopes.evaluateAll((items) =>
    items.map((item) => {
      const { x, y, width, height } = item.getBoundingClientRect();
      const hitHeight = parseFloat(getComputedStyle(item, "::before").height) || height;
      return {
        x,
        y: y - (hitHeight - height) / 2,
        right: x + width,
        bottom: y + height + (hitHeight - height) / 2,
      };
    }),
  );
  for (const [i, a] of targets.entries()) {
    for (const b of targets.slice(i + 1)) {
      expect(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y).toBe(true);
    }
  }
  const read = page.getByRole("button", { name: "Remove filter · Read only" });
  await expect(read).toBeVisible();
  await page.getByRole("button", { name: /^Filters/ }).click();
  const status = page.getByRole("tablist", { name: "Read status" });
  await expect(status.getByRole("tab", { name: "Read", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await status.getByRole("tab", { name: "Unread", exact: true }).click();
  await expect(page).toHaveURL(/outcome=forward&unreadOnly=1$/);
  await expect(read).toHaveCount(0);
  await page.getByRole("button", { name: "Remove filter · Unread only" }).click();
  await expect(page).toHaveURL(/messages\?view=all&range=7d&outcome=forward$/);
  await expect(status.getByRole("tab", { name: "All", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a range change never navigates with stale counts and shows zero as a number", async ({
  page,
  mail,
}) => {
  const gate = responseGate();
  let switching = false;
  mail.tamper = async (path) => {
    if (path !== endpoint) return;
    if (!switching) return Response.json(stats);
    await gate.wait;
    return Response.json({
      ...stats,
      range: "1d",
      total: 0,
      unread: 0,
      byAction: { forward: 0, inbox: 0, quarantine: 0 },
      daily: [],
      byCategory: [],
      byPath: [],
    });
  };
  await page.goto(`${mail.origin}/dashboard/`);
  const nav = page.getByRole("navigation", { name: "Incoming mail" });
  await expect(nav.getByRole("link")).toHaveCount(4);
  switching = true;
  try {
    await page.getByRole("tab", { name: "24h", exact: true }).click();
    await expect(page.locator("main nav a")).toHaveCount(0);
  } finally {
    gate.release();
  }
  await expect(nav.getByRole("link", { name: / 0$/ })).toHaveCount(4);
  await expect(nav.getByRole("link").last()).toHaveAttribute(
    "href",
    "/dashboard/messages?view=all&range=1d",
  );
});

test("metric surfaces have inset content, separated targets and no hover shift", async ({
  page,
  mail,
}) => {
  await page.goto(`${mail.origin}/dashboard/`);
  const nav = page.getByRole("navigation", { name: "Incoming mail" });
  const links = nav.getByRole("link");
  await expect(links).toHaveCount(4);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const boxes = await links.evaluateAll((items) =>
      items.map((item) => {
        const rect = item.getBoundingClientRect();
        if (!item.firstElementChild || !item.lastElementChild) throw new Error("Metric is empty");
        const title = item.firstElementChild.getBoundingClientRect();
        const number = item.lastElementChild.getBoundingClientRect();
        return {
          x: rect.x,
          y: rect.y,
          right: rect.right,
          leftInset: title.left - rect.left,
          topInset: title.top - rect.top,
          rightInset: rect.right - title.right,
          bottomInset: rect.bottom - number.bottom,
          overflow: item.scrollWidth - item.clientWidth,
        };
      }),
    );
    expect(new Set(boxes.map((box) => box.y)).size).toBe(width < 600 ? 2 : 1);
    for (const [index, box] of boxes.entries()) {
      expect(
        Math.min(box.topInset, box.rightInset, box.bottomInset, box.leftInset),
      ).toBeGreaterThanOrEqual(10);
      expect(box.overflow).toBeLessThanOrEqual(1);
      const prev = boxes[index - 1];
      if (prev && box.y === prev.y) expect(box.x - prev.right).toBeGreaterThanOrEqual(12);
    }
  }
  const link = links.first();
  const start = await link.boundingBox();
  const bg = () => link.evaluate((el) => getComputedStyle(el).backgroundColor);
  const normal = await bg();
  if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
    await link.hover({ position: { x: 6, y: 15 } });
    await expect.poll(bg).not.toBe(normal);
    await expect(link.locator("svg").last()).toHaveCSS("opacity", "1");
    expect(await link.boundingBox()).toEqual(start);
    await page.mouse.move(1, 1);
    await expect.poll(bg).toBe(normal);
    await link.focus();
    await page.keyboard.press("Tab");
    await expect(links.nth(1)).toBeFocused();
    await expect(links.nth(1)).toHaveCSS("outline-style", "solid");
  } else {
    await expect(link.locator("svg").last()).not.toHaveCSS("opacity", "0");
    await link.tap();
    await expect(page).toHaveURL(/unreadOnly=1$/);
  }
});

test("range and category highlights stay inside their targets, chart tooltips clear the selected bar", async ({
  page,
  mail,
}) => {
  await page.setViewportSize({ width: 1440, height: 870 });
  await page.goto(`${mail.origin}/dashboard/`);
  const period = page.getByRole("tab", { name: "30d", exact: true });
  const row = page.getByRole("link", { name: /Personal/ });
  const chart = page.getByRole("slider");
  await expect(row).toBeVisible();
  const bounds = await chart.boundingBox();
  if (!bounds) throw new Error("Chart is hidden");
  if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
    await period.hover();
    const highlight = await period.evaluate((el) => {
      const s = getComputedStyle(el, "::before");
      return [s.backgroundColor, parseFloat(s.left), parseFloat(s.top)];
    });
    expect(highlight[0]).not.toBe("rgba(0, 0, 0, 0)");
    expect(highlight[1]).toBeGreaterThan(0);
    expect(highlight[2]).toBeGreaterThan(0);
    await row.hover({ position: { x: 4, y: 5 } });
    await expect(row).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    for (const x of [2, bounds.width - 2]) {
      await chart.hover({ position: { x, y: 45 } });
      const tip = page.getByText(/^2026\/12\/(23|30) /);
      await expect(tip).toBeVisible();
      const tooltip = await tip.boundingBox();
      if (!tooltip) throw new Error("Missing tooltip");
      expect(tooltip.x).toBeGreaterThan(bounds.x);
      expect(tooltip.x + tooltip.width).toBeLessThan(bounds.x + bounds.width);
      expect(bounds.x + x < tooltip.x || bounds.x + x > tooltip.x + tooltip.width).toBe(true);
    }
  }
  await row.click({ position: { x: 5, y: 5 } });
  await expect(page).toHaveURL(/view=all&range=7d&category=personal$/);
});
