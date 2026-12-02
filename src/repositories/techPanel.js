'use strict';

function createTechPanelReads(runtime) {
  async function getTechOverview() {
    const players = await runtime.one(
      'SELECT COUNT(*) AS players FROM players WHERE archived_at_ms IS NULL AND registered=1',
    );
    const balances = await runtime.many(
      "SELECT w.asset,w.bucket,SUM(w.balance) AS amount FROM wallets w JOIN players p ON p.telegram_id=w.player_id " +
      "WHERE p.archived_at_ms IS NULL AND p.registered=1 AND w.asset IN ('PF','DF') GROUP BY w.asset,w.bucket",
    );
    return { ...players, balances };
  }

  async function getTechReportPage({ cursor, pending }) {
    return runtime.many(
      'SELECT r.id,r.username,r.report_text,r.status,r.admin_response,r.admin_username,p.numeric_id ' +
      'FROM reports r LEFT JOIN players p ON p.telegram_id=r.user_id WHERE 1=1' +
      (cursor ? ' AND r.id<?' : '') + (pending ? " AND r.status='not_answered'" : '') +
      ' ORDER BY r.id DESC LIMIT 31', cursor ? [cursor] : [],
    );
  }

  async function getTechBanPage({ cursor, numericId }) {
    const now = Math.floor(Date.now() / 1000);
    return runtime.many(
      'SELECT b.player_id,b.reason,b.banned_until,p.display_name AS username,p.numeric_id,' +
      "(SELECT COALESCE(f.actor_name_snapshot,a.display_name) FROM finance_log f LEFT JOIN players a ON a.telegram_id=f.actor_user_id " +
      "WHERE f.target_user_id=b.player_id AND f.type='ban' AND f.success=1 ORDER BY f.ts DESC,f.id DESC LIMIT 1) AS admin_name " +
      'FROM player_bans b LEFT JOIN players p ON p.telegram_id=b.player_id WHERE (b.banned_until IS NULL OR b.banned_until=0 OR b.banned_until>?)' +
      (numericId ? ' AND p.numeric_id=?' : '') + (cursor ? ' AND b.player_id>?' : '') + ' ORDER BY b.player_id LIMIT 31',
      [now, ...(numericId ? [numericId] : []), ...(cursor ? [cursor] : [])],
    );
  }

  async function lockTechPlayer(id) {
    return runtime.one('SELECT telegram_id FROM players WHERE telegram_id=? AND archived_at_ms IS NULL FOR UPDATE', [id]);
  }

  return { getTechOverview, getTechReportPage, getTechBanPage, lockTechPlayer };
}

module.exports = { createTechPanelReads };
