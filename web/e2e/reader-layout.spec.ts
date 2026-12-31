import { messages } from "./fixtures";
import { expect, test } from "./test";

const message = messages[0];
if (!message) throw new Error("Missing message fixture");
const reader = `/dashboard/messages?id=${message.id}`;

test.use({ locale: "en-US", reducedMotion: "reduce" });

test("assistant tabs and the collapse button have separate click targets", async ({
  page,
  mail,
}) => {
  await page.goto(mail.origin + reader);
  const assistant = page.getByRole("region", { name: "Mail assistant" });
  const tabs = assistant.getByRole("tab");
  const collapse = assistant.getByRole("button", { name: "Collapse assistant" });
  const controls = tabs.or(collapse);
  await expect(controls).toHaveCount(4);

  for (const width of [320, 336, 375, 390, 418, 430, 456, 460, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const overlaps = await controls.evaluateAll((buttons) => {
      const boxes = buttons.map((button) => button.getBoundingClientRect());
      return boxes.some((box, i) => i > 0 && box.left < (boxes[i - 1]?.right ?? 0) - 0.5);
    });
    expect(overlaps, `Assistant controls overlap at ${width}px`).toBe(false);
    if (width === 418) {
      for (const name of ["AI reply", "Next steps", "AI analysis"]) {
        const tab = assistant.getByRole("tab", { name });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
      }
      await collapse.click({ position: { x: 8, y: 16 } });
      await assistant.getByRole("button", { name: "Expand assistant" }).click();
    }
  }
});

test("long classifier errors wrap inside the decision details", async ({ page, mail }) => {
  const error = "ClassificationFailed".repeat(12);
  const trace = {
    resolvedBy: "fallback",
    escalation: null,
    steps: [{ classifier: "clairic", ok: false, error }],
  };
  mail.tamper = (path) =>
    path === `/dashboard/api/mailbox/messages/${message.id}`
      ? Response.json({ ...message, isRead: true, trace })
      : undefined;
  await page.goto(mail.origin + reader);
  const assistant = page.getByRole("region", { name: "Mail assistant" });
  await assistant.locator("summary").filter({ hasText: "Decision details" }).click();
  const failure = assistant.getByText(error);
  await expect(failure).toBeVisible();
  for (const width of [320, 430, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const fits = await failure.evaluate((text) => {
      const bounds = text.closest("details")?.getBoundingClientRect();
      if (!bounds) return false;
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = Array.from(range.getClientRects());
      return (
        lines.length > 1 &&
        lines.every(
          (line) =>
            line.left >= bounds.left - 1 &&
            line.right <= bounds.right + 1 &&
            line.bottom <= bounds.bottom + 1,
        )
      );
    });
    expect(fits, `Decision error clipped at ${width}px`).toBe(true);
  }
});
