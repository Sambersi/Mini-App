CREATE TABLE IF NOT EXISTS skin_market_control (
  id TINYINT PRIMARY KEY,
  paused BOOLEAN NOT NULL DEFAULT 1,
  revision BIGINT NOT NULL DEFAULT 1
) ENGINE=InnoDB;
INSERT IGNORE INTO skin_market_control(id) VALUES (1);

CREATE TABLE IF NOT EXISTS skin_market_offers (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  owner_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  side VARCHAR(8) NOT NULL,
  skin_id BIGINT NOT NULL,
  instance_id BIGINT NULL,
  asset VARCHAR(8) NOT NULL,
  price BIGINT NOT NULL,
  quantity INT NOT NULL,
  remaining INT NOT NULL,
  filled INT NOT NULL DEFAULT 0,
  reserved_amount BIGINT NOT NULL DEFAULT 0,
  state VARCHAR(16) NOT NULL DEFAULT 'open',
  revision BIGINT NOT NULL DEFAULT 1,
  created_ms BIGINT NOT NULL,
  updated_ms BIGINT NOT NULL,
  INDEX market_list(side,state,skin_id,id),
  INDEX market_owner(owner_id,state,id),
  INDEX market_instance(instance_id,state)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_market_quotes (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  expires_ms BIGINT NOT NULL,
  fingerprint CHAR(64) CHARACTER SET ascii NOT NULL,
  request_json LONGTEXT NOT NULL CHECK (JSON_VALID(request_json)),
  terms_json LONGTEXT NOT NULL CHECK (JSON_VALID(terms_json)),
  INDEX market_quote_expiry(expires_ms)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_market_operations (
  operation_key VARCHAR(150) CHARACTER SET ascii PRIMARY KEY,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  request_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  result_json LONGTEXT NULL CHECK (result_json IS NULL OR JSON_VALID(result_json))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_market_trades (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  offer_id BIGINT NOT NULL,
  instance_id BIGINT NOT NULL,
  buyer_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  seller_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  asset VARCHAR(8) NOT NULL,
  price BIGINT NOT NULL,
  fee BIGINT NOT NULL,
  created_ms BIGINT NOT NULL,
  snapshot LONGTEXT NOT NULL CHECK (JSON_VALID(snapshot)),
  INDEX market_trade_buyer(buyer_id,id),
  INDEX market_trade_seller(seller_id,id),
  INDEX market_trade_instance(instance_id,id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_market_restrictions (
  player_id VARCHAR(32) CHARACTER SET ascii PRIMARY KEY,
  buy_blocked BOOLEAN NOT NULL DEFAULT 0,
  sell_blocked BOOLEAN NOT NULL DEFAULT 0,
  expires_ms BIGINT NULL,
  reason TEXT NOT NULL,
  actor_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  updated_ms BIGINT NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_market_appeals (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  trade_id BIGINT NOT NULL,
  player_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  message TEXT NOT NULL,
  images_json LONGTEXT NOT NULL CHECK (JSON_VALID(images_json)),
  state VARCHAR(16) NOT NULL DEFAULT 'open',
  resolution TEXT NULL,
  actor_id VARCHAR(32) CHARACTER SET ascii NULL,
  created_ms BIGINT NOT NULL,
  updated_ms BIGINT NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS skin_market_notifications (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  event_key VARCHAR(150) CHARACTER SET ascii NOT NULL UNIQUE,
  player_id VARCHAR(32) CHARACTER SET ascii NOT NULL,
  trade_id BIGINT NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'pending',
  next_ms BIGINT NOT NULL DEFAULT 0,
  attempts INT NOT NULL DEFAULT 0,
  lease_ms BIGINT NOT NULL DEFAULT 0,
  token CHAR(36) CHARACTER SET ascii NULL,
  INDEX market_notification_work(state,next_ms)
) ENGINE=InnoDB;
