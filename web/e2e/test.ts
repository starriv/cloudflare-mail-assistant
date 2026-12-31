import { test as base, expect, type Page } from "@playwright/test";
import { MailServer } from "./server";

export const FIRST_SUBJECT = "Invoice 2041 is due on Friday #0";

export const test = base.extend<{ mail: MailServer; signIn: (email?: string) => Promise<void> }>({
  mail: async ({ browserName: _ }, use) => {
    const mail = new MailServer();
    await mail.start();
    await use(mail);
    await mail.stop();
  },
  signIn: [
    async ({ context, mail }, use) => {
      const signIn = (email = "ada@mail.example") =>
        context.addCookies([
          {
            name: "CF_Authorization",
            value: email,
            url: mail.origin,
            httpOnly: true,
            sameSite: "Lax",
          },
        ]);
      await signIn();
      await use(signIn);
    },
    { auto: true },
  ],
});

export function responseGate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

export async function openInbox(page: Page, mail: MailServer, path = "/dashboard/messages") {
  await page.goto(`${mail.origin}${path}`);
  await expect(page.getByText(FIRST_SUBJECT).first()).toBeVisible();
}

export async function controlled(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

export async function compose(page: Page, subject: string) {
  await page
    .getByRole("button", { name: /Compose/ })
    .first()
    .click();
  const editor = page.getByRole("dialog", { name: "New message" });
  await editor.getByLabel(/^Subject/).fill(subject);
  await page.waitForFunction(() => history.state?.layer);
  return editor;
}

export { expect };
