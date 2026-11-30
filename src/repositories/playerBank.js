'use strict';

const { DAY, bankError } = require('../services/bankTerms');

const openLoan = 'SELECT * FROM bank_loans WHERE active_player=?';
const unsettledDeposit = 'player_id=? AND (withdrawn_ms IS NULL OR interest_paid<interest_total)';
const reserveSelect = 'SELECT cash,reserved,settings_id FROM bank_reserve WHERE id=1';

async function hasBankObligations(runtime, id) {
  return Boolean(await runtime.one(openLoan, [id]) ||
    await runtime.one('SELECT id FROM bank_deposits WHERE ' + unsettledDeposit + ' LIMIT 1', [id]));
}

async function changeBankReserve(runtime, { key, type, playerId = null, cash = 0n, reserved = 0n, now, details = {} }) {
  const result = await runtime.execute(
    'UPDATE bank_reserve SET cash=cash+CAST(? AS SIGNED),reserved=reserved+CAST(? AS SIGNED) WHERE id=1 AND cash+CAST(? AS SIGNED)>=reserved+CAST(? AS SIGNED) AND reserved+CAST(? AS SIGNED)>=0',
    [String(cash), String(reserved), String(cash), String(reserved), String(reserved)]);
  if (result.changes !== 1) bankError('BANK_RESERVE_LOW');
  await runtime.execute(
    'INSERT INTO bank_journal(operation_key,ts,player_id,type,cash_delta,reserved_delta,details) VALUES (?,?,?,?,?,?,?)',
    [key, now, playerId, type, String(cash), String(reserved), JSON.stringify(details)]);
}

function createBankViews(runtime, now) {
  async function getBankOverview(id) {
    return runtime.transaction(async () => {
      const reserve = await runtime.one(reserveSelect);
      const settings = await runtime.one('SELECT * FROM bank_settings WHERE id=?', [reserve.settings_id]);
      const loan = await runtime.one(openLoan, [id]);
      const progress = await runtime.one('SELECT tier_index FROM bank_credit_progress WHERE player_id=?', [id]);
      const deposits = await runtime.one(`
        SELECT COALESCE(SUM(CASE WHEN withdrawn_ms IS NULL THEN principal ELSE 0 END),0) AS principal,
               COALESCE(SUM(CASE WHEN withdrawn_ms IS NULL AND matures_ms<=? THEN principal ELSE 0 END),0) AS available,
               MIN(CASE WHEN withdrawn_ms IS NULL AND matures_ms>? THEN matures_ms END) AS next_maturity,
               COALESCE(SUM(interest_total-interest_paid),0) AS remaining_interest
        FROM bank_deposits WHERE ${unsettledDeposit}
      `, [now(), now(), id]);
      const next = deposits.next_maturity == null ? null : await runtime.one(
        'SELECT SUM(principal) AS amount FROM bank_deposits WHERE player_id=? AND withdrawn_ms IS NULL AND matures_ms=?',
        [id, deposits.next_maturity]);
      return { settings, loan, deposits, nextAmount: next?.amount ?? 0, tier: progress?.tier_index ?? 0 };
    });
  }

  async function getBankAdministration() {
    const time = now();
    return runtime.transaction(async () => {
      const reserve = await runtime.one(reserveSelect);
      const settings = await runtime.one('SELECT * FROM bank_settings WHERE id=?', [reserve.settings_id]);
      const loans = await runtime.one(`
        SELECT COUNT(*) AS total, COALESCE(SUM(principal_due),0) AS principal,
               COALESCE(SUM(CASE WHEN due_ms<=? THEN principal_due+interest_due END),0) AS overdue,
               COUNT(CASE WHEN due_ms<=? THEN 1 END) AS debtors
        FROM bank_loans WHERE closed_ms IS NULL
      `, [time, time]);
      const maturities = await runtime.one(`
        SELECT COALESCE(SUM(CASE WHEN withdrawn_ms IS NULL AND matures_ms<=? THEN principal END),0) AS principal,
               COALESCE(SUM(interest_total-interest_paid),0) AS interest
        FROM bank_deposits WHERE withdrawn_ms IS NULL OR interest_paid<interest_total
      `, [time + 7 * DAY]);
      const flows = await runtime.many(`
        SELECT type, SUM(CASE WHEN ts>=? THEN cash_delta ELSE 0 END) AS week, SUM(cash_delta) AS month
        FROM bank_journal WHERE ts>=? GROUP BY type
        UNION ALL
        SELECT 'bank_loan_interest',
               COALESCE(SUM(CASE WHEN ts>=? THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(details,'$.interestPaid')) AS UNSIGNED) ELSE 0 END),0),
               COALESCE(SUM(CAST(JSON_UNQUOTE(JSON_EXTRACT(details,'$.interestPaid')) AS UNSIGNED)),0)
        FROM bank_journal WHERE ts>=? AND type='bank_repay'
      `, [time - 7 * DAY, time - 30 * DAY, time - 7 * DAY, time - 30 * DAY]);
      return { reserve, settings, loans, maturities, flows };
    });
  }

  return {
    getBankOverview, getBankAdministration,
    getBankHistory: (id, before = '9223372036854775807') => runtime.many(
      'SELECT id,ts,type,cash_delta,details FROM bank_journal WHERE player_id=? AND id<? ORDER BY id DESC LIMIT 7', [id, before]),
    getBankPlayerMentions: () => runtime.many(`
      SELECT p.telegram_id AS player_id,l.due_ms,s.disable_hyperlink
      FROM players p LEFT JOIN bank_loans l ON l.active_player=p.telegram_id
      LEFT JOIN player_preferences s ON s.player_id=p.telegram_id
      WHERE p.archived_at_ms IS NULL AND (l.active_player IS NOT NULL OR s.disable_hyperlink=1)
    `),
    async getDiceBankSimulation() {
      const first = Math.floor(now() / DAY) - 30;
      const rows = await runtime.many(`
      SELECT r.end_ts DIV 86400000 AS day, COUNT(*) AS rounds,
             SUM(CAST(JSON_EXTRACT(m.result_json,'$.totalBank') AS UNSIGNED) -
                 CAST(JSON_EXTRACT(m.result_json,'$.prize') AS UNSIGNED)) AS commission
      FROM dice_runtime_rounds m JOIN dice_rounds_log r USING (round_id)
      WHERE r.end_ts>=? AND r.end_ts<? AND r.status='finished' AND r.winner_id IS NOT NULL AND m.result_json IS NOT NULL
      GROUP BY day ORDER BY day
      `, [first * DAY, (first + 30) * DAY]);
      const days = Array(30).fill(0n);
      let rounds = 0;
      for (const row of rows) {
        days[Number(row.day) - first] = BigInt(row.commission);
        rounds += Number(row.rounds);
      }
      const sum = values => values.reduce((total, value) => total + value, 0n);
      const weeks = days.slice(0, 24).map((_, i) => sum(days.slice(i, i + 7)));
      return { rounds, activeDays: rows.length, commission: String(sum(days)), weakWeek: String(weeks.reduce((min, week) => week < min ? week : min)) };
    },
  };
}

module.exports = { openLoan, reserveSelect, hasBankObligations, changeBankReserve, createBankViews };
