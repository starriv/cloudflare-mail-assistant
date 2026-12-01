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
  action           TEXT NOT NULL CHECK (action IN ('forward', 'digest', 'quarantine')),
  decision_source  TEXT NOT NULL CHECK (decision_source IN ('rule', 'ai', 'fallback')),
  decision_reason  TEXT NOT NULL,
  auth             TEXT NOT NULL DEFAULT '{}',
  classifier_trace TEXT,
  sender_rule_id   TEXT,
  raw_key          TEXT,
  digested_at      TEXT
);

CREATE INDEX IF NOT EXISTS idx_messages_undigested ON messages (digested_at, received_at);
CREATE INDEX IF NOT EXISTS idx_messages_received ON messages (received_at);
CREATE INDEX IF NOT EXISTS idx_messages_sender_rule ON messages (sender_rule_id, received_at);

CREATE TABLE IF NOT EXISTS policies (
  kind       TEXT PRIMARY KEY CHECK (kind IN ('settings', 'rules')),
  data       TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
