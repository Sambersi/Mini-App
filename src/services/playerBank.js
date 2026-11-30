'use strict';

const { createHash } = require('node:crypto');
const { lockWallet, saveWallet } = require('../repositories/wallets');
const { getBan } = require('../repositories/financeControls');
const { mainLimit, isBanned } = require('./financePolicy');
const { openLoan, reserveSelect, changeBankReserve, createBankViews } = require('../repositories/playerBank');
const { DAY, TERM, BANK_LEVEL, MAX_PF, bankError, parseBankAmount, interestAt, taxSplit, bankRates } = require('./bankTerms');

const actions = ['deposit', 'withdraw', 'loan', 'repay', 'tax'];
const versions = 'SELECT * FROM bank_settings WHERE id=?';
const quoteLifetime = 120_000;
const hashOf = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const idPattern = /^\d{1,32}$/;

function actionKey(prefix, playerId, eventId) {
  if (!idPattern.test(playerId) || !/^\d{1,16}$/.test(eventId)) bankError('BANK_CONFIRM_INVALID');
  return prefix + ':' + playerId + ':' + eventId;
}

function createPlayerBank(runtime, { runTransaction, now = Date.now, mainAdmin = '' }) {
  async function lockPlayer(connection, playerId, { opening = false } = {}) {
    const player = await runtime.one('SELECT registered,archived_at_ms FROM players WHERE telegram_id=? FOR UPDATE', [playerId]);
    if (!player?.registered || player.archived_at_ms != null) bankError('PLAYER_MISSING');
    const card = await runtime.one('SELECT account_level,account_blocked FROM player_cards WHERE player_id=? FOR UPDATE', [playerId]);
    if (!card) bankError('FINANCE_CONTROLS_MISSING');
    if (opening && Number(card.account_level) < BANK_LEVEL) bankError('BANK_LEVEL');
    if (opening && (card.account_blocked || isBanned(await getBan(connection, playerId), now() / 1000))) bankError('BANK_BLOCKED');
    const mainWallet = { playerId, asset: 'PF', bucket: 'main' };
    const cardWallet = { playerId, asset: 'PF', bucket: 'card' };
    const main = await lockWallet(connection, mainWallet);
    return { mainWallet, cardWallet, main, ceiling: mainLimit(Number(card.account_level)) };
  }

  async function lockReserve() {
    const reserve = await runtime.one(reserveSelect + ' FOR UPDATE');
    return { ...reserve, free: BigInt(reserve.cash) - BigInt(reserve.reserved) };
  }

  async function terms(connection, playerId, input) {
    const { kind, amount } = input;
    const account = await lockPlayer(connection, playerId, { opening: ['deposit', 'loan', 'tax'].includes(kind) });
    const { main, ceiling, cardWallet } = account;
    const count = amount == null ? null : parseBankAmount(amount);
    const time = now();
    const data = { kind };
    let value = count;
    if (kind === 'withdraw') {
      const rows = await runtime.many('SELECT id,principal FROM bank_deposits WHERE player_id=? AND withdrawn_ms IS NULL AND matures_ms<=? ORDER BY id FOR UPDATE', [playerId, time]);
      value = rows.reduce((total, row) => total + BigInt(row.principal), 0n);
      if (!value) bankError('BANK_NOTHING_TO_WITHDRAW');
      data.ids = rows.map(row => String(row.id));
    }
    if (kind === 'repay' || kind === 'loan') {
      const loan = await runtime.one(openLoan + ' FOR UPDATE', [playerId]);
      if (kind === 'loan' && loan) bankError('BANK_ACTIVE_LOAN');
      if (kind === 'repay') {
        if (!loan) bankError('BANK_NO_LOAN');
        const due = BigInt(loan.principal_due) + BigInt(loan.interest_due);
        value = count ?? due;
        if (value > due) bankError('BANK_PAYMENT_TOO_HIGH');
        data.loanId = String(loan.id);
        const principalPaid = value < BigInt(loan.principal_due) ? value : BigInt(loan.principal_due);
        data.principalPaid = String(principalPaid);
        data.interestPaid = String(value - principalPaid);
        return checkedTerms(data, value, account, { loan });
      }
    }
    if (kind === 'tax') {
      const card = await lockWallet(connection, cardWallet);
      const split = taxSplit(main, card);
      if (!split.amount) bankError('BANK_TAX_ZERO');
      value = split.amount;
      data.mainPart = String(split.mainPart);
      data.cardPart = String(split.cardPart);
      data.mainBefore = String(main);
      data.cardBefore = String(card);
      return checkedTerms(data, value, account, { card });
    }
    if (kind === 'deposit' || kind === 'loan') {
      const reserve = await lockReserve();
      const settings = await runtime.one(versions, [reserve.settings_id]);
      data.settingsId = String(settings.id);
      const rates = bankRates(settings);
      if (kind === 'deposit') {
        if (!Number(settings.deposits_open)) bankError('BANK_DEPOSITS_PAUSED');
        data.rate = rates.deposit;
      } else {
        if (!Number(settings.loans_open)) bankError('BANK_LOANS_PAUSED');
        const progress = await runtime.one('SELECT tier_index FROM bank_credit_progress WHERE player_id=?', [playerId]);
        const steps = JSON.parse(settings.loan_steps);
        data.tier = Math.min(Number(progress?.tier_index ?? 0), steps.length - 1);
        data.tierCeiling = String(steps[data.tier]);
        if (count > BigInt(data.tierCeiling)) bankError('BANK_CREDIT_LIMIT');
        data.rate = rates.loan;
      }
      const interest = interestAt(count, data.rate, 7, kind === 'loan');
      data.interest = String(interest);
      if (reserve.free < (kind === 'loan' ? count : interest)) bankError('BANK_RESERVE_LOW');
    }
    if ((kind === 'withdraw' || kind === 'loan') && main + value > ceiling) {
      throw Object.assign(new Error('DESTINATION_LIMIT'), { code: 'DESTINATION_LIMIT', shortage: String(main + value - ceiling) });
    }
    return checkedTerms(data, value, account);
  }

  function checkedTerms(data, value, account, extra = {}) {
    if (['deposit', 'repay'].includes(data.kind) && account.main < value) bankError('INSUFFICIENT_FUNDS');
    return { data: { ...data, amount: String(value) }, account, ...extra };
  }

  async function createBankQuote({ playerId, eventId, kind, amount = null }) {
    if (!actions.includes(kind) || (['deposit', 'loan'].includes(kind) && amount == null)) bankError('BANK_CONFIRM_INVALID');
    const key = actionKey('bank_quote', playerId, eventId);
    const request = { kind, amount };
    const hash = hashOf(request);
    return runTransaction(async connection => {
      await runtime.execute('INSERT INTO wallet_operations(operation_key,request_hash) VALUES (?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)', [key, hash]);
      const saved = await runtime.one('SELECT request_hash,result_json FROM wallet_operations WHERE operation_key=? FOR UPDATE', [key]);
      if (saved.request_hash !== hash) bankError('OPERATION_KEY_CONFLICT');
      if (saved.result_json) return JSON.parse(saved.result_json).quote;
      const { data } = await terms(connection, playerId, request);
      const quote = { ...data, expires: now() + quoteLifetime };
      await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?', [JSON.stringify({ quote, request }), key]);
      return quote;
    });
  }

  async function applyDeal(connection, playerId, key, current) {
    const { data, account, loan, card } = current;
    const amount = BigInt(data.amount);
    const time = now();
    let cash = 0n;
    let reserved = 0n;
    let mainDelta = 0n;
    switch (data.kind) {
      case 'deposit': {
        const interest = BigInt(data.interest);
        const deposit = await runtime.execute(`
          INSERT INTO bank_deposits(player_id,principal,interest_total,rate_bps,settings_id,opened_ms,matures_ms,next_payment_ms)
          VALUES (?,?,?,?,?,?,?,?)
        `, [playerId, data.amount, data.interest, data.rate, data.settingsId, time, time + TERM, interest ? time + DAY : null]);
        data.depositId = String(deposit.lastInsertRowid);
        data.maturesMs = time + TERM;
        cash = amount;
        reserved = amount + interest;
        mainDelta = -amount;
        break;
      }
      case 'withdraw': {
        const ids = data.ids;
        await runtime.execute('UPDATE bank_deposits SET withdrawn_ms=? WHERE player_id=? AND id IN (' + ids.map(() => '?').join(',') + ')',
          [time, playerId, ...ids]);
        cash = reserved = -amount;
        mainDelta = amount;
        break;
      }
      case 'loan': {
        const interest = BigInt(data.interest);
        const loanRecord = await runtime.execute(`
          INSERT INTO bank_loans(player_id,principal,principal_due,interest_due,rate_bps,tier_index,tier_ceiling,settings_id,opened_ms,due_ms)
          VALUES (?,?,?,?,?,?,?,?,?,?)
        `, [playerId, data.amount, data.amount, data.interest, data.rate, data.tier, data.tierCeiling, data.settingsId, time, time + TERM]);
        data.loanId = String(loanRecord.lastInsertRowid);
        data.dueMs = time + TERM;
        data.due = String(amount + interest);
        cash = -amount;
        mainDelta = amount;
        break;
      }
      case 'repay': {
        const principal = BigInt(loan.principal_due) - BigInt(data.principalPaid);
        const interest = BigInt(loan.interest_due) - BigInt(data.interestPaid);
        const closed = principal + interest === 0n;
        await runtime.execute('UPDATE bank_loans SET principal_due=?,interest_due=?,closed_ms=? WHERE id=?',
          [String(principal), String(interest), closed ? time : null, loan.id]);
        if (closed && time < Number(loan.due_ms) && BigInt(loan.principal) === BigInt(loan.tier_ceiling)) {
          await runtime.execute(`
            INSERT INTO bank_credit_progress(player_id,tier_index) VALUES (?,?)
            ON DUPLICATE KEY UPDATE tier_index=GREATEST(tier_index,VALUES(tier_index))
          `, [playerId, Number(loan.tier_index) + 1]);
        }
        data.due = String(principal + interest);
        cash = amount;
        mainDelta = -amount;
        break;
      }
      case 'tax': {
        cash = amount;
        mainDelta = -BigInt(data.mainPart);
        const cardDelta = -BigInt(data.cardPart);
        if (cardDelta) await saveWallet(connection, account.cardWallet, card + cardDelta, cardDelta, key + ':card', 'bank_tax');
        break;
      }
    }
    const type = 'bank_' + data.kind;
    if (mainDelta) await saveWallet(connection, account.mainWallet, account.main + mainDelta, mainDelta, key + ':main', type);
    await changeBankReserve(runtime, { key, type, playerId, cash, reserved, now: time, details: data });
    return data;
  }

  async function executeBankQuote({ playerId, eventId }) {
    const key = actionKey('bank_quote', playerId, eventId);
    return runTransaction(async connection => {
      const receipt = await runtime.one('SELECT result_json FROM wallet_operations WHERE operation_key=? FOR UPDATE', [key]);
      if (!receipt?.result_json) bankError('BANK_CONFIRM_INVALID');
      const { quote, request, result } = JSON.parse(receipt.result_json);
      if (result) return { ...result, replayed: true };
      if (now() >= quote.expires) bankError('BANK_QUOTE_EXPIRED');
      const current = await terms(connection, playerId, request);
      const { expires, ...quotedTerms } = quote;
      if (now() >= expires) bankError('BANK_QUOTE_EXPIRED');
      if (hashOf(current.data) !== hashOf(quotedTerms)) bankError('BANK_TERMS_CHANGED');
      const executed = await applyDeal(connection, playerId, key, current);
      await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?', [JSON.stringify({ quote, request, result: executed }), key]);
      return { ...executed, replayed: false };
    });
  }

  async function payBankInterest() {
    const due = await runtime.many('SELECT id,player_id FROM bank_deposits WHERE next_payment_ms<=? ORDER BY next_payment_ms,id LIMIT 30', [now()]);
    for (const item of due) {
      await runTransaction(async connection => {
        const account = await lockPlayer(connection, item.player_id);
        const row = await runtime.one('SELECT * FROM bank_deposits WHERE id=? FOR UPDATE', [item.id]);
        const time = now();
        if (row.next_payment_ms == null || Number(row.next_payment_ms) > time) return;
        const days = Math.min(7, Math.floor((time - Number(row.opened_ms)) / DAY));
        const accrued = interestAt(row.principal, row.rate_bps, days);
        const paid = BigInt(row.interest_paid);
        const room = account.ceiling > account.main ? account.ceiling - account.main : 0n;
        const owed = accrued - paid;
        const amount = owed < room ? owed : room;
        const totalPaid = paid + amount;
        if (amount > 0n) {
          const key = 'bank_interest:' + row.id + ':' + totalPaid;
          await saveWallet(connection, account.mainWallet, account.main + amount, amount, key, 'bank_interest');
          await changeBankReserve(runtime, { key, type: 'bank_interest', playerId: row.player_id,
            cash: -amount, reserved: -amount, now: time, details: { depositId: String(row.id), days, amount: String(amount) } });
        }
        const next = totalPaid === BigInt(row.interest_total) ? null
          : amount < owed ? time + 60_000 : Number(row.opened_ms) + (days + 1) * DAY;
        await runtime.execute('UPDATE bank_deposits SET interest_paid=?,next_payment_ms=? WHERE id=?', [String(totalPaid), next, row.id]);
      });
    }
  }

  async function bankAdmin({ actorId, eventId, kind, value, reason, expectedSettingsId }) {
    if (!mainAdmin || actorId !== mainAdmin) bankError('BANK_ADMIN_ONLY');
    const key = actionKey('bank_admin', actorId, eventId);
    const hash = hashOf([kind, value, reason, expectedSettingsId]);
    return runTransaction(async connection => {
      await runtime.execute('INSERT INTO wallet_operations(operation_key,request_hash) VALUES (?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)', [key, hash]);
      const receipt = await runtime.one('SELECT request_hash,result_json FROM wallet_operations WHERE operation_key=? FOR UPDATE', [key]);
      if (receipt.request_hash !== hash) bankError('OPERATION_KEY_CONFLICT');
      if (receipt.result_json) return { ...JSON.parse(receipt.result_json), replayed: true };
      const time = now();
      let result;
      if (kind === 'transfer' || kind === 'mint') {
        const amount = parseBankAmount(value);
        if (typeof reason !== 'string' || !reason.trim() || reason.length > 200) bankError('BANK_REASON_REQUIRED');
        if (kind === 'transfer') {
          const account = await lockPlayer(connection, actorId);
          if (account.main < amount) bankError('INSUFFICIENT_FUNDS');
          await saveWallet(connection, account.mainWallet, account.main - amount, -amount, key + ':main', 'bank_capital_transfer');
        }
        await changeBankReserve(runtime, { key, type: 'bank_capital_' + kind, playerId: actorId, cash: amount,
          now: time, details: { reason: reason.trim(), amount: String(amount) } });
        result = { kind, amount: String(amount) };
      } else {
        const reserve = await lockReserve();
        if (expectedSettingsId != null && String(reserve.settings_id) !== expectedSettingsId) {
          bankError('BANK_TERMS_CHANGED');
        }
        const previous = await runtime.one(versions, [reserve.settings_id]);
        const settings = changeSettings(previous, kind, value);
        const row = await runtime.execute(`
          INSERT INTO bank_settings(actor_id,created_ms,key_bps,deposit_margin_bps,loan_margin_bps,loan_steps,loans_open,deposits_open)
          VALUES (?,?,?,?,?,?,?,?)
        `, [actorId, time, settings.key_bps, settings.deposit_margin_bps, settings.loan_margin_bps,
          settings.loan_steps, settings.loans_open, settings.deposits_open]);
        await runtime.execute('UPDATE bank_reserve SET settings_id=? WHERE id=1', [String(row.lastInsertRowid)]);
        result = { kind, settingsId: String(row.lastInsertRowid) };
      }
      await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?', [JSON.stringify(result), key]);
      return result;
    });
  }

  function changeSettings(previous, kind, value) {
    if (kind === 'rates') {
      if (!Array.isArray(value) || value.length !== 3 || value.some(rate => !Number.isInteger(rate) || rate < 0 || rate > 10000) || value[0] + value[2] > 10000) bankError('BANK_SETTINGS_INVALID');
      const [key_bps, deposit_margin_bps, loan_margin_bps] = value;
      return { ...previous, key_bps, deposit_margin_bps, loan_margin_bps };
    }
    if (kind === 'steps') {
      if (!Array.isArray(value) || value.length < 1 || value.length > 20) bankError('BANK_SETTINGS_INVALID');
      const steps = value.map(parseBankAmount);
      if (steps.some((step, i) => step > mainLimit(20) || (i > 0 && step <= steps[i - 1]))) bankError('BANK_SETTINGS_INVALID');
      return { ...previous, loan_steps: JSON.stringify(steps.map(String)) };
    }
    if (['loans', 'deposits'].includes(kind) && [0, 1].includes(value)) return { ...previous, [kind + '_open']: value };
    bankError('BANK_SETTINGS_INVALID');
  }

  return { ...createBankViews(runtime, now), createBankQuote, executeBankQuote, payBankInterest, bankAdmin };
}

module.exports = { createPlayerBank };
