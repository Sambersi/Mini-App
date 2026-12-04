CREATE TABLE IF NOT EXISTS broadcast_runs (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  draft_id CHAR(36) CHARACTER SET ascii NOT NULL,
  author_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  author_name TEXT NOT NULL,
  confirmed_by VARCHAR(32) CHARACTER SET ascii NOT NULL,
  confirmed_name TEXT NOT NULL,
  stopped_by VARCHAR(32) CHARACTER SET ascii NULL,
  stopped_ms BIGINT NULL,
  created_ms BIGINT NOT NULL,
  finished_ms BIGINT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'queued',
  snapshot LONGTEXT NOT NULL CHECK (JSON_VALID(snapshot)),
  worker_token CHAR(36) CHARACTER SET ascii NULL,
  lease_until_ms BIGINT NOT NULL DEFAULT 0,
  INDEX broadcast_runs_time(created_ms),
  INDEX broadcast_runs_work(state,lease_until_ms)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS broadcast_deliveries (
  run_id CHAR(36) CHARACTER SET ascii NOT NULL,
  target_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  part_index INT NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'pending',
  message_id BIGINT NULL,
  finished_ms BIGINT NULL,
  error_code VARCHAR(64) NULL,
  PRIMARY KEY(run_id,target_id,part_index),
  FOREIGN KEY(run_id) REFERENCES broadcast_runs(id)
) ENGINE=InnoDB;
