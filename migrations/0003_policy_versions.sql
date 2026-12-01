CREATE TABLE IF NOT EXISTS policy_versions (
  version    INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK (kind IN ('settings', 'rules')),
  data       TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_policy_versions_kind ON policy_versions (kind, version DESC);

ALTER TABLE messages ADD COLUMN settings_version INTEGER;
ALTER TABLE messages ADD COLUMN rules_version INTEGER;
ALTER TABLE messages ADD COLUMN sender_rule_id TEXT;

CREATE INDEX IF NOT EXISTS idx_messages_sender_rule ON messages (sender_rule_id, received_at);
