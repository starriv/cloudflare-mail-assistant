CREATE TABLE IF NOT EXISTS messages (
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
  action           TEXT NOT NULL CHECK (action IN ('forward', 'digest', 'quarantine', 'sent')),
  decision_source  TEXT NOT NULL CHECK (decision_source IN ('rule', 'ai', 'fallback', 'user')),
  decision_reason  TEXT NOT NULL,
  auth             TEXT NOT NULL DEFAULT '{}',
  classifier_trace TEXT,
  sender_rule_id   TEXT,
  raw_key          TEXT,
  digested_at      TEXT,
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

CREATE INDEX IF NOT EXISTS idx_messages_undigested ON messages (digested_at, received_at);
CREATE INDEX IF NOT EXISTS idx_messages_received ON messages (received_at);
CREATE INDEX IF NOT EXISTS idx_messages_sender_rule ON messages (sender_rule_id, received_at);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages (thread_id, received_at);
CREATE INDEX IF NOT EXISTS idx_messages_updated ON messages (updated_at, id);
CREATE INDEX IF NOT EXISTS idx_messages_sync_seq ON messages (sync_seq);
CREATE INDEX IF NOT EXISTS idx_messages_message_id ON messages (message_id);
CREATE INDEX IF NOT EXISTS idx_messages_direction_received ON messages (direction, received_at);

CREATE TABLE IF NOT EXISTS sync_state (
  k   TEXT PRIMARY KEY,
  seq INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS policies (
  kind       TEXT PRIMARY KEY CHECK (kind IN ('settings', 'rules')),
  data       TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_tokens (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  token_hash        TEXT NOT NULL UNIQUE,
  token_prefix      TEXT NOT NULL,
  scopes            TEXT NOT NULL DEFAULT '[]',
  device_public_key TEXT,
  created_by        TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  last_used_at      TEXT,
  expires_at        TEXT,
  revoked_at        TEXT
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_hash ON api_tokens (token_hash);

CREATE TABLE IF NOT EXISTS signature_nonces (
  token_id   TEXT NOT NULL,
  nonce      TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (token_id, nonce)
);

CREATE INDEX IF NOT EXISTS idx_signature_nonces_expires ON signature_nonces (expires_at);

CREATE TABLE IF NOT EXISTS uploaded_attachments (
  id         TEXT PRIMARY KEY,
  filename   TEXT NOT NULL,
  mime_type  TEXT NOT NULL,
  size       INTEGER NOT NULL,
  r2_key     TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_uploaded_attachments_created ON uploaded_attachments (created_at);

CREATE TABLE IF NOT EXISTS drafts (
  id                    TEXT PRIMARY KEY,
  thread_id             TEXT,
  reply_to_message_id   TEXT,
  forward_of_message_id TEXT,
  from_address          TEXT,
  from_name             TEXT,
  to_json               TEXT NOT NULL DEFAULT '[]',
  cc_json               TEXT NOT NULL DEFAULT '[]',
  bcc_json              TEXT NOT NULL DEFAULT '[]',
  subject               TEXT NOT NULL DEFAULT '',
  text_body             TEXT NOT NULL DEFAULT '',
  html_body             TEXT,
  attachments_json      TEXT NOT NULL DEFAULT '[]',
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drafts_updated ON drafts (updated_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  token_id      TEXT NOT NULL,
  scope         TEXT NOT NULL,
  key           TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  state         TEXT NOT NULL CHECK (state IN ('pending', 'completed')),
  status        INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  PRIMARY KEY (token_id, scope, key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_expires ON idempotency_keys (expires_at);

CREATE TABLE IF NOT EXISTS devices (
  id         TEXT PRIMARY KEY,
  platform   TEXT NOT NULL CHECK (platform IN ('ios', 'macos', 'android', 'web', 'webhook')),
  token      TEXT NOT NULL,
  label      TEXT NOT NULL DEFAULT '',
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
