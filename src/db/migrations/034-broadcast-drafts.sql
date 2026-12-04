CREATE TABLE IF NOT EXISTS broadcast_chats (
  chat_id VARCHAR(32) CHARACTER SET ascii PRIMARY KEY,
  type VARCHAR(16) NOT NULL,
  title TEXT NOT NULL,
  available BOOLEAN NULL,
  updated_ms BIGINT NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS broadcast_drafts (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  actor_name TEXT NOT NULL,
  source_id CHAR(36) CHARACTER SET ascii NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  payload LONGTEXT NOT NULL CHECK (JSON_VALID(payload)),
  created_ms BIGINT NOT NULL,
  updated_ms BIGINT NOT NULL,
  INDEX broadcast_drafts_time(updated_ms)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS broadcast_editor_sessions (
  actor_id VARCHAR(32) CHARACTER SET ascii PRIMARY KEY,
  draft_id CHAR(36) CHARACTER SET ascii NULL,
  mode VARCHAR(16) NOT NULL DEFAULT 'idle',
  part_index INT NULL,
  preview_json LONGTEXT NULL CHECK (preview_json IS NULL OR JSON_VALID(preview_json))
) ENGINE=InnoDB;
