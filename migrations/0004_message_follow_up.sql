-- 分类只作为跟进的初始建议，之后由用户独立维护。
ALTER TABLE messages ADD COLUMN follow_up TEXT
  CHECK (follow_up IN ('none', 'pending', 'done') AND (direction = 'inbound' OR follow_up = 'none'));

-- 只为需要跟进或曾设置过提醒的邮件生成同步事件。统一 UTC 毫秒格式，保证按字符串比较到期时间准确。
-- 沿用 0003 的独立同步序号，旧客户端可用原检查点分页同步。
WITH candidates AS (
  SELECT id, sync_seq, snoozed_until, category,
    direction = 'inbound' AND action IN ('forward', 'inbox') AND archived_at IS NULL AS active
  FROM messages
  WHERE deleted_at IS NULL AND (category = 'action_required' OR snoozed_until IS NOT NULL)
), revised AS MATERIALIZED (
  SELECT id,
    CASE WHEN active AND category = 'action_required' THEN 'pending' ELSE 'none' END AS status,
    CASE WHEN active THEN strftime('%Y-%m-%dT%H:%M:%fZ', snoozed_until) END AS deadline,
    max((SELECT seq FROM sync_state WHERE k = 'messages'), COALESCE((SELECT max(sync_seq) FROM messages), 0))
      + row_number() OVER (ORDER BY sync_seq, id) AS seq
  FROM candidates
  WHERE active OR snoozed_until IS NOT NULL
)
UPDATE messages
SET follow_up = revised.status, snoozed_until = revised.deadline, sync_seq = revised.seq
FROM revised WHERE messages.id = revised.id;

UPDATE messages SET follow_up = 'none' WHERE follow_up IS NULL;

UPDATE sync_state SET seq = max(seq, COALESCE((SELECT max(sync_seq) FROM messages), 0))
WHERE k = 'messages';

-- 迁移先于 Worker 发布。旧版本省略新列时在同一条 INSERT 内补齐，新版本显式传入的 none 保留。
CREATE TRIGGER init_legacy_message_follow_up
AFTER INSERT ON messages WHEN NEW.follow_up IS NULL
BEGIN
  UPDATE messages SET follow_up = CASE
    WHEN NEW.direction = 'inbound' AND NEW.action IN ('forward', 'inbox')
      AND NEW.archived_at IS NULL AND NEW.deleted_at IS NULL AND NEW.category = 'action_required'
      THEN 'pending'
    ELSE 'none' END
  WHERE id = NEW.id;
END;

CREATE TRIGGER reject_null_message_follow_up
BEFORE UPDATE OF follow_up ON messages WHEN NEW.follow_up IS NULL
BEGIN
  SELECT RAISE(ABORT, 'follow_up cannot be null');
END;

CREATE INDEX idx_messages_follow_up ON messages (follow_up, received_at DESC, id DESC)
  WHERE deleted_at IS NULL AND direction = 'inbound';
