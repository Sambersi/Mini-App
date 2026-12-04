const historicalDiceResults = `
  SELECT b.amount, b.is_winner AS won, COALESCE(b.win_amount, 0) AS payout,
         r.end_ts AS finished_at, r.round_id
  FROM dice_bets_log b
  JOIN dice_rounds_log r ON r.round_id = b.round_id
  WHERE b.user_id = ? AND r.status = 'finished' AND b.total_points IS NOT NULL
`;

function createDiceStatistics(runtime) {
  return async function getDiceStatisticsRows(playerId) {
    return runtime.many(`
      SELECT * FROM (
      SELECT b.amount,
             JSON_UNQUOTE(JSON_EXTRACT(m.result_json, '$.winner')) = b.user_id AS won,
             CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(m.result_json, '$.winner')) = b.user_id
                  THEN CAST(JSON_EXTRACT(m.result_json, '$.credited') AS SIGNED) ELSE 0 END AS payout,
             r.end_time AS finished_at, r.round_id
      FROM dice_bets b
      JOIN dice_bet_operations o ON o.bet_id = b.id
      JOIN dice_runtime_rounds m ON m.round_id = o.round_id
      JOIN dice_rounds r ON r.round_id = m.round_id
      WHERE b.user_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(m.result_json, '$.state')) = 'finished'
      UNION ALL
      ${historicalDiceResults}
      AND NOT EXISTS (SELECT 1 FROM dice_runtime_rounds m WHERE m.round_id = b.round_id)
      ) history
      WHERE finished_at > COALESCE((SELECT history_after_ms FROM player_statistics WHERE player_id=?),0)
      ORDER BY finished_at, round_id
    `, [String(playerId), String(playerId), String(playerId)]);
  };
}

module.exports = { createDiceStatistics, historicalDiceResults };
