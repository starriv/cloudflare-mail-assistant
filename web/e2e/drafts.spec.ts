import type { Page } from "@playwright/test";
import { messages } from "./fixtures";
import type { MailServer } from "./server";
import { compose, expect, openInbox, test } from "./test";

const DRAFTS = /\/mailbox\/drafts$/;
const DRAFT = /\/mailbox\/drafts\/[^/]+$/;

const onlyDraft = (mail: MailServer) => [...mail.drafts.values()][0] ?? {};

async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("a pause saves one draft on the server and never interrupts typing", async ({
  page,
  mail,
}) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Autosaved subject");
  const body = editor.getByLabel(/^Message/);
  mail.delayed = /\/mailbox\/drafts/;
  await body.pressSequentially("First thought.");
  await expect.poll(() => mail.requests("POST", DRAFTS).length).toBe(1);
  await body.pressSequentially(" Second thought.");
  await expect(body).toBeFocused();
  await expect(body).toHaveValue("First thought. Second thought.");
  await expect(editor.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(mail.drafts.size).toBe(1);
  expect(onlyDraft(mail)).toMatchObject({
    subject: "Autosaved subject",
    textBody: "First thought. Second thought.",
  });
  expect(mail.requests("POST", DRAFTS)).toHaveLength(1);
  const local = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(local).not.toContain("thought");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(page.getByText("Draft saved")).toBeVisible();
});

test("opening the editor without writing leaves no draft", async ({ page, mail }) => {
  await openInbox(page, mail);
  const editor = await compose(page, "");
  await setHidden(page, true);
  await page.waitForTimeout(2_500);
  await editor.getByRole("button", { name: "Close" }).click();
  await expect(editor).toHaveCount(0);
  expect(mail.drafts.size).toBe(0);
});

test("switching away saves at once", async ({ page, mail }) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Before the switch");
  await editor.getByLabel(/^Message/).fill("Unfinished");
  await setHidden(page, true);
  await expect.poll(() => onlyDraft(mail).textBody, { timeout: 1_000 }).toBe("Unfinished");
});

test("a lost reply never creates a second draft", async ({ page, mail }) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Only one draft");
  mail.drop = /^POST .*\/drafts$/;
  await expect(editor.getByText("Not saved automatically yet")).toBeVisible();
  mail.drop = null;
  await editor.getByLabel(/^Message/).fill("Written while reconnecting");
  await setHidden(page, true);
  await expect(editor.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(mail.drafts.size).toBe(1);
  expect(onlyDraft(mail).textBody).toBe("Written while reconnecting");
});

test("a draft saved after an unconfirmed send is not sent again", async ({ page, mail }) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Sent once");
  await editor.getByLabel(/^To/).fill("mina@fabrikam.example");
  mail.drop = /^POST .*\/send$/;
  await editor.getByRole("button", { name: /Send/ }).click();
  await expect(editor.getByRole("alert")).toContainText("Retrying won’t send it twice");
  await expect.poll(() => mail.drafts.size).toBe(1);
  mail.drop = null;
  await editor.getByRole("button", { name: /Send/ }).click();
  await expect(editor).toHaveCount(0);
  await expect.poll(() => mail.drafts.size).toBe(0);
  expect(mail.sent).toHaveLength(1);
});

test("sending during an automatic save uses that draft", async ({ page, mail }) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Quick send");
  await editor.getByLabel(/^To/).fill("mina@fabrikam.example");
  mail.delayed = /\/mailbox\/drafts$/;
  await expect.poll(() => mail.requests("POST", DRAFTS).length).toBe(1);
  await editor.getByRole("button", { name: /Send/ }).click();
  await expect(editor).toHaveCount(0);
  expect(mail.sent).toHaveLength(1);
  expect(mail.drafts.size).toBe(0);
});

test("discarding during the first save removes the draft", async ({ page, mail }) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Unwanted");
  mail.delay = 1_500;
  await expect.poll(() => mail.requests("POST", DRAFTS).length).toBe(1);
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard changes" }).click();
  await expect(editor).toHaveCount(0);
  await expect.poll(() => mail.requests("DELETE", DRAFT).length).toBe(1);
  await expect.poll(() => mail.drafts.size).toBe(0);
});

test("an incomplete address stays in the editor while the rest is saved", async ({
  page,
  mail,
}) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Partial");
  await editor.getByLabel(/^To/).fill("mina@fabrikam.example, leo@");
  await expect.poll(() => onlyDraft(mail).subject).toBe("Partial");
  expect(onlyDraft(mail).to).toEqual([]);
  await expect(editor.getByLabel(/^To/)).toHaveValue("mina@fabrikam.example, leo@");
  await expect(editor.getByRole("button", { name: "Save changes" })).toBeEnabled();
});

function seedReplyDraft(mail: MailServer, standalone = false) {
  const original = messages[0];
  if (!original) throw new Error("Missing invoice fixture");
  const path = `/dashboard/api/mailbox/messages/${original.id}`;
  const replyTo = "replies@northwind.example";
  const subject = "Saved reply";
  mail.drafts.set("saved-reply", {
    id: "saved-reply",
    replyToMessageId: standalone ? null : original.id,
    to: [{ address: replyTo }],
    cc: [],
    bcc: [],
    attachments: [],
    subject,
    textBody: "My previous edits",
    updatedAt: new Date().toISOString(),
  });
  return { original, path, replyTo, subject };
}

for (const source of ["inbound", "outbound", "missing", "standalone"] as const) {
  test(`reopening a draft checks the Reply-To address against its source (${source})`, async ({
    page,
    mail,
  }) => {
    const { original, path, replyTo, subject } = seedReplyDraft(mail, source === "standalone");
    mail.tamper = (url) => {
      if (url !== path) return;
      if (source === "missing") return Response.json({ error: "Not found" }, { status: 404 });
      return Response.json({ ...original, direction: source, replyTo });
    };

    await page.goto(`${mail.origin}/dashboard/sent?tab=drafts`);
    await page.getByRole("button", { name: subject, exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit draft" });
    const hint = editor.getByText(/requested replies at a different address/);
    const to = editor.getByLabel(/^To/);
    await expect(to).toHaveValue(replyTo);
    await expect(editor.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await expect(editor.getByLabel(/^Message/)).toHaveValue("My previous edits");
    if (source === "inbound") {
      await expect(hint).toContainText(original.fromAddress);
      await expect(hint).toContainText(replyTo);
      await to.fill(original.fromAddress);
      await expect(hint).toHaveCount(0);
      for (const field of ["Cc", "Bcc"]) {
        await editor.getByRole("button", { name: `Add ${field}`, exact: true }).click();
        const input = editor.getByLabel(field, { exact: true });
        await input.fill(`Billing <${replyTo.toUpperCase()}>`);
        await expect(hint).toBeVisible();
        await expect(input).toHaveAccessibleDescription(/requested replies at a different address/);
        await input.fill("");
        await expect(hint).toHaveCount(0);
      }
      await to.fill(`${original.fromAddress}, Billing <${replyTo.toUpperCase()}>`);
      await expect(hint).toBeVisible();
    } else {
      await expect(hint).toHaveCount(0);
    }
    await expect(editor.getByText(/original message is no longer available/)).toHaveCount(
      source === "missing" ? 1 : 0,
    );
    expect(mail.requests("GET", /\/mailbox\/messages\/[^/]+$/)).toHaveLength(
      source === "standalone" ? 0 : 1,
    );
    expect(mail.requests("PATCH", /\/mailbox\/messages\//)).toHaveLength(0);
    expect(mail.requests("GET", /\/body\?/)).toHaveLength(0);
  });
}

for (const failure of ["503", "network"] as const) {
  test(`a failed Reply-To check blocks sending but permits editing and retry (${failure})`, async ({
    page,
    mail,
  }) => {
    const { original, path, replyTo, subject } = seedReplyDraft(mail);
    if (failure === "network") mail.drop = /^GET .*\/mailbox\/messages\/[^/]+$/;
    mail.tamper = (url) => {
      if (url === path) return Response.json({ error: "Unavailable" }, { status: 503 });
    };
    await page.goto(`${mail.origin}/dashboard/sent?tab=drafts`);
    await page.getByRole("button", { name: subject, exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit draft" });
    const send = editor.getByRole("button", { name: "Send", exact: true });
    await expect(editor.getByText(/Checking the original reply address/)).toBeVisible();
    await expect(send).toBeDisabled();
    const alert = editor.getByRole("alert").filter({ hasText: /Couldn't check the original/ });
    await expect(alert).toBeVisible({ timeout: 12_000 });
    await expect(send).toBeDisabled();
    const body = editor.getByLabel(/^Message/);
    await body.fill("Still editing");
    await expect.poll(() => onlyDraft(mail).textBody).toBe("Still editing");
    await expect(send).toBeDisabled();
    mail.drop = null;
    mail.tamper = (url) => {
      if (url === path) return Response.json({ ...original, replyTo });
    };
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(editor.getByText(/requested replies at a different address/)).toContainText(
      replyTo,
    );
    await expect(alert).toHaveCount(0);
    await expect(send).toBeEnabled();
    await expect(body).toHaveValue("Still editing");
    expect(mail.sent).toHaveLength(0);
  });
}

test("a changed Bcc blocks a stale draft until it is reopened and reviewed", async ({
  page,
  mail,
}) => {
  const { subject, replyTo } = seedReplyDraft(mail, true);
  await page.goto(`${mail.origin}/dashboard/sent?tab=drafts`);
  const open = page.getByRole("button", { name: subject, exact: true });
  await open.click();
  const editor = page.getByRole("dialog", { name: "Edit draft" });
  const send = editor.getByRole("button", { name: "Send", exact: true });
  await expect(editor.getByLabel(/^To/)).toHaveValue(replyTo);
  const bcc = [{ address: "other@northwind.example" }];
  mail.drafts.set("saved-reply", { ...onlyDraft(mail), bcc });
  const endpoint = /\/drafts\/saved-reply\/send$/;
  mail.tamper = (path) => {
    if (endpoint.test(path)) {
      return Response.json(
        { error: "Conflict", reason: "DRAFT_RECIPIENTS_CHANGED" },
        { status: 409 },
      );
    }
  };
  await send.click();
  await expect(editor.getByRole("alert")).toContainText("Reopen the draft");
  await expect(send).toBeDisabled();
  await expect(editor.getByLabel(/^Message/)).toBeDisabled();
  expect(mail.sent).toHaveLength(0);
  expect(mail.requests("PATCH", DRAFT)).toHaveLength(0);
  const recipients = { to: [{ address: replyTo }], cc: [], bcc: [] };
  expect(JSON.parse(mail.requests("POST", endpoint)[0]?.body ?? "{}")).toEqual({
    expectedRecipients: recipients,
  });

  mail.tamper = null;
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await open.click();
  await expect(editor.getByLabel("Bcc", { exact: true })).toHaveValue("other@northwind.example");
  await send.click();
  await expect(editor).toHaveCount(0);
  expect(JSON.parse(mail.requests("POST", endpoint)[1]?.body ?? "{}")).toEqual({
    expectedRecipients: { ...recipients, bcc },
  });
  expect(mail.sent).toHaveLength(1);
});

test("automatic saving never replaces an HTML version", async ({ page, mail }) => {
  mail.drafts.set("draft-html", {
    id: "draft-html",
    to: [],
    cc: [],
    bcc: [],
    attachments: [],
    subject: "Newsletter",
    textBody: "Plain",
    htmlBody: "<b>Rich</b>",
    updatedAt: new Date().toISOString(),
  });
  await page.goto(`${mail.origin}/dashboard/sent?tab=drafts`);
  await page.getByRole("button", { name: "Newsletter", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit draft" });
  await editor.getByLabel(/^Subject/).fill("Newsletter 2");
  await editor.getByLabel(/^Message/).fill("Changed");
  await expect.poll(() => onlyDraft(mail).subject).toBe("Newsletter 2");
  expect(onlyDraft(mail)).toMatchObject({ textBody: "Plain", htmlBody: "<b>Rich</b>" });
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(onlyDraft(mail)).toMatchObject({ textBody: "Changed", htmlBody: null });
  mail.delay = 1_000;
  await editor.getByLabel(/^Message/).fill("Changed again");
  await expect(editor.getByRole("button", { name: "Save changes" })).toBeVisible();
  await expect(editor.getByRole("button", { name: "Saved" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await page.getByRole("button", { name: "Newsletter 2", exact: true }).click();
  await expect(editor.getByLabel(/^Message/)).toHaveValue("Changed again");
});

test("an expired session keeps a saved draft open", async ({ page, mail, context, signIn }) => {
  await openInbox(page, mail);
  const editor = await compose(page, "Still here");
  await expect(editor.getByRole("button", { name: "Saved" })).toBeVisible();
  await context.clearCookies();
  await editor.getByLabel(/^Message/).fill("Later edit");
  await expect(editor.getByRole("link", { name: "Sign in" })).toBeVisible();
  await signIn();
  await setHidden(page, false);
  await expect(editor.getByRole("button", { name: "Saved" })).toBeVisible();
  await expect(editor.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  expect(onlyDraft(mail).textBody).toBe("Later edit");
});
