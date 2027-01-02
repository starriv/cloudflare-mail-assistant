import type { MailboxCounts, V1MessageDetailDto, V1MessageSummaryDto } from "@server/api/contract";
import { CATEGORIES } from "@server/domain/types";
import type { GlanceResponse } from "@server/glance/types";
import type { Rules, Settings } from "@server/policy/schema";

const SENDERS = [
  ["Northwind Billing", "billing@northwind.example"],
  ["Mina Okafor", "mina@fabrikam.example"],
  ["Contoso Travel", "trips@contoso.example"],
  ["Tailspin Security", "security@tailspin.example"],
] as const;
const SUBJECTS = [
  "Invoice 2041 is due on Friday",
  "Notes from the design review",
  "Your itinerary for the Lisbon trip",
  "Confirm the sign-in from a new device",
];
const START = Date.parse("2026-12-30T08:00:00.000Z");

export const messages: V1MessageDetailDto[] = Array.from({ length: 60 }, (_, index) => {
  const [fromName, fromAddress] = SENDERS[index % SENDERS.length] ?? SENDERS[0];
  const receivedAt = new Date(START - index * 47 * 60_000).toISOString();
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    syncSeq: index + 1,
    threadId: `thread-${index}`,
    direction: "inbound",
    receivedAt,
    updatedAt: receivedAt,
    fromAddress,
    fromName,
    toAddress: "desk@mail.example",
    subject: `${SUBJECTS[index % SUBJECTS.length]} #${index}`,
    snippet: "This is a fictional message used by the browser tests.",
    summary: "A fictional message with one follow-up for the reader.",
    keyInfo: index % 4 === 0 ? { amount: "$128.40", deadline: "2027-01-02" } : {},
    category: "personal",
    importance: index % 4 === 0 ? "high" : "normal",
    confidence: 0.94,
    action: "forward",
    path: "clairic",
    escalated: false,
    dmarc: "pass",
    hasRaw: true,
    hasAttachments: false,
    followUp: "none",
    isRead: index > 6,
    isStarred: index % 9 === 0,
    archivedAt: null,
    snoozedUntil: null,
    messageId: `<${index}@mail.example>`,
    inReplyTo: null,
    references: [],
    cc: [],
    bcc: [],
    replyTo: null,
    decisionSource: "ai",
    decisionReason: "Needs a reply",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.mail.example" },
    trace: null,
    senderRuleId: null,
  };
});

export const summaries: V1MessageSummaryDto[] = messages;

export const counts: MailboxCounts = {
  focusUnread: 7,
  inboxUnread: 3,
  quarantineUnread: 0,
  snoozedCount: 1,
  nextSnoozedUntil: null,
  totalUnread: 10,
};

export const glance: GlanceResponse = {
  state: {
    status: "ready",
    windowHours: 24,
    windowMaxMessages: 50,
    windowStart: "2026-12-29T08:00:00.000Z",
    windowEnd: "2026-12-30T08:00:00.000Z",
    sourceCount: 12,
    focusCount: 4,
    normalCount: 8,
    latestMessageAt: "2026-12-30T08:00:00.000Z",
    triggerReason: "manual",
    triggerMessageId: null,
    report: {
      overview: "One invoice needs payment and one review needs a reply.",
      importantItems: [
        {
          id: "invoice",
          title: "Pay invoice 2041",
          summary: "Northwind asks for payment before Friday.",
          urgency: "action",
          tag: "Billing",
          messageIds: ["00000000-0000-4000-8000-000000000000"],
          threadIds: ["thread-0"],
          senderSummary: "Northwind Billing",
          keyInfo: { amount: "$128.40" },
        },
      ],
      normalItems: [],
      lowPriorityGroups: [],
    },
    lastError: null,
    generation: 3,
    updatedAt: "2026-12-30T08:00:00.000Z",
    lastSucceededAt: "2026-12-30T08:00:00.000Z",
  },
  todos: [],
  sources: {},
  config: { enabled: true, windowHours: 24, maxMessages: 50 },
} as GlanceResponse;

const settingsData: Settings = {
  senderName: "Mail desk",
  classifierMode: "tiered",
  llmModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  clairicModel: "@cf/cloudflare/clairic",
  maxBodyChars: 6000,
  clairicMaxBodyChars: 2500,
  aiGatewayId: "",
  aiGatewayCollectLog: false,
  immediateDelivery: "summary",
  retentionDays: 30,
  telegramSummaries: false,
  telegramQuiet: false,
  glanceEnabled: true,
  glanceWindowHours: 24,
  glanceMaxMessages: 50,
};

const rulesData = {
  senderRules: [],
  categories: Object.fromEntries(
    CATEGORIES.map((category) => [
      category,
      { description: `Fictional ${category} mail`, action: "inbox", review: false },
    ]),
  ),
  guidance: "",
  quarantineMinConfidence: 0.8,
  escalationConfidence: 0.8,
  reviewHighImportance: true,
  forwardHighImportance: true,
  forwardVerification: true,
} as unknown as Rules;

export const settings = {
  kind: "settings",
  data: settingsData,
  defaults: settingsData,
  meta: null,
  invalid: false,
  readonly: {
    destination: "reader@mail.example",
    senderAddress: "desk@mail.example",
    timezone: "Asia/Shanghai",
    trustedAuthservSuffix: "mail.example",
    accessTeamDomain: "https://team.mail.example",
  },
};

export const rules = {
  kind: "rules",
  data: rulesData,
  defaults: rulesData,
  meta: null,
  invalid: false,
  hits: {},
};
