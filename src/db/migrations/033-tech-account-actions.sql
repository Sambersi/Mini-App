CREATE TABLE IF NOT EXISTS removed_player_accounts (
  telegram_id VARCHAR(32) CHARACTER SET ascii PRIMARY KEY,
  numeric_id BIGINT NULL UNIQUE,
  removed_ms BIGINT NOT NULL,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tech_account_operations (
  operation_key VARCHAR(100) CHARACTER SET ascii PRIMARY KEY,
  request_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  player_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  created_ms BIGINT NOT NULL,
  result_json LONGTEXT NULL CHECK (result_json IS NULL OR JSON_VALID(result_json))
) ENGINE=InnoDB;

ALTER TABLE player_statistics ADD COLUMN IF NOT EXISTS history_after_ms BIGINT NOT NULL DEFAULT 0;
ALTER TABLE wallet_entries DROP FOREIGN KEY IF EXISTS wallet_entries_ibfk_1;
ALTER TABLE inventory_entries DROP FOREIGN KEY IF EXISTS inventory_entries_ibfk_1;
ALTER TABLE telegram_payments DROP FOREIGN KEY IF EXISTS telegram_payments_ibfk_1;
ALTER TABLE bank_deposits DROP FOREIGN KEY IF EXISTS bank_deposits_ibfk_1;
ALTER TABLE bank_loans DROP FOREIGN KEY IF EXISTS bank_loans_ibfk_1;
ALTER TABLE bank_journal DROP FOREIGN KEY IF EXISTS bank_journal_ibfk_1;
ALTER TABLE promo_redemptions DROP FOREIGN KEY IF EXISTS promo_redemptions_ibfk_1;
ALTER TABLE registration_completions DROP FOREIGN KEY IF EXISTS registration_completions_ibfk_1;
