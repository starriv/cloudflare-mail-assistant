-- 0002 已执行的数据库也要补齐。按 JSON 路径更新规则，保留用户的备注、描述和顺序。
WITH RECURSIVE
  rules(data) AS (
    SELECT data FROM policies WHERE kind = 'rules' AND json_valid(data)
  ),
  entries AS (
    SELECT j.fullkey, j.type, j.value FROM rules, json_each(data, '$.categories') j
    UNION ALL
    SELECT j.fullkey, j.type, j.value FROM rules, json_each(data, '$.senderRules') j
  ),
  actions AS (
    SELECT row_number() OVER (ORDER BY fullkey) AS n, fullkey || '.action' AS path
    FROM entries WHERE type = 'object' AND json_extract(value, '$.action') = 'digest'
  ),
  revised(n, data) AS (
    SELECT 0, data FROM rules
    UNION ALL
    SELECT a.n, json_set(r.data, a.path, 'inbox')
    FROM revised r JOIN actions a ON a.n = r.n + 1
  )
UPDATE policies
SET data = (SELECT data FROM revised ORDER BY n DESC LIMIT 1)
WHERE kind = 'rules' AND EXISTS (SELECT 1 FROM actions);

-- 老客户端已同步过的邮件也应收到动作变更。保存起点，重跑时不再分配序号。
INSERT OR IGNORE INTO sync_state (k, seq)
SELECT 'inbox_sync_start', max(
  COALESCE((SELECT seq FROM sync_state WHERE k = 'messages'), 0),
  COALESCE((SELECT max(sync_seq) FROM messages), 0)
);

WITH revised AS MATERIALIZED (
  SELECT id, (SELECT seq FROM sync_state WHERE k = 'inbox_sync_start') +
    row_number() OVER (ORDER BY sync_seq, id) AS seq
  FROM messages
  WHERE action = 'inbox' AND deleted_at IS NULL
    AND sync_seq <= (SELECT seq FROM sync_state WHERE k = 'inbox_sync_start')
)
UPDATE messages
SET sync_seq = revised.seq,
    decision_reason = CASE
      WHEN decision_source = 'ai' AND decision_reason = '这类邮件设为放进早报' THEN '归入普通收件'
      WHEN decision_source = 'ai' AND decision_reason = 'AI 拿不准是否为垃圾邮件，先放进早报' THEN 'AI 拿不准是否为垃圾邮件，先放入普通收件'
      ELSE decision_reason END
FROM revised WHERE messages.id = revised.id;

INSERT INTO sync_state (k, seq)
VALUES ('messages', COALESCE((SELECT max(sync_seq) FROM messages), 0))
ON CONFLICT(k) DO UPDATE SET seq = max(seq, excluded.seq);

-- 按时间和 ID 的顺序直接读取最新未读邮件，无需先对不同动作的邮件重新排序。
DROP INDEX IF EXISTS idx_messages_unread_window;
CREATE INDEX IF NOT EXISTS idx_messages_unread_recent
  ON messages (direction, received_at DESC, id DESC, snoozed_until)
  WHERE deleted_at IS NULL AND archived_at IS NULL AND is_read = 0 AND action IN ('forward', 'inbox');
CREATE INDEX IF NOT EXISTS idx_messages_deleted ON messages (deleted_at, sync_seq)
  WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_glance_todos_title ON ai_glance_todos (title);
CREATE INDEX IF NOT EXISTS idx_glance_todos_history ON ai_glance_todos (updated_at DESC)
  WHERE status IN ('done', 'dismissed');

-- 删除邮件或附件时，在同一事务记下待删的 R2 对象。R2 成功后才移除记录。
CREATE TABLE IF NOT EXISTS pending_raw_deletes (
  r2_key TEXT NOT NULL PRIMARY KEY
);

CREATE TRIGGER IF NOT EXISTS queue_deleted_mail
AFTER UPDATE OF raw_key ON messages
WHEN OLD.raw_key IS NOT NULL AND NEW.raw_key IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO pending_raw_deletes (r2_key) VALUES (OLD.raw_key);
END;

CREATE TRIGGER IF NOT EXISTS queue_deleted_upload
AFTER DELETE ON uploaded_attachments
BEGIN
  INSERT OR IGNORE INTO pending_raw_deletes (r2_key) VALUES (OLD.r2_key);
END;

-- 一次性清除纯验证码待办（包含来源验证码邮件已软删除的记录），保留仍有有效非验证码来源的混合待办。
DELETE FROM ai_glance_todos
WHERE json_array_length(source_message_ids_json) > 0
  AND NOT EXISTS (
    SELECT 1 FROM json_each(source_message_ids_json) src
    LEFT JOIN messages m ON m.id = src.value
    WHERE m.id IS NULL OR m.category <> 'verification'
  );
