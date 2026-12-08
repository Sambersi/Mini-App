ALTER TABLE crash_bets DROP INDEX hand_round,
 ADD COLUMN hand_slot VARCHAR(5) GENERATED ALWAYS AS (CASE WHEN status='cancelled' THEN NULL ELSE hand END) STORED,
 ADD UNIQUE KEY hand_round(round_id,player_id,hand_slot);
