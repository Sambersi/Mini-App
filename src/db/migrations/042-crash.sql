CREATE TABLE IF NOT EXISTS crash_state (
 id TINYINT PRIMARY KEY, round_id VARCHAR(36)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
INSERT IGNORE INTO crash_state(id) VALUES (1);
CREATE TABLE IF NOT EXISTS crash_rounds (
 id VARCHAR(36) PRIMARY KEY, seed VARCHAR(64) NOT NULL, commitment VARCHAR(64) NOT NULL,
 start_ms BIGINT NOT NULL, crash_ms BIGINT NOT NULL, crash_cents INT NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'active', INDEX(status,start_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
CREATE TABLE IF NOT EXISTS crash_bets (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, round_id VARCHAR(36) NOT NULL,
 player_id VARCHAR(64) NOT NULL, hand VARCHAR(5) NOT NULL, amount BIGINT NOT NULL,
 auto_cents INT, status VARCHAR(16) NOT NULL DEFAULT 'active', cash_cents INT,
 payout BIGINT NOT NULL DEFAULT 0, burned BIGINT NOT NULL DEFAULT 0,
 UNIQUE KEY hand_round(round_id,player_id,hand), INDEX(round_id,status), INDEX(player_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
