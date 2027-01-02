import { messages } from "./fixtures";
import { expect, FIRST_SUBJECT, responseGate, test } from "./test";

test.use({ reducedMotion: "reduce", serviceWorkers: "block" });

const list = "/dashboard/api/mailbox/messages";
const invoice = messages[0];
if (!invoice) throw new Error("Missing invoice fixture");
const pending = { ...invoice, followUp: "pending", isRead: true };
const done = { ...pending, followUp: "done", syncSeq: pending.syncSeq + 1 };
const endpoint = `${list}/${pending.id}`;
const reader = `/dashboard/messages?view=all&id=${pending.id}`;

test("a delayed initial list cannot restore a completed row in the Pending filter", async ({
  page,
  mail,
}) => {
  const first = responseGate();
  let completed = false;
  mail.tamper = async (path, request) => {
    if (path === list) {
      const items = completed ? [] : [pending];
      if (!completed) await first.wait;
      return Response.json({ items, nextCursor: null });
    }
    if (path === endpoint) {
      if (request.method === "PATCH") completed = true;
      return Response.json(completed ? done : pending);
    }
  };
  const drawer = page.getByRole("dialog");
  try {
    await page.goto(`${mail.origin}${reader}&followUp=pending`);
    await drawer.locator('[data-follow-up="pending"]').click();
    await page.getByRole("menuitem", { name: "Mark as done" }).click();
    await expect(drawer.locator('[data-follow-up="done"]')).toBeVisible();
  } finally {
    first.release();
  }
  await expect(drawer.locator('[data-follow-up="done"]')).toBeEnabled();
  await drawer.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByText("No pending follow-ups in this view")).toBeVisible();
  expect(mail.requests("GET", /mailbox\/messages\?/)).toHaveLength(2);
});

test("a metadata recheck started before completion cannot roll back the reader", async ({
  page,
  mail,
}) => {
  const stale = responseGate();
  let completed = false;
  let reads = 0;
  mail.tamper = (path) => {
    if (path === list)
      return Response.json({ items: [completed ? done : pending], nextCursor: null });
  };
  // Delay in Playwright so Chrome can issue a PATCH to the same URL concurrently.
  await page.route(mail.origin + endpoint, async (route) => {
    if (route.request().method() === "PATCH") completed = true;
    const json = completed ? done : pending;
    if (route.request().method() === "GET" && ++reads === 2) await stale.wait;
    await route.fulfill({ json });
  });
  const drawer = page.getByRole("dialog");
  await page.goto(mail.origin + reader);
  await expect(drawer.locator('[data-follow-up="pending"]')).toBeVisible();
  try {
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    await expect.poll(() => reads).toBe(2);
    await drawer.locator('[data-follow-up="pending"]').click();
    await page.getByRole("menuitem", { name: "Mark as done" }).click();
    await expect(page.locator('[data-mailbox] [data-follow-up="done"]')).toHaveCount(1);
  } finally {
    stale.release();
  }
  await expect(drawer.locator('[data-follow-up="done"]')).toBeEnabled();
  expect(reads).toBe(3);
});

for (const status of [404, 410]) {
  test(`history cannot restore cached details or actions for deleted mail (${status})`, async ({
    page,
    mail,
  }) => {
    let deleted = false;
    const check = responseGate();
    mail.tamper = async (path) => {
      if (path === list)
        return Response.json({ items: deleted ? [] : [pending], nextCursor: null });
      if (path === endpoint) {
        if (!deleted) return Response.json(pending);
        await check.wait;
        return Response.json({ error: "Message deleted" }, { status });
      }
    };
    await page.goto(`${mail.origin}/dashboard/messages?view=all`);
    await page.locator("[data-mail-subject]").click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.locator("iframe.mail-html")).toBeVisible();
    await page.goBack();
    await expect(drawer).toHaveCount(0);
    deleted = true;
    try {
      await page.goForward();
      await expect(drawer).toBeVisible();
      await expect(drawer.locator("[data-follow-up], a[download], iframe")).toHaveCount(0);
    } finally {
      check.release();
    }
    await expect(drawer.getByText("Message deleted")).toBeVisible();
    await expect(drawer.getByText(FIRST_SUBJECT)).toHaveCount(0);
    await expect(drawer.getByRole("tab")).toHaveCount(0);
    await expect(drawer.getByRole("button", { name: "Reply", exact: true })).toHaveCount(0);
    await expect(drawer.locator("[data-follow-up], a[download], iframe")).toHaveCount(0);
    await expect(page.locator("[data-mail-subject]")).toHaveCount(0);
    expect(mail.requests("GET", /\/body\?/)).toHaveLength(1);
    expect(mail.requests("PATCH", /messages\//)).toHaveLength(0);
  });
}

test("switching between visible windows rechecks the message and its still-fresh list", async ({
  page,
  mail,
}) => {
  let current = pending;
  mail.tamper = (path) => {
    if (path === list) return Response.json({ items: [current], nextCursor: null });
    if (path === endpoint) return Response.json(current);
  };
  await page.goto(mail.origin + reader);
  await expect(page.getByRole("dialog").locator('[data-follow-up="pending"]')).toBeVisible();
  await expect(page.locator('[data-mailbox] [data-follow-up="pending"]')).toHaveCount(1);
  current = done;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("dialog").locator('[data-follow-up="done"]')).toBeVisible();
  await expect(page.locator('[data-mailbox] [data-follow-up="done"]')).toHaveCount(1);
});

test("a deleted item disappears from the list even on its first opening", async ({
  page,
  mail,
}) => {
  let deleted = false;
  mail.tamper = (path) => {
    if (path === list) return Response.json({ items: deleted ? [] : [pending], nextCursor: null });
    if (path === endpoint) return Response.json({ error: "Message deleted" }, { status: 404 });
  };
  await page.goto(`${mail.origin}/dashboard/messages`);
  const row = page.locator("[data-mail-subject]");
  await expect(row).toBeVisible();
  deleted = true;
  await row.click();
  await expect(page.getByRole("dialog").getByText("Message deleted")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(mail.requests("GET", /\/body\?/)).toHaveLength(0);
});

test("a temporary failure hides stale mail but preserves the reply instructions and tone on retry", async ({
  page,
  mail,
}) => {
  let failed = false;
  mail.tamper = (path) => {
    if (path === endpoint)
      return failed
        ? Response.json({ error: "Try later" }, { status: 503 })
        : Response.json(pending);
  };
  await page.goto(mail.origin + reader);
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("tab", { name: "AI reply" }).click();
  const input = drawer.getByRole("textbox", { name: "Reply instructions" });
  const tone = drawer.getByRole("button", { name: "Friendly" });
  await input.fill("Confirm Friday");
  await tone.click();
  failed = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(drawer.getByText("Try later")).toBeVisible({ timeout: 12_000 });
  await expect(input).toBeHidden();
  await expect(drawer.locator("[data-follow-up]")).toBeHidden();
  await expect(drawer.getByRole("button", { name: "Reply", exact: true })).toHaveCount(0);
  failed = false;
  await drawer.getByRole("button", { name: "Retry" }).click();
  await expect(input).toBeVisible();
  await expect(input).toHaveValue("Confirm Friday");
  await expect(tone).toHaveAttribute("aria-pressed", "true");
  expect(mail.requests("POST", /ai-draft/)).toHaveLength(0);
});
