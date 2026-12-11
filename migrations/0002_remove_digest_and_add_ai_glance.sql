-- 彻底移除早报字段与旧约束，将历史 digest 邮件直接改写为 inbox，并新增 AI 速览状态与待办表
CREATE TABLE messages_new (
  id               TEXT PRIMARY KEY,
  received_at      TEXT NOT NULL,
  message_id       TEXT,
  from_address     TEXT NOT NULL,
  from_name        TEXT,
  to_address       TEXT NOT NULL,
  subject          TEXT NOT NULL,
  category         TEXT,
  importance       TEXT,
  confidence       REAL,
  summary          TEXT,
  key_info         TEXT NOT NULL DEFAULT '{}',
  action           TEXT NOT NULL CHECK (action IN ('forward', 'inbox', 'quarantine', 'sent')),
  decision_source  TEXT NOT NULL CHECK (decision_source IN ('rule', 'ai', 'fallback', 'user')),
  decision_reason  TEXT NOT NULL,
  auth             TEXT NOT NULL DEFAULT '{}',
  classifier_trace TEXT,
  sender_rule_id   TEXT,
  raw_key          TEXT,
  direction        TEXT NOT NULL DEFAULT 'inbound' CHECK (direction IN ('inbound', 'outbound')),
  thread_id        TEXT NOT NULL DEFAULT '',
  in_reply_to      TEXT,
  references_json  TEXT NOT NULL DEFAULT '[]',
  cc               TEXT NOT NULL DEFAULT '[]',
  bcc              TEXT NOT NULL DEFAULT '[]',
  reply_to         TEXT,
  snippet          TEXT,
  has_attachments  INTEGER NOT NULL DEFAULT 0,
  is_read          INTEGER NOT NULL DEFAULT 0,
  is_starred       INTEGER NOT NULL DEFAULT 0,
  archived_at      TEXT,
  snoozed_until    TEXT,
  updated_at       TEXT NOT NULL DEFAULT '',
  deleted_at       TEXT,
  sync_seq         INTEGER NOT NULL DEFAULT 0
);

INSERT INTO messages_new (
  id, received_at, message_id, from_address, from_name, to_address, subject,
  category, importance, confidence, summary, key_info,
  action, decision_source, decision_reason, auth, classifier_trace, sender_rule_id, raw_key,
  direction, thread_id, in_reply_to, references_json, cc, bcc, reply_to,
  snippet, has_attachments, is_read, is_starred, archived_at, snoozed_until, updated_at, deleted_at, sync_seq
)
SELECT
  id, received_at, message_id, from_address, from_name, to_address, subject,
  category, importance, confidence, summary, key_info,
  CASE WHEN action = 'digest' THEN 'inbox' ELSE action END,
  decision_source, decision_reason, auth, classifier_trace, sender_rule_id, raw_key,
  direction, thread_id, in_reply_to, references_json, cc, bcc, reply_to,
  snippet, has_attachments, is_read, is_starred, archived_at, snoozed_until, updated_at, deleted_at, sync_seq
FROM messages;

DROP TABLE messages;
ALTER TABLE messages_new RENAME TO messages;

CREATE INDEX IF NOT EXISTS idx_messages_received ON messages (received_at);
CREATE INDEX IF NOT EXISTS idx_messages_sender_rule ON messages (sender_rule_id, received_at);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages (thread_id, received_at);
CREATE INDEX IF NOT EXISTS idx_messages_updated ON messages (updated_at, id);
CREATE INDEX IF NOT EXISTS idx_messages_sync_seq ON messages (sync_seq);
CREATE INDEX IF NOT EXISTS idx_messages_message_id ON messages (message_id);
CREATE INDEX IF NOT EXISTS idx_messages_direction_received ON messages (direction, received_at);
CREATE INDEX IF NOT EXISTS idx_messages_unread_window ON messages (direction, deleted_at, is_read, archived_at, action, received_at DESC);

-- 直接改写 D1 策略表中的旧配置，清理早报字段与旧动作值
UPDATE policies
SET data = json_remove(data, '$.telegramDigests')
WHERE kind = 'settings' AND json_valid(data);

UPDATE policies
SET data = replace(replace(data, '"action":"digest"', '"action":"inbox"'), '"action": "digest"', '"action": "inbox"')
WHERE kind = 'rules';

-- AI 速览最新快照表（仅保留 id = 'default' 的当前快照）
CREATE TABLE IF NOT EXISTS ai_glance_state (
  id                  TEXT PRIMARY KEY,
  status              TEXT NOT NULL CHECK (status IN ('idle', 'running', 'ready', 'error')),
  window_hours        INTEGER NOT NULL DEFAULT 24,
  window_max_messages INTEGER NOT NULL DEFAULT 50,
  window_start        TEXT NOT NULL,
  window_end          TEXT NOT NULL,
  source_count        INTEGER NOT NULL DEFAULT 0,
  focus_count         INTEGER NOT NULL DEFAULT 0,
  normal_count        INTEGER NOT NULL DEFAULT 0,
  source_signature    TEXT NOT NULL DEFAULT '',
  latest_message_at   TEXT,
  trigger_reason      TEXT NOT NULL DEFAULT 'manual',
  trigger_message_id  TEXT,
  report_json         TEXT,
  last_error          TEXT,
  generation          INTEGER NOT NULL DEFAULT 0,
  updated_at          TEXT NOT NULL,
  last_succeeded_at   TEXT
);

-- AI 速览待办清单表（独立存储状态，防止新邮件触发重算时覆盖用户已勾选或已忽略的事项）
CREATE TABLE IF NOT EXISTS ai_glance_todos (
  id                      TEXT PRIMARY KEY,
  fingerprint             TEXT NOT NULL UNIQUE,
  title                   TEXT NOT NULL,
  detail                  TEXT NOT NULL DEFAULT '',
  priority                TEXT NOT NULL CHECK (priority IN ('high', 'medium')),
  due_at                  TEXT,
  status                  TEXT NOT NULL CHECK (status IN ('open', 'done', 'dismissed')),
  source_message_ids_json TEXT NOT NULL DEFAULT '[]',
  source_thread_ids_json  TEXT NOT NULL DEFAULT '[]',
  first_seen_at           TEXT NOT NULL,
  last_seen_at            TEXT NOT NULL,
  completed_at            TEXT,
  updated_at              TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_glance_todos_status ON ai_glance_todos (status, last_seen_at DESC);
