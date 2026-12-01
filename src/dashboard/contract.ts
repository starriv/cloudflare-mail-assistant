import type { Action, Category, ClassifierTrace, Importance, MatchedRule } from "../domain/types";
import type { FieldIssue, PolicyData, PolicyKind } from "../policy/schema";
import type { VersionMeta } from "../policy/store";
import type { ListItemDto } from "./dto";
import type { RangeKey } from "./query";
import type { Stats } from "./repository";

export type { FieldIssue, PolicyKind } from "../policy/schema";
export type { VersionMeta } from "../policy/store";
export type { DetailDto, ListItemDto } from "./dto";
export type { RangeKey } from "./query";
export type { DayCount, Stats } from "./repository";

export interface StatsResponse extends Stats {
  range: RangeKey;
  timezone: string;
  generatedAt: string;
}

export interface MessagesResponse {
  items: ListItemDto[];
  nextCursor: string | null;
}

export interface MeResponse {
  email: string;
  logoutUrl: string;
}

export interface ApiErrorBody {
  error: string;
}

export interface ReadonlySettings {
  destination: string;
  senderAddress: string;
  timezone: string;
  trustedAuthservSuffix: string;
  accessTeamDomain: string;
}

export interface PolicyResponse<K extends PolicyKind> {
  kind: K;
  data: PolicyData[K];
  version: VersionMeta | null;
  invalid: boolean;
  defaults: PolicyData[K];
}

export interface SettingsResponse extends PolicyResponse<"settings"> {
  readonly: ReadonlySettings;
}

export interface RulesResponse extends PolicyResponse<"rules"> {
  hits: Record<string, number>;
}

export interface VersionsResponse {
  items: VersionMeta[];
}

export interface VersionResponse<K extends PolicyKind> {
  version: VersionMeta;
  data: PolicyData[K] | null;
}

export interface SaveRequest {
  baseVersion: number;
  data: unknown;
  note?: string;
}

export interface SaveResponse {
  version: VersionMeta;
}

export interface ConflictBody extends ApiErrorBody {
  latest: VersionMeta | null;
}

export interface ValidationBody extends ApiErrorBody {
  issues: FieldIssue[];
}

export interface TestRunRequest {
  messageId: string;
  rules: unknown;
}

export interface TestOutcome {
  action: Action;
  reason: string;
  source: "rule" | "ai" | "fallback";
  category: Category | null;
  importance: Importance | null;
  confidence: number | null;
  summary: string | null;
  path: string;
  senderRule: MatchedRule | null;
  trace: ClassifierTrace | null;
  error: string | null;
}

export interface TestRunResponse {
  message: { id: string; subject: string; fromAddress: string; receivedAt: string };
  before: Pick<TestOutcome, "action" | "reason" | "category" | "confidence" | "path">;
  after: TestOutcome;
  durationMs: number;
}

export interface TelegramStatusResponse {
  tokenSet: boolean;
  chatId: string | null;
  issue: string | null;
  dashboardUrl: string | null;
  bot: { username: string; name: string } | null;
  botError: string | null;
}

export interface TelegramChatsResponse {
  items: { id: string; type: string; label: string }[];
}

export interface TelegramTestResponse {
  ok: true;
}
