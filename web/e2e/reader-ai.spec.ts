import { messages } from "./fixtures";
import { expect, responseGate, test } from "./test";

const invoice = messages[0];
if (!invoice?.summary) throw new Error("Missing invoice fixture");
const summary = invoice.summary;
const reader = `/dashboard/messages?id=${invoice.id}`;
const endpoint = `/dashboard/api/mailbox/messages/${invoice.id}`;
const generated = { subject: "Re: Invoice 2041", textBody: "Friday works for me." };

const replyDraft = () => ({
  ...generated,
  id: "invoice-reply",
  replyToMessageId: invoice.id,
  threadId: invoice.threadId,
  to: [{ address: invoice.fromAddress }],
  cc: [],
  bcc: [],
  attachments: [],
  updatedAt: new Date().toISOString(),
});

test("analysis opens first and a reply survives switching tabs and collapsing", async ({
  page,
  mail,
}) => {
  mail.tamper = (path) => {
    if (path !== `${endpoint}/ai-draft`) return;
    const draft = replyDraft();
    mail.drafts.set(draft.id, draft);
    return Response.json({ draft, generated }, { status: 201 });
  };
  await page.goto(mail.origin + reader);
  const dialog = page.getByRole("dialog");
  const analysis = dialog.getByRole("tab", { name: "AI analysis" });
  const reply = dialog.getByRole("tab", { name: "AI reply" });
  await expect(analysis).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByText(summary)).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Amount/ })).toContainText("$128.40");
  await expect(dialog.getByRole("button", { name: /Due Date/ })).toContainText("2027-01-02");
  await expect(dialog.getByText(invoice.decisionReason)).toBeVisible();

  await reply.click();
  const instructions = dialog.getByRole("textbox", { name: "Reply instructions" });
  const create = dialog.getByRole("button", { name: "Create draft" });
  await expect(create).toBeDisabled();
  await instructions.fill("Confirm Friday");
  await dialog.getByRole("button", { name: "Friendly" }).click();
  await analysis.click();
  await expect(instructions).toBeHidden();
  await reply.click();
  await dialog.getByRole("button", { name: "Collapse assistant" }).click();
  await expect(instructions).toBeHidden();
  await dialog.getByRole("button", { name: "Expand assistant" }).click();
  await expect(reply).toHaveAttribute("aria-selected", "true");
  await expect(instructions).toHaveValue("Confirm Friday");
  await create.click();

  const editor = page.getByRole("dialog", { name: "Edit draft" });
  await expect(editor.getByLabel(/^Message/)).toHaveValue(generated.textBody);
  expect(mail.requests("POST", /\/ai-draft$/).map(({ body }) => JSON.parse(body))).toMatchObject([
    { instruction: "Confirm Friday", tone: "friendly", saveAsDraft: true },
  ]);
  expect(mail.requests("POST", /\/send$/)).toHaveLength(0);
});

for (const leave of ["switch tabs", "return early", "collapse", "generate again"] as const) {
  test(`background draft completion waits for the user (${leave})`, async ({ page, mail }) => {
    const gate = responseGate();
    mail.tamper = async (path) => {
      if (path !== `${endpoint}/ai-draft`) return;
      await gate.wait;
      const draft = replyDraft();
      if (mail.drafts.size) {
        draft.id = "second-reply";
        draft.textBody = "Thank you, but I must decline.";
      }
      mail.drafts.set(draft.id, draft);
      return Response.json(
        { draft, generated: { subject: draft.subject, textBody: draft.textBody } },
        { status: 201 },
      );
    };

    await page.goto(mail.origin + reader);
    const assistant = page.getByRole("region", { name: "Mail assistant" });
    const reply = assistant.getByRole("tab", { name: "AI reply" });
    const editor = page.getByRole("dialog", { name: "Edit draft" });
    await reply.click();
    const pending = page.waitForRequest("**/ai-draft");
    await assistant.getByRole("button", { name: "Accept" }).click();
    await pending;
    try {
      if (leave === "switch tabs" || leave === "return early") {
        await assistant.getByRole("tab", { name: "Next steps" }).click();
        if (leave === "return early") await reply.click();
      } else {
        await assistant.getByRole("button", { name: "Collapse assistant" }).click();
      }
    } finally {
      gate.release();
    }
    const draftAction = assistant.getByRole("button", { name: "Edit draft" });
    // The inactive panel can receive the result, but must not take over the screen.
    await expect(assistant.getByText("AI reply draft ready")).toHaveCount(1);
    await expect(editor).toHaveCount(0);
    if (leave === "switch tabs") {
      await expect(assistant.getByRole("radio", { name: "Only this email" })).toBeChecked();
      await reply.click();
    } else if (leave !== "return early") {
      await assistant.getByRole("button", { name: "Expand assistant" }).click();
    }
    await expect(draftAction).toBeVisible();
    if (leave === "generate again") {
      await assistant.getByRole("button", { name: "Decline" }).click();
      await expect(editor.getByLabel(/^Message/)).toHaveValue("Thank you, but I must decline.");
      await editor.getByRole("button", { name: "Close", exact: true }).click();
      await expect(editor).toHaveCount(0);
      await expect(reply).toBeVisible();
      await expect(draftAction).toHaveCount(0);
      expect(mail.drafts.size).toBe(2);
    } else {
      await draftAction.click();
      await expect(editor.getByLabel(/^Message/)).toHaveValue(generated.textBody);
    }
    expect(mail.sent).toHaveLength(0);
  });
}

test("a saved AI reply checks Reply-To again before sending from Drafts", async ({
  page,
  mail,
}) => {
  const replyTo = "replies@northwind.example";
  const draft = { ...replyDraft(), to: [{ address: replyTo }] };
  const gate = responseGate();
  let reopening = false;
  mail.tamper = async (path) => {
    if (path === endpoint) {
      if (reopening) await gate.wait;
      return Response.json({ ...invoice, isRead: true, replyTo });
    }
    if (path === `${endpoint}/ai-draft`) {
      mail.drafts.set(draft.id, draft);
      return Response.json({ draft, generated }, { status: 201 });
    }
  };
  await page.goto(mail.origin + reader);
  await page.getByRole("tab", { name: "AI reply" }).click();
  await page.getByRole("button", { name: "Accept" }).click();
  const editor = page.getByRole("dialog", { name: "Edit draft" });
  const hint = editor.getByText(/requested replies at a different address/);
  await expect(hint).toContainText(invoice.fromAddress);
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor).toHaveCount(0);
  // Closing the editor steps back in history after it leaves the DOM.
  // A full navigation before that step completes can be cancelled by Chromium.
  await page.waitForFunction(() => !history.state?.layer);
  reopening = true;
  const send = editor.getByRole("button", { name: "Send", exact: true });
  try {
    await page.goto(`${mail.origin}/dashboard/sent?tab=drafts`);
    await page.getByRole("button", { name: draft.subject, exact: true }).click();
    await expect(editor.getByLabel(/^To/)).toHaveValue(replyTo);
    await expect(send).toBeDisabled();
    await expect(editor.getByLabel(/^Message/)).toBeEditable();
  } finally {
    gate.release();
  }
  await expect(hint).toContainText(invoice.fromAddress);
  await expect(send).toBeEnabled();
  expect(mail.sent).toHaveLength(0);
});

test("a quick reply opens the generated text for review even without a saved draft", async ({
  page,
  mail,
}) => {
  mail.tamper = (path) => {
    if (path === endpoint)
      return Response.json({ ...invoice, isRead: true, replyTo: "replies@northwind.example" });
    if (path === `${endpoint}/ai-draft`) return Response.json({ draft: null, generated });
  };
  await page.goto(mail.origin + reader);
  await page.getByRole("tab", { name: "AI reply" }).click();
  await page.getByRole("button", { name: "Accept" }).click();
  const editor = page.getByRole("dialog", { name: "Reply" });
  await expect(editor.getByText(/requested replies at a different address/)).toBeVisible();
  await expect(editor.getByLabel(/^Message/)).toHaveValue(generated.textBody);
  expect(mail.requests("POST", /\/send$/)).toHaveLength(0);
});

test("leaving Next steps clears the future sender rule before changing this email", async ({
  page,
  mail,
}) => {
  mail.tamper = (path) =>
    path === `${endpoint}/feedback`
      ? Response.json({ message: null, senderRule: null })
      : undefined;
  await page.goto(mail.origin + reader);
  const steps = page.getByRole("tab", { name: "Next steps" });
  const onlyThis = page.getByRole("radio", { name: "Only this email" });
  await steps.click();
  await expect(onlyThis).toBeChecked();
  await page.getByRole("radio", { name: /all future mail from northwind\.example/ }).check();
  await page.getByRole("tab", { name: "AI analysis" }).click();
  await steps.click();
  await expect(onlyThis).toBeChecked();
  await page.getByRole("button", { name: "Move to Inbox" }).click();
  await expect
    .poll(() => mail.requests("POST", /\/feedback$/).map(({ body }) => JSON.parse(body)))
    .toEqual([{ action: "inbox" }]);
});

for (const withAnalysis of [true, false]) {
  test(`sent mail shows ${withAnalysis ? "analysis only" : "no assistant without insights"}`, async ({
    page,
    mail,
  }) => {
    const sent = {
      ...invoice,
      direction: "outbound",
      action: "sent",
      isRead: true,
      summary: withAnalysis ? "Confirmed Friday." : null,
      keyInfo: {},
    };
    mail.tamper = (path) => (path === endpoint ? Response.json(sent) : undefined);
    await page.goto(mail.origin + reader);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Follow up" })).toBeVisible();
    await expect(dialog.getByRole("tab", { name: /AI reply|Next steps/ })).toHaveCount(0);
    if (withAnalysis) {
      await expect(dialog.getByText("Confirmed Friday.")).toBeVisible();
    } else {
      await expect(dialog.getByText("AI analysis")).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: /assistant/i })).toHaveCount(0);
    }
  });
}

test("image controls follow the displayed body and stay visible when the assistant is collapsed", async ({
  page,
  mail,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  mail.tamper = (path) => {
    if (path !== `${endpoint}/body`) return;
    const request = mail.requests("GET", /\/body\?/).at(-1);
    const mode = new URL(request?.path ?? path, mail.origin).searchParams.get("remoteImages");
    const shown = mode === "1";
    return Response.json({
      id: invoice.id,
      text: "Message text",
      html: "<p>Message text</p>",
      hasRemoteImages: true,
      remoteImagesShown: shown,
      remoteImagesDecision: {
        source: mode === "auto" ? "ai" : "manual",
        decision: shown ? "show" : "block",
      },
      attachments: [],
    });
  };
  await page.goto(mail.origin + reader);
  const assistant = page.getByRole("region", { name: "Mail assistant" });
  await expect(assistant.getByRole("button", { name: "Expand assistant" })).toBeVisible();
  await expect(assistant.getByText("AI blocked suspicious images")).toBeVisible();
  await expect(assistant.getByText(/Loading images may tell the sender/)).toBeVisible();
  await assistant.getByRole("button", { name: "Load images" }).click();
  await expect(assistant.getByText("Remote images displayed")).toBeVisible();
  await assistant.getByRole("tab", { name: "AI reply" }).click();
  await page.getByRole("tab", { name: "Plain Text" }).click();
  await expect(assistant.getByRole("button", { name: "Hide images" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Formatted" }).click();
  await assistant.getByRole("button", { name: "Hide images" }).click();
  await expect(assistant.getByText("Remote images are hidden")).toBeVisible();
  await expect(assistant.getByRole("textbox")).toBeVisible();
  expect(
    mail
      .requests("GET", /\/body\?/)
      .map((r) => new URL(r.path, mail.origin).searchParams.get("remoteImages")),
  ).toEqual(["auto", "1", "0"]);
});

test("reply instructions and tone stay with their own message", async ({ page, mail }) => {
  const second = messages[1];
  if (!second) throw new Error("Missing second message");
  mail.tamper = (path) =>
    path.endsWith(`/threads/${invoice.threadId}`)
      ? Response.json({ threadId: invoice.threadId, count: 2, items: [invoice, second] })
      : undefined;
  await page.goto(mail.origin + reader);
  const reply = page.getByRole("tab", { name: "AI reply" });
  await reply.click();
  await page
    .getByRole("textbox", { name: "Reply instructions" })
    .fill("Specific to the first sender");
  await page.getByRole("button", { name: "Friendly" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Mina Okafor/ })
    .click();
  await expect(page.getByRole("dialog", { name: second.subject })).toBeVisible();
  await expect(page.getByRole("tab", { name: "AI analysis" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await reply.click();
  await expect(page.getByRole("textbox", { name: "Reply instructions" })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Professional" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("an AI summary is never repeated as the original message when the archive is missing", async ({
  page,
  mail,
}) => {
  mail.tamper = (path) =>
    path === endpoint
      ? Response.json({ ...invoice, isRead: true, hasRaw: false, snippet: null })
      : undefined;
  await page.goto(mail.origin + reader);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Raw .eml was not archived/)).toBeVisible();
  await expect(dialog.getByText(summary)).toHaveCount(1);
  await dialog.getByRole("tab", { name: "AI reply" }).click();
  await expect(dialog.getByText(summary)).toBeHidden();
  expect(mail.requests("GET", /\/body\?/)).toHaveLength(0);
});
