CREATE TABLE IF NOT EXISTS web_bonus_wheel_settings (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  normal_pf LONGTEXT NOT NULL CHECK (JSON_VALID(normal_pf)),
  mega_pf LONGTEXT NOT NULL CHECK (JSON_VALID(mega_pf)),
  actor_id VARCHAR(32) CHARACTER SET ascii NULL,
  created_ms BIGINT NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO web_bonus_wheel_settings(id,normal_pf,mega_pf,created_ms)
VALUES (1,'["100","250","500","750","1000","2000","3000","5000"]','["300","750","1500","2250","3000","6000","9000","15000"]',0);
