CREATE TABLE IF NOT EXISTS dream_randomness (
 round_id VARCHAR(36) PRIMARY KEY, seed CHAR(64) CHARACTER SET ascii NOT NULL,
 commitment CHAR(64) CHARACTER SET ascii NOT NULL, created_ms BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
CREATE INDEX IF NOT EXISTS dream_round_finished ON dream_rounds(status,finished_ms,id);
CREATE INDEX IF NOT EXISTS dream_bet_owner_page ON dream_bets(player_id,id);
