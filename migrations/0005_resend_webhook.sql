ALTER TABLE outbound_settings ADD COLUMN encrypted_webhook_secret TEXT;

-- 发信响应和已验签的 email.sent 顺序不定。只存关联 ID，不保存回调正文。
CREATE TABLE resend_deliveries (
  email_id TEXT PRIMARY KEY,
  mail_id TEXT UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  message_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_resend_created ON resend_deliveries(created_at);

-- 两边各写入一次，后到的一方在同一事务中修正归档和先到的回复。
CREATE TRIGGER reconcile_resend AFTER UPDATE ON resend_deliveries
WHEN NEW.mail_id IS NOT NULL AND NEW.message_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM messages WHERE id = NEW.mail_id AND direction = 'outbound' AND deleted_at IS NULL)
BEGIN
  UPDATE sync_state SET seq = seq + 1 WHERE k = 'messages';

  UPDATE messages SET message_id = NEW.message_id,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    sync_seq = (SELECT seq FROM sync_state WHERE k = 'messages')
  WHERE id = NEW.mail_id;

  -- computeThreadId 在找不到父邮件时使用去掉尖括号、转小写的根 Message-ID。
  UPDATE messages SET thread_id = (SELECT thread_id FROM messages WHERE id = NEW.mail_id),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    sync_seq = (SELECT seq FROM sync_state WHERE k = 'messages')
  WHERE thread_id = lower(trim(NEW.message_id, '<>')) AND deleted_at IS NULL AND id != NEW.mail_id;

  UPDATE drafts SET thread_id = (SELECT thread_id FROM messages WHERE id = NEW.mail_id)
  WHERE thread_id = lower(trim(NEW.message_id, '<>'));
END;

CREATE TRIGGER forget_resend AFTER UPDATE OF deleted_at ON messages
WHEN NEW.direction = 'outbound' AND NEW.deleted_at IS NOT NULL
BEGIN
  DELETE FROM resend_deliveries WHERE mail_id = NEW.id;
END;

-- 同一 Resend 账号可能还有其他应用发信，未匹配事件和去重记录只短期保留。
CREATE TRIGGER expire_resend AFTER INSERT ON resend_deliveries
BEGIN
  DELETE FROM resend_deliveries WHERE created_at < unixepoch() - 7 * 86400;
END;
