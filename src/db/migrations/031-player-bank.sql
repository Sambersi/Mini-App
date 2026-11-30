CREATE TABLE IF NOT EXISTS bank_settings (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  created_ms BIGINT NOT NULL,
  key_bps INT NOT NULL,
  deposit_margin_bps INT NOT NULL,
  loan_margin_bps INT NOT NULL,
  loan_steps LONGTEXT NOT NULL CHECK (JSON_VALID(loan_steps)),
  loans_open BOOLEAN NOT NULL,
  deposits_open BOOLEAN NOT NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO bank_settings(id,actor_id,created_ms,key_bps,deposit_margin_bps,loan_margin_bps,loan_steps,loans_open,deposits_open)
VALUES (1,'system',0,100,30,100,'["50000","100000","200000","350000","500000"]',0,0);

CREATE TABLE IF NOT EXISTS bank_reserve (
  id TINYINT PRIMARY KEY CHECK (id=1),
  cash BIGINT NOT NULL CHECK (cash>=0),
  reserved BIGINT NOT NULL CHECK (reserved>=0),
  settings_id BIGINT NOT NULL,
  FOREIGN KEY (settings_id) REFERENCES bank_settings(id),
  CHECK (cash>=reserved)
) ENGINE=InnoDB;

INSERT IGNORE INTO bank_reserve(id,cash,reserved,settings_id) VALUES (1,0,0,1);

CREATE TABLE IF NOT EXISTS bank_deposits (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  player_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  principal BIGINT NOT NULL CHECK (principal>0),
  interest_total BIGINT NOT NULL CHECK (interest_total>=0),
  interest_paid BIGINT NOT NULL DEFAULT 0 CHECK (interest_paid>=0 AND interest_paid<=interest_total),
  rate_bps INT NOT NULL,
  settings_id BIGINT NOT NULL,
  opened_ms BIGINT NOT NULL,
  matures_ms BIGINT NOT NULL,
  withdrawn_ms BIGINT NULL,
  next_payment_ms BIGINT NULL,
  FOREIGN KEY (player_id) REFERENCES players(telegram_id),
  FOREIGN KEY (settings_id) REFERENCES bank_settings(id),
  INDEX bank_deposits_player(player_id,withdrawn_ms,matures_ms),
  INDEX bank_deposits_due(next_payment_ms,id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bank_loans (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  player_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  principal BIGINT NOT NULL CHECK (principal>0),
  principal_due BIGINT NOT NULL CHECK (principal_due>=0 AND principal_due<=principal),
  interest_due BIGINT NOT NULL CHECK (interest_due>=0),
  rate_bps INT NOT NULL,
  tier_index INT NOT NULL,
  tier_ceiling BIGINT NOT NULL,
  settings_id BIGINT NOT NULL,
  opened_ms BIGINT NOT NULL,
  due_ms BIGINT NOT NULL,
  closed_ms BIGINT NULL,
  active_player VARCHAR(32) CHARACTER SET ascii AS (IF(closed_ms IS NULL,player_id,NULL)) PERSISTENT,
  UNIQUE KEY bank_loan_active(active_player),
  INDEX bank_loans_due(closed_ms,due_ms),
  FOREIGN KEY (player_id) REFERENCES players(telegram_id),
  FOREIGN KEY (settings_id) REFERENCES bank_settings(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bank_credit_progress (
  player_id VARCHAR(32) CHARACTER SET ascii PRIMARY KEY,
  tier_index INT NOT NULL CHECK (tier_index>=0),
  FOREIGN KEY (player_id) REFERENCES players(telegram_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bank_journal (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  operation_key VARCHAR(155) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  ts BIGINT NOT NULL,
  player_id VARCHAR(32) CHARACTER SET ascii NULL,
  type VARCHAR(32) CHARACTER SET ascii NOT NULL,
  cash_delta BIGINT NOT NULL,
  reserved_delta BIGINT NOT NULL,
  details LONGTEXT NOT NULL CHECK (JSON_VALID(details)),
  INDEX bank_journal_time(ts,type),
  INDEX bank_journal_player(player_id,id),
  FOREIGN KEY (player_id) REFERENCES players(telegram_id)
) ENGINE=InnoDB;
