import type { Locator } from "@playwright/test";
import { messages } from "./fixtures";
import { expect, openInbox, responseGate, test } from "./test";

test.use({ reducedMotion: "reduce" });

const background = (target: Locator, pseudo: string | null = null) =>
  target.evaluate((el, pseudo) => getComputedStyle(el, pseudo).backgroundColor, pseudo);
const transparent = "rgba(0, 0, 0, 0)";

test("inbox surfaces distinguish rows, categories, search and the clear button", async ({
  page,
  mail,
  isMobile,
}) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await openInbox(page, mail);
  const row = page.locator('[data-mailbox="inbox"] tbody tr').first();
  const category = row.getByRole("button", { name: "Filter by Personal" });
  await expect(category).toBeVisible();
  if (!isMobile) {
    const tab = page
      .getByRole("navigation", { name: "Smart mailbox views" })
      .getByRole("button", { name: /Archived/ });
    const sidebar = page.locator('[data-slot=sidebar-menu-button][href="/dashboard/sent"]');
    const old = await background(sidebar);
    await sidebar.hover();
    await expect.poll(() => background(sidebar)).not.toBe(old);
    await tab.hover();
    await expect.poll(() => background(tab, "::before")).not.toBe(transparent);
    const before = await background(row);
    await category.hover();
    await expect.poll(() => background(row)).not.toBe(before);
    await expect.poll(() => background(category)).not.toBe(transparent);
  }
  const idleHover = await background(category);
  await category.click();
  const active = row.getByRole("button", { name: "Remove Personal filter" });
  await expect(active).toHaveAttribute("aria-pressed", "true");
  if (!isMobile) {
    await active.hover();
    await expect.poll(() => background(active)).not.toBe(idleHover);
  }
  await active.click();
  const input = page.getByRole("searchbox");
  await input.fill("Invoice");
  const clear = page.getByRole("button", { name: "Clear search", exact: true }).first();
  if (!isMobile) {
    await input.blur();
    await clear.hover();
    await expect.poll(() => background(clear)).not.toBe(transparent);
    expect(await background(clear)).not.toBe(
      await background(page.locator("[data-slot=input-group]").first()),
    );
  }
  await clear.click();
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
});

test("the reader highlights available actions and ignores disabled quick replies", async ({
  page,
  mail,
  isMobile,
}) => {
  const invoice = messages[0];
  if (!invoice) throw new Error("Missing message");
  const gate = responseGate();
  mail.tamper = async (path) => {
    if (path.endsWith("/ai-draft")) {
      await gate.wait;
      return Response.json({ error: "Unavailable" }, { status: 400 });
    }
  };
  await page.goto(`${mail.origin}/dashboard/messages?id=${invoice.id}`);
  const tab = page.getByRole("tab", { name: "AI reply" });
  if (!isMobile) {
    const disclosure = page.locator("summary").last();
    await disclosure.hover();
    await expect.poll(() => background(disclosure)).not.toBe(transparent);
    await tab.hover();
    await expect.poll(() => background(tab, "::before")).not.toBe(transparent);
  }
  await tab.click();
  const accept = page.getByRole("button", { name: "Accept", exact: true });
  const decline = page.getByRole("button", { name: "Decline", exact: true });
  const idle = await background(decline);
  try {
    if (!isMobile) {
      await accept.hover();
      await expect.poll(() => background(accept)).not.toBe(idle);
    }
    await accept.click();
    await expect(decline).toBeDisabled();
    if (!isMobile) await decline.hover();
    await expect.poll(() => background(decline)).toBe(idle);
  } finally {
    gate.release();
  }
  await expect(accept).toBeEnabled();
});
