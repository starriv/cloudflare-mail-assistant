import type { FollowUpStatus, V1MessageDetailDto } from "@server/api/contract";
import { counts, messages } from "./fixtures";
import type { MailServer } from "./server";
import { expect, openInbox, test } from "./test";

test.use({ reducedMotion: "reduce" });

const list = "/dashboard/api/mailbox/messages";
const legacy = "/dashboard/messages?view=all&range=7d&category=action_required";

function withFollowUps(mail: MailServer, ...states: FollowUpStatus[]) {
  const items: V1MessageDetailDto[] = states.map((followUp, i) => {
    const source = messages[i];
    if (!source) throw new Error("missing message");
    return { ...source, category: "action_required", followUp, isRead: true };
  });
  mail.tamper = async (path, request) => {
    if (path === list) {
      const filter = new URL(request.url).searchParams.get("followUp");
      return Response.json({
        items: items.filter((m) => !filter || m.followUp === filter),
        nextCursor: null,
      });
    }
    if (path === `${list}/batch`) {
      const { ids, op, expectedFollowUpById } = (await request.json()) as {
        ids: string[];
        op: string;
        expectedFollowUpById?: Record<string, FollowUpStatus>;
      };
      if (op === "clear_follow_up") {
        const matching = items.filter(
          (m) => ids.includes(m.id) && expectedFollowUpById?.[m.id] === m.followUp,
        );
        for (const m of matching) m.followUp = "none";
        return Response.json({ affected: matching.length });
      }
      if (op !== "complete_follow_up") return Response.json({}, { status: 400 });
      for (const m of items) if (ids.includes(m.id)) m.followUp = "done";
      return Response.json({ affected: ids.length });
    }
    const item = items.find((m) => path === `${list}/${m.id}`);
    if (!item) return;
    if (request.method === "PATCH") {
      const patch = (await request.json()) as {
        followUp?: FollowUpStatus;
        expectedFollowUp?: FollowUpStatus;
        isRead?: boolean;
      };
      if (patch.followUp && patch.expectedFollowUp !== item.followUp) {
        return Response.json({ error: "Conflict" }, { status: 409 });
      }
      if (patch.followUp) item.followUp = patch.followUp;
      if (patch.isRead !== undefined) item.isRead = patch.isRead;
      item.syncSeq++;
    }
    return Response.json(item);
  };
  return items;
}

test("a category deep link is removable and independent of completing, reopening and clearing follow-ups", async ({
  page,
  mail,
}) => {
  const [item] = withFollowUps(mail, "pending");
  await openInbox(page, mail, legacy);
  const row = page.locator("[data-mailbox] tbody tr").first();
  const category = page.getByRole("button", { name: "Remove filter · Category · Requests" });
  await expect(category).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove filter ·/ })).toHaveCount(2);
  await row.getByRole("button", { name: /^Follow-up · Pending/ }).click();
  await page.getByRole("menuitem", { name: "Mark as done" }).click();
  await expect(row.getByRole("button", { name: /^Follow-up · Done/ })).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]id=/);
  await expect(page.locator('[role="dialog"]:not([data-slot="toast"])')).toHaveCount(0);
  expect(item?.category).toBe("action_required");
  expect(mail.requests("PATCH", /messages\//)).toHaveLength(1);
  await page.reload();
  await row.getByRole("button", { name: /^Follow-up · Done/ }).waitFor();
  await category.click();
  await expect(page).toHaveURL(/view=all&range=7d$/);
  await row.locator("[data-mail-subject]").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Follow-up · Done/ }).click();
  await page.getByRole("menuitem", { name: "Reopen" }).click();
  await dialog.getByRole("button", { name: /^Follow-up · Pending/ }).click();
  await page.getByRole("menuitem", { name: "Remove follow-up" }).click();
  await dialog.getByRole("button", { name: /^Mark for follow-up ·/ }).click();
  await expect(dialog.getByRole("button", { name: /^Follow-up · Pending/ })).toBeEnabled();
  expect(item?.isRead).toBe(true);
  expect(item?.followUp).toBe("pending");
});

test("pending filter drops a completed row and undo restores it without changing the category", async ({
  page,
  mail,
}) => {
  withFollowUps(mail, "pending", "done");
  await openInbox(page, mail, legacy);
  await page.getByRole("button", { name: "Pending", exact: true }).click();
  await expect(page).toHaveURL(/followUp=pending/);
  const row = page.locator("[data-mailbox] tbody tr");
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: /^Follow-up · Pending/ }).click();
  await page.getByRole("menuitem", { name: "Mark as done" }).click();
  await expect(page.getByText("No pending follow-ups in this view")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row.getByRole("button", { name: /^Follow-up · Pending/ })).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Remove filter · Category · Requests" }),
  ).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]id=/);
  await expect(page.locator('[role="dialog"]:not([data-slot="toast"])')).toHaveCount(0);
});

test("a stale follow-up action reloads the new state and never opens or marks the message read", async ({
  page,
  mail,
}) => {
  const [item] = withFollowUps(mail, "pending");
  if (!item) throw new Error("missing message");
  item.isRead = false;
  await openInbox(page, mail, legacy);
  const row = page.locator("[data-mailbox] tbody tr").first();
  await row.getByRole("button", { name: /^Follow-up · Pending/ }).click();
  item.followUp = "none";
  await page.getByRole("menuitem", { name: "Mark as done" }).click();
  await expect(page.getByText(/Follow-up changed elsewhere/)).toBeVisible();
  await expect(row.getByRole("button", { name: /^Mark for follow-up ·/ })).toBeEnabled();
  expect(item.followUp).toBe("none");
  expect(item.isRead).toBe(false);
  await expect(page).not.toHaveURL(/[?&]id=/);
  await expect(page.locator('[role="dialog"]:not([data-slot="toast"])')).toHaveCount(0);
});

test("mixed selection only completes pending messages", async ({ page, mail, isMobile }) => {
  const items = withFollowUps(mail, "pending", "done", "none");
  await openInbox(page, mail, legacy);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: /Select all 3/ }).click();
  await page
    .locator("[data-mail-selection]")
    .getByRole("button", { name: isMobile ? "Actions" : "Follow-up", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Mark as done (1)" }).click();
  await expect(
    page.locator("[data-mailbox] tbody").getByRole("button", { name: /^Follow-up · Done/ }),
  ).toHaveCount(2);
  expect(JSON.parse(mail.requests("POST", /messages\/batch$/)[0]?.body ?? "{}")).toEqual({
    ids: [items[0]?.id],
    op: "complete_follow_up",
  });
  expect(items.map((item) => item.followUp)).toEqual(["done", "done", "none"]);
});

test("clearing a mixed selection keeps follow-ups another device changed", async ({
  page,
  mail,
  isMobile,
}) => {
  const items = withFollowUps(mail, "pending", "done", "pending", "done");
  const [completed, reopened] = items;
  if (!completed || !reopened) throw new Error("missing messages");
  const expectedFollowUpById = Object.fromEntries(items.map((m) => [m.id, m.followUp]));
  await openInbox(page, mail, legacy);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: /Select all 4/ }).click();
  await page
    .locator("[data-mail-selection]")
    .getByRole("button", {
      name: isMobile ? "Actions" : "Follow-up",
      exact: true,
    })
    .click();
  completed.followUp = "done";
  reopened.followUp = "pending";
  await page.getByRole("menuitem", { name: "Remove follow-up", exact: true }).click();
  const rows = page.locator("[data-mailbox] tbody");
  await expect(page.getByText("Skipped 2 because they changed or were deleted.")).toBeVisible();
  await expect(rows.getByRole("button", { name: /^Mark for follow-up ·/ })).toHaveCount(2);
  await expect(rows.getByRole("button", { name: /^Follow-up · Done/ })).toHaveCount(1);
  await expect(rows.getByRole("button", { name: /^Follow-up · Pending/ })).toHaveCount(1);
  expect(JSON.parse(mail.requests("POST", /messages\/batch$/)[0]?.body ?? "{}")).toMatchObject({
    op: "clear_follow_up",
    expectedFollowUpById,
  });
  expect(items.map((item) => item.followUp)).toEqual(["done", "pending", "none", "none"]);
});

test("reading archived mail keeps the follow-up and suppresses invalid snooze actions", async ({
  page,
  mail,
  isMobile,
}) => {
  const [item] = withFollowUps(mail, "pending");
  if (!item) throw new Error("missing message");
  item.archivedAt = item.receivedAt;
  item.isRead = false;
  await openInbox(page, mail, legacy);
  await page.locator("[data-mail-subject]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: /^Follow-up · Pending/ })).toBeVisible();
  await expect.poll(() => item.isRead).toBe(true);
  expect(item.followUp).toBe("pending");
  expect(JSON.parse(mail.requests("PATCH", /messages\//)[0]?.body ?? "{}")).toEqual({
    isRead: true,
  });
  if (isMobile) {
    await dialog.getByRole("button", { name: /^More actions/ }).click();
    await expect(page.getByRole("menuitem", { name: /Unarchive/ })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Snooze/ })).toHaveCount(0);
  } else {
    await expect(dialog.getByRole("button", { name: /Unarchive/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Snooze/ })).toHaveCount(0);
  }
});

test("a snoozed message returns to the open focus list at its deadline with follow-up intact", async ({
  page,
  mail,
}) => {
  const now = new Date("2026-12-30T09:00:00Z");
  const until = new Date(now.getTime() + 120_000).toISOString();
  await page.clock.install({ time: now });
  let due = false;
  mail.tamper = (path) => {
    if (path.endsWith("/mailbox/counts"))
      return Response.json({
        ...counts,
        snoozedCount: due ? 0 : 1,
        nextSnoozedUntil: due ? null : until,
      });
    if (path === list)
      return Response.json({
        items: due ? [{ ...messages[0], followUp: "pending" }] : [],
        nextCursor: null,
      });
  };
  await page.goto(`${mail.origin}/dashboard/messages`);
  await expect(page.getByText("No priority messages", { exact: true })).toBeVisible();
  await expect.poll(() => mail.requests("GET", /mailbox\/counts/).length).toBeGreaterThan(0);
  due = true;
  await page.clock.fastForward(125_000);
  await expect(page.getByRole("button", { name: /^Follow-up · Pending/ })).toBeVisible();
  expect(mail.requests("PATCH", /messages\//)).toHaveLength(0);
});
