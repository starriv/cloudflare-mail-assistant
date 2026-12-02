import type { MailAddress } from "../domain/types";
import type { InboundEmail, Mailer, OutgoingMail } from "../ports";

export function toInboundEmail(message: ForwardableEmailMessage): InboundEmail {
  let cached: Promise<Uint8Array> | null = null;
  return {
    envelopeFrom: message.from,
    envelopeTo: message.to,
    rawSize: message.rawSize,
    readRaw() {
      cached ??= new Response(message.raw).arrayBuffer().then((b) => new Uint8Array(b));
      return cached;
    },
    async forward(to, headers) {
      await message.forward(to, headers ? new Headers(headers) : undefined);
    },
  };
}

export class SendEmailMailer implements Mailer {
  constructor(private readonly binding: SendEmail) {}

  async send(mail: OutgoingMail): Promise<void> {
    const to = Array.isArray(mail.to) ? mail.to.map(toEmailAddress) : toEmailAddress(mail.to);
    await this.binding.send({
      from: toEmailAddress(mail.from),
      to,
      ...(mail.cc?.length ? { cc: mail.cc.map(toEmailAddress) } : {}),
      ...(mail.bcc?.length ? { bcc: mail.bcc.map(toEmailAddress) } : {}),
      subject: mail.subject,
      text: mail.text,
      ...(mail.html !== undefined ? { html: mail.html } : {}),
      ...(mail.replyTo ? { replyTo: toEmailAddress(mail.replyTo) } : {}),
      ...(mail.headers ? { headers: mail.headers } : {}),
      ...(mail.attachments?.length
        ? {
            attachments: mail.attachments.map((a) => ({
              disposition: "attachment" as const,
              filename: a.filename,
              type: a.contentType,
              content: a.content,
            })),
          }
        : {}),
    });
  }
}

function toEmailAddress(a: MailAddress): string | EmailAddress {
  return a.name ? { name: a.name, email: a.address } : a.address;
}
