ALTER TABLE skins ADD COLUMN IF NOT EXISTS description TEXT NULL;
ALTER TABLE skins ADD COLUMN IF NOT EXISTS issue_limit BIGINT NULL;
ALTER TABLE skins ADD COLUMN IF NOT EXISTS issued_count BIGINT NOT NULL DEFAULT 0;
ALTER TABLE skins ADD COLUMN IF NOT EXISTS shop_enabled BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE skins ADD COLUMN IF NOT EXISTS market_enabled BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE skins ADD COLUMN IF NOT EXISTS drop_sources VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE skins ADD COLUMN IF NOT EXISTS other_sources BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE skins ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1;
ALTER TABLE skins ADD COLUMN IF NOT EXISTS layout_json LONGTEXT NULL;
ALTER TABLE user_skins ADD COLUMN IF NOT EXISTS state VARCHAR(16) NOT NULL DEFAULT 'owned';
ALTER TABLE user_skins ADD COLUMN IF NOT EXISTS reserved_by BIGINT NULL;
ALTER TABLE user_skins ADD COLUMN IF NOT EXISTS destroyed_ms BIGINT NULL;
ALTER TABLE player_preferences ADD COLUMN IF NOT EXISTS selected_instance_id BIGINT NULL;

UPDATE skins s SET total_serials=GREATEST(COALESCE(total_serials,0),COALESCE((SELECT MAX(CAST(SUBSTRING_INDEX(u.serial_number,'-',-1) AS UNSIGNED)) FROM user_skins u WHERE u.skin_id=s.id AND u.serial_number REGEXP '^[0-9]+-[0-9]+$'),0));
UPDATE skins s SET issued_count=GREATEST(COALESCE(total_serials,0),(SELECT COUNT(*) FROM user_skins u WHERE u.skin_id=s.id));
UPDATE skins SET total_serials=GREATEST(COALESCE(total_serials,0),issued_count),issue_limit=GREATEST(COALESCE(max_stock,0),issued_count+GREATEST(COALESCE(stock,0),0));
UPDATE skins SET drop_sources='2,3' WHERE name IN ('Red тян','Паук','Кошка-девочка');

CREATE TABLE IF NOT EXISTS skin_market_audit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ts BIGINT NOT NULL,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  action VARCHAR(64) NOT NULL,
  entity_type VARCHAR(32) NOT NULL,
  entity_id VARCHAR(100) NOT NULL,
  operation_key VARCHAR(150) NULL,
  details LONGTEXT NOT NULL CHECK (JSON_VALID(details)),
  INDEX skin_audit_entity(entity_type,entity_id,id),
  INDEX skin_audit_actor(actor_id,id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_issuance_operations (
  operation_key VARCHAR(150) CHARACTER SET ascii PRIMARY KEY,
  player_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  skin_id BIGINT NOT NULL,
  instance_id BIGINT NOT NULL,
  result_json LONGTEXT NOT NULL CHECK (JSON_VALID(result_json))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_rarity_settings (
  rarity VARCHAR(24) PRIMARY KEY,
  compensation_pf BIGINT NOT NULL,
  pf_min BIGINT NOT NULL DEFAULT 1,
  pf_max BIGINT NOT NULL DEFAULT 9223372036854775807,
  df_min BIGINT NOT NULL DEFAULT 1,
  df_max BIGINT NOT NULL DEFAULT 9223372036854775807,
  revision BIGINT NOT NULL DEFAULT 1
) ENGINE=InnoDB;
INSERT IGNORE INTO skin_rarity_settings(rarity,compensation_pf) VALUES ('ORDINARY',5000),('EPIC',10000),('LEGENDARY',20000),('EXCLUSIVE',30000),('EXCLUSIVE+',35000);
