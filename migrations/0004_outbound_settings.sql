-- Dashboard-only. Never include credentials in the device-readable policies.
CREATE TABLE IF NOT EXISTS outbound_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  provider TEXT NOT NULL CHECK (provider IN ('cloudflare', 'resend')),
  encrypted_key TEXT,
  version INTEGER NOT NULL
);
