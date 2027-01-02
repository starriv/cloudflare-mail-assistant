import type { Page } from "@playwright/test";
import { messages } from "./fixtures";
import { expect, FIRST_SUBJECT, responseGate, test } from "./test";

const invoice = messages[0];
if (!invoice) throw new Error("Missing invoice fixture");
const original = { ...invoice, isRead: true };
const reader = `/dashboard/messages?id=${original.id}`;
const endpoint = `/dashboard/api/mailbox/messages/${original.id}`;
const pixel = "https://images.example.invalid/receipt.png";

test.use({ serviceWorkers: "block" });

async function interceptImages(page: Page) {
  let requests = 0;
  await page.route(pixel, async (route) => {
    requests++;
    await route.abort();
  });
  return () => requests;
}

function body(shown: boolean, source: "manual" | "ai" | "rule") {
  return Response.json({
    id: original.id,
    text: "Text version",
    html: `<p>Invoice details</p>${shown ? `<img src="${pixel}">` : ""}`,
    hasRemoteImages: true,
    remoteImagesShown: shown,
    remoteImagesDecision: { source, decision: shown ? "show" : "block" },
    attachments: [],
  });
}

async function closeReader(page: Page) {
  const drawer = page.getByRole("dialog", { name: FIRST_SUBJECT });
  await drawer.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".mail-reader")).toHaveCount(0);
}

async function blockMessage(page: Page) {
  await page.getByRole("tab", { name: "Next steps" }).click();
  await page.getByRole("button", { name: "Block", exact: true }).click();
}

test("blocking revokes cached automatic images across format changes and reopening", async ({
  page,
  mail,
}) => {
  const requests = await interceptImages(page);
  const blocked = { ...original, action: "quarantine", syncSeq: original.syncSeq + 1 };
  let quarantined = false;
  mail.tamper = (path) => {
    if (path === endpoint) return Response.json(quarantined ? blocked : original);
    if (path === `${endpoint}/feedback`) {
      quarantined = true;
      return Response.json({ message: blocked, senderRule: null });
    }
    if (path === `${endpoint}/body`) {
      if (
        mail
          .requests("GET", /\/body\?/)
          .at(-1)
          ?.path.endsWith("remoteImages=1")
      )
        return body(true, "manual");
      return quarantined ? body(false, "rule") : body(true, "ai");
    }
  };

  await page.goto(mail.origin + reader);
  await expect.poll(requests).toBeGreaterThan(0);
  const before = requests();
  await blockMessage(page);
  const notice = page.getByText(/Remote images are blocked for quarantined/);
  await expect(notice).toBeVisible();
  await page.getByRole("tab", { name: "Plain Text" }).click();
  await page.getByRole("tab", { name: "Formatted" }).click();
  await closeReader(page);
  await page.getByText(FIRST_SUBJECT, { exact: true }).first().click();
  await expect(notice).toBeVisible();
  const frame = page.frameLocator("iframe.mail-html");
  await expect(frame.getByText("Invoice details")).toBeVisible();
  await expect(frame.locator("img[src]")).toHaveCount(0);
  expect(requests()).toBe(before);
  await page.getByRole("button", { name: "Load images" }).click();
  await expect.poll(requests).toBeGreaterThan(before);
});

test("a new phishing classification revokes manual approval even if the body response still allows images", async ({
  page,
  mail,
}) => {
  const requests = await interceptImages(page);
  mail.tamper = (path) => {
    if (path === endpoint) return Response.json(original);
    if (path === `${endpoint}/feedback`) {
      return Response.json({
        message: { ...original, action: "inbox", category: "phishing" },
        senderRule: null,
      });
    }
    if (path === `${endpoint}/body`) {
      if (
        mail
          .requests("GET", /\/body\?/)
          .at(-1)
          ?.path.endsWith("remoteImages=1")
      )
        return body(true, "manual");
      return body(mail.requests("POST", /\/feedback$/).length > 0, "ai");
    }
  };

  await page.goto(mail.origin + reader);
  await page.getByRole("button", { name: "Load images" }).click();
  await expect.poll(requests).toBeGreaterThan(0);
  const before = requests();
  await page.getByRole("tab", { name: "Next steps" }).click();
  await page.getByRole("button", { name: "Move to Inbox" }).click();
  await expect(page.getByText(/Remote images are blocked for quarantined/)).toBeVisible();
  const frame = page.frameLocator("iframe.mail-html");
  await expect(frame.getByText("Invoice details")).toBeVisible();
  await expect(frame.locator("img[src]")).toHaveCount(0);
  expect(requests()).toBe(before);
});

for (const failure of [
  "expired archive",
  "failed body refresh",
  "failed detail refresh",
] as const) {
  test(`a cached image notice and format selector disappear after ${failure}`, async ({
    page,
    mail,
  }) => {
    const requests = await interceptImages(page);
    let expired = false;
    mail.tamper = (path) => {
      if (path === endpoint)
        return expired && failure === "failed detail refresh"
          ? Response.json({ error: "Message missing" }, { status: 404 })
          : Response.json(original);
      if (path === `${endpoint}/feedback`) {
        return Response.json({
          message: { ...original, action: "inbox", hasRaw: false },
          senderRule: null,
        });
      }
      if (path === `${endpoint}/body`) {
        return expired && failure === "failed body refresh"
          ? Response.json({ error: "Archive missing" }, { status: 404 })
          : body(true, "ai");
      }
    };
    await page.goto(mail.origin + reader);
    await expect.poll(requests).toBeGreaterThan(0);
    const before = requests();
    if (failure === "expired archive") {
      await page.getByRole("tab", { name: "Next steps" }).click();
      await page.getByRole("button", { name: "Move to Inbox" }).click();
      await expect(page.getByText(/Raw .eml was not archived/)).toBeVisible();
    } else {
      await closeReader(page);
      expired = true;
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await page.getByText(FIRST_SUBJECT, { exact: true }).first().click();
      await expect(
        page.getByText(failure === "failed body refresh" ? "Archive missing" : "Message missing"),
      ).toBeVisible();
    }
    await expect(page.getByText("AI loaded remote images")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Hide images" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Formatted" })).toHaveCount(0);
    await expect(page.locator("iframe.mail-html")).toHaveCount(0);
    expect(requests()).toBe(before);
  });
}

async function delayAutoRead(page: Page, origin: string) {
  const read = responseGate();
  await page.route(origin + endpoint, async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await read.wait;
    await route.fulfill({ json: { ...original, syncSeq: original.syncSeq + 1 } });
  });
  return read;
}

test("a pending block survives reopening and a late auto-read response cannot undo it", async ({
  page,
  mail,
}) => {
  const requests = await interceptImages(page);
  const blocked = { ...original, action: "quarantine", syncSeq: original.syncSeq + 2 };
  let quarantined = false;
  mail.tamper = (path) => {
    if (path === endpoint) return Response.json(quarantined ? blocked : invoice);
    if (path === `${endpoint}/body`) return quarantined ? body(false, "rule") : body(true, "ai");
  };
  const read = await delayAutoRead(page, mail.origin);
  const block = responseGate();
  await page.route(`${mail.origin}${endpoint}/feedback`, async (route) => {
    await block.wait;
    quarantined = true;
    await route.fulfill({ json: { message: blocked, senderRule: null } });
  });
  try {
    await page.goto(mail.origin + reader);
    await expect.poll(requests).toBeGreaterThan(0);
    const before = requests();
    await blockMessage(page);
    await closeReader(page);
    await page.getByText(FIRST_SUBJECT, { exact: true }).first().click();
    await expect(page.getByText("Parsing archived message…")).toBeVisible();
    await expect(page.locator("iframe.mail-html")).toHaveCount(0);
    block.release();
    const notice = page.getByText(/Remote images are blocked for quarantined/);
    await expect(notice).toBeVisible();
    const readComplete = page.waitForResponse((res) => res.request().method() === "PATCH");
    read.release();
    await readComplete;
    await closeReader(page);
    await page.getByText(FIRST_SUBJECT, { exact: true }).first().click();
    await expect(notice).toBeVisible();
    expect(requests()).toBe(before);
  } finally {
    read.release();
    block.release();
  }
});

for (const failure of ["deleted", "lost response"] as const) {
  test(`an unconfirmed block rechecks the message before displaying cached images (${failure})`, async ({
    page,
    mail,
  }) => {
    const requests = await interceptImages(page);
    const read = await delayAutoRead(page, mail.origin);
    const recheck = responseGate();
    let changed = false;
    if (failure === "lost response") mail.drop = /POST .*\/feedback$/;
    mail.tamper = async (path) => {
      if (path === endpoint) {
        if (!changed) return Response.json(invoice);
        if (failure === "deleted")
          return Response.json({ error: "Message missing" }, { status: 404 });
        await recheck.wait;
        return Response.json({ ...original, action: "quarantine", syncSeq: original.syncSeq + 2 });
      }
      if (path === `${endpoint}/feedback`) {
        changed = true;
        return Response.json({ message: null, senderRule: null });
      }
      if (path === `${endpoint}/body`) return changed ? body(false, "rule") : body(true, "ai");
    };
    await page.goto(mail.origin + reader);
    await expect.poll(requests).toBeGreaterThan(0);
    const before = requests();
    try {
      await blockMessage(page);
      await expect.poll(() => mail.requests("GET", /\/mailbox\/messages\/[^/]+$/).length).toBe(2);
      if (failure === "deleted") await expect(page.getByText("Message missing")).toBeVisible();

      // The read PATCH arrives after a 404, or while the replacement GET is
      // still in flight. Wait for its list invalidation before releasing the GET.
      const refreshed = page.waitForResponse(
        (res) => new URL(res.url()).pathname === "/dashboard/api/mailbox/messages",
      );
      read.release();
      await refreshed;
      await expect(page.locator("iframe.mail-html")).toHaveCount(0);
    } finally {
      read.release();
      recheck.release();
    }
    if (failure === "deleted") {
      await expect(page.getByText("Message missing")).toBeVisible();
    } else {
      await expect(page.getByText(/Remote images are blocked for quarantined/)).toBeVisible();
      await expect(
        page.frameLocator("iframe.mail-html").getByText("Invoice details"),
      ).toBeVisible();
    }
    expect(requests()).toBe(before);
  });
}

test("refocusing the inbox keeps the open message frame and its images intact", async ({
  page,
  mail,
}) => {
  const requests = await interceptImages(page);
  mail.tamper = (path) => {
    if (path === endpoint) return Response.json(original);
    if (path === `${endpoint}/body`) return body(true, "ai");
  };
  const now = Date.now();
  await page.clock.setFixedTime(now);
  await page.goto(mail.origin + reader);
  await expect.poll(requests).toBeGreaterThan(0);
  const before = requests();
  const frame = page.locator("iframe.mail-html");
  await frame.evaluate((el) => el.setAttribute("data-opened", "true"));
  await page.clock.setFixedTime(now + 60_000);
  const refreshed = page.waitForResponse(
    (res) => new URL(res.url()).pathname === "/dashboard/api/mailbox/messages",
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
  );
  await refreshed;
  await expect(frame).toHaveAttribute("data-opened", "true");
  await expect.poll(() => mail.requests("GET", /\/mailbox\/messages\/[^/]+$/).length).toBe(2);
  expect(mail.requests("GET", /\/body\?/)).toHaveLength(1);
  expect(requests()).toBe(before);
});

test("a remote block revokes images even if the user restores HTML while the check is in flight", async ({
  page,
  mail,
}) => {
  const requests = await interceptImages(page);
  const pending = { ...original, followUp: "pending" };
  const blocked = {
    ...pending,
    followUp: "done",
    action: "quarantine",
    syncSeq: pending.syncSeq + 1,
  };
  const check = responseGate();
  let changed = false;
  mail.tamper = async (path) => {
    if (path === "/dashboard/api/mailbox/messages")
      return Response.json({ items: [changed ? blocked : pending], nextCursor: null });
    if (path === endpoint) {
      if (changed) await check.wait;
      return Response.json(changed ? blocked : pending);
    }
    if (path === `${endpoint}/body`) return changed ? body(false, "rule") : body(true, "ai");
  };

  const now = Date.now();
  await page.clock.setFixedTime(now);
  await page.goto(`${mail.origin}${reader}&view=all`);
  await expect.poll(requests).toBeGreaterThan(0);
  const before = requests();
  await page.getByRole("tab", { name: "Plain Text" }).click();
  await expect(page.locator("iframe.mail-html")).toHaveCount(0);
  changed = true;
  try {
    await page.clock.setFixedTime(now + 60_000);
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    await expect(page.locator('[data-mailbox] [data-follow-up="done"]')).toHaveCount(1);
    await page.getByRole("tab", { name: "Formatted" }).click();
    await expect(page.getByText("Parsing archived message…")).toBeVisible();
    await expect(page.locator("iframe.mail-html")).toHaveCount(0);
  } finally {
    check.release();
  }
  const drawer = page.getByRole("dialog");
  await expect(drawer.locator('[data-follow-up="done"]')).toBeVisible();
  await expect(drawer.getByText(/Remote images are blocked for quarantined/)).toBeVisible();
  await expect(page.frameLocator("iframe.mail-html").getByText("Invoice details")).toBeVisible();
  expect(requests()).toBe(before);
});

test("losing a block response refreshes the priority list without an auto-read write", async ({
  page,
  mail,
}) => {
  let changed = false;
  // Drop the response after the server applied the write, without triggering
  // Chromium's automatic retries on a reset keep-alive socket.
  await page.route(`${mail.origin}${endpoint}/feedback`, async (route) => {
    await route.fetch();
    await route.abort();
  });
  mail.tamper = (path) => {
    if (path === "/dashboard/api/mailbox/messages")
      return Response.json({ items: changed ? [] : [original], nextCursor: null });
    if (path === endpoint)
      return Response.json(
        changed ? { ...original, action: "quarantine", syncSeq: original.syncSeq + 1 } : original,
      );
    if (path === `${endpoint}/feedback`) {
      changed = true;
      return Response.json({ message: null, senderRule: null });
    }
    if (path === `${endpoint}/body`) return body(false, changed ? "rule" : "ai");
  };
  await page.goto(mail.origin + reader);
  await expect(page.locator("[data-mail-subject]")).toHaveCount(1);
  await blockMessage(page);
  await expect(page.getByText(/Remote images are blocked for quarantined/)).toBeVisible();
  await closeReader(page);
  await expect(page.getByText("No priority messages", { exact: true })).toBeVisible();
  expect(mail.requests("PATCH", /messages\//)).toHaveLength(0);
  expect(mail.requests("POST", /\/feedback$/)).toHaveLength(1);
});

test("returning to HTML rechecks remote image permission without leaving the window", async ({
  page,
  mail,
}) => {
  const requests = await interceptImages(page);
  let blocked = false;
  mail.tamper = (path) => {
    if (path === endpoint)
      return Response.json(
        blocked ? { ...original, action: "quarantine", syncSeq: original.syncSeq + 1 } : original,
      );
    if (path === `${endpoint}/body`) return blocked ? body(false, "rule") : body(true, "ai");
  };
  await page.goto(mail.origin + reader);
  await expect.poll(requests).toBeGreaterThan(0);
  const before = requests();
  await page.getByRole("tab", { name: "Plain Text" }).click();
  blocked = true;
  await page.getByRole("tab", { name: "Formatted" }).click();
  await expect(page.getByText(/Remote images are blocked for quarantined/)).toBeVisible();
  await expect(page.frameLocator("iframe.mail-html").getByText("Invoice details")).toBeVisible();
  expect(requests()).toBe(before);
});
