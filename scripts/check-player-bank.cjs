'use strict';

const assert = require('node:assert/strict');
const { createMysqlApi } = require('../src/db/api');
const { DAY, TERM } = require('../src/services/bankTerms');

async function runPlayerBankChecks({ pool, runtime, create, one }) {
  const depositor = '900000081', borrower = '900000082', admin = '900000083';
  let now = 1_000_000_000_000;
  const api = createMysqlApi(runtime, { now: () => now, mainAdmin: admin });
  for (const playerId of [depositor, borrower, admin]) {
    await create(playerId);
    await pool.execute('UPDATE players SET registered=1 WHERE telegram_id=?', [playerId]);
    await pool.execute('UPDATE player_cards SET account_level=5,card_number=? WHERE player_id=?', [playerId, playerId]);
    await pool.execute("UPDATE wallets SET balance=? WHERE player_id=? AND asset='PF' AND bucket='main'",
      [playerId === borrower ? 100_000 : 500_000, playerId]);
  }
  await pool.execute("UPDATE wallets SET balance=20000 WHERE player_id=? AND asset='PF' AND bucket='card'", [depositor]);
  await pool.execute("UPDATE wallets SET balance=1000 WHERE player_id=? AND asset='PF' AND bucket='card'", [borrower]);
  const wallet = async (playerId, bucket = 'main') => BigInt((await one(
    "SELECT balance FROM wallets WHERE player_id=? AND asset='PF' AND bucket=?", [playerId, bucket])).balance);
  const report = () => api.getBankAdministration();
  const command = (eventId, kind, value, reason) => api.bankAdmin({ actorId: admin, eventId, kind, value, reason });
  const quote = (playerId, eventId, kind, amount) => api.createBankQuote({ playerId, eventId, kind, amount });
  const settle = (playerId, eventId) => api.executeBankQuote({ playerId, eventId });
  const doDeal = async (playerId, eventId, kind, amount) => {
    await quote(playerId, eventId, kind, amount);
    return settle(playerId, eventId);
  };
  const transfer = (playerId, recipientId, operationKey) => api.performCardFinance({
    kind: 'transfer', playerId, recipientId, operationKey, amountText: '100',
  });
  const assertReserve = async () => {
    const { cash, reserved } = (await report()).reserve;
    const sums = await one('SELECT SUM(cash_delta) AS cash,SUM(reserved_delta) AS reserved FROM bank_journal');
    const liabilities = await one(`
      SELECT SUM(CASE WHEN withdrawn_ms IS NULL THEN principal ELSE 0 END + interest_total - interest_paid) AS total
      FROM bank_deposits
    `);
    assert.ok(BigInt(cash) >= BigInt(reserved));
    assert.equal(BigInt(cash), BigInt(sums.cash));
    assert.equal(BigInt(reserved), BigInt(sums.reserved));
    assert.equal(BigInt(reserved), BigInt(liabilities.total ?? 0));
  };
  await assert.rejects(quote(depositor, '1', 'deposit', '200000'), { code: 'BANK_DEPOSITS_PAUSED' });
  await assert.rejects(quote(borrower, '2', 'loan', '50000'), { code: 'BANK_LOANS_PAUSED' });
  await assert.rejects(api.bankAdmin({ actorId: borrower, eventId: '1', kind: 'mint', value: '1' }), { code: 'BANK_ADMIN_ONLY' });
  const beforeMint = BigInt((await report()).reserve.cash);
  const capital = await Promise.all(Array.from({ length: 10 }, () => command('10', 'mint', '1000000', 'Fixture')));
  assert.equal(capital.filter(row => !row.replayed).length, 1);
  assert.equal(BigInt((await report()).reserve.cash) - beforeMint, 1_000_000n);
  const originalVersion = String((await report()).settings.id);
  const toggle = { actorId: admin, eventId: '11', kind: 'deposits', value: 1, expectedSettingsId: originalVersion };
  await api.bankAdmin(toggle);
  assert.equal((await api.bankAdmin(toggle)).replayed, true);
  await assert.rejects(api.bankAdmin({ ...toggle, eventId: '110', value: 0 }), { code: 'BANK_TERMS_CHANGED' });
  await command('12', 'loans', 1);
  await command('13', 'transfer', '1000', 'Fixture');
  assert.equal(await wallet(admin), 499_000n);
  const base = BigInt((await report()).reserve.cash);

  const first = await quote(depositor, '20', 'deposit', '200000');
  assert.equal(first.interest, '1400');
  await assert.rejects(settle(borrower, '20'), { code: 'BANK_CONFIRM_INVALID' });
  const confirmations = await Promise.all(Array.from({ length: 20 }, () => settle(depositor, '20')));
  assert.equal(confirmations.filter(row => !row.replayed).length, 1);
  assert.equal(await wallet(depositor), 300_000n);
  assert.equal(BigInt((await report()).reserve.cash), base + 200_000n);
  assert.equal(BigInt((await report()).reserve.reserved), 201_400n);
  await assert.rejects(quote(depositor, '21', 'withdraw'), { code: 'BANK_NOTHING_TO_WITHDRAW' });
  assert.match((await api.resetAccount(depositor, 'bank_reset')).message, /закройте кредит/i);

  await quote(borrower, '30', 'loan', '50000');
  await quote(borrower, '31', 'loan', '50000');
  const concurrent = await Promise.allSettled([settle(borrower, '30'), settle(borrower, '31')]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(concurrent.find(result => result.status === 'rejected').reason.code, 'BANK_ACTIVE_LOAN');
  assert.equal(await wallet(borrower), 150_000n);
  await doDeal(borrower, '32', 'repay');
  assert.equal(Number((await api.getBankOverview(borrower)).tier), 1);
  await doDeal(borrower, '33', 'loan', '100000');
  assert.equal(await wallet(borrower), 199_000n);
  await transfer(borrower, depositor, 'bank_before_due');
  assert.match((await api.deleteUserAccount(borrower)).message, /закройте кредит/i);

  now += DAY;
  await Promise.all([api.payBankInterest(), api.payBankInterest()]);
  assert.equal(await wallet(depositor), 300_200n);
  now += 2 * DAY;
  await doDeal(depositor, '40', 'deposit', '100000');
  await command('41', 'rates', [200, 30, 100]);
  const currentDeposit = await api.getBankOverview(depositor);
  assert.equal(BigInt(currentDeposit.deposits.remaining_interest), 1_900n);
  await quote(depositor, '42', 'deposit', '1000');
  await command('43', 'deposits', 0);
  await assert.rejects(settle(depositor, '42'), { code: 'BANK_DEPOSITS_PAUSED' });
  await command('44', 'loans', 0);

  now += TERM - 3 * DAY;
  const beforeOverdue = await wallet(borrower);
  assert.equal(BigInt((await report()).loans.overdue), 102_000n);
  await assert.rejects(transfer(borrower, depositor, 'bank_overdue'), { code: 'BANK_TRANSFER_BLOCKED' });
  assert.equal(await wallet(borrower), beforeOverdue);
  await transfer(depositor, borrower, 'bank_incoming');
  const withdrawal = await doDeal(depositor, '50', 'withdraw');
  assert.equal(withdrawal.amount, '200000');
  assert.equal(BigInt((await api.getBankOverview(depositor)).deposits.principal), 100_000n);
  await doDeal(borrower, '51', 'repay', '30000');
  assert.equal(BigInt((await report()).loans.overdue), 72_000n);
  await assert.rejects(transfer(borrower, depositor, 'bank_still_overdue'), { code: 'BANK_TRANSFER_BLOCKED' });
  await doDeal(borrower, '52', 'repay');
  assert.equal(BigInt((await report()).loans.overdue), 0n);
  assert.equal(Number((await api.getBankOverview(borrower)).tier), 1);
  await transfer(borrower, depositor, 'bank_cleared');

  now += 3 * DAY;
  await api.payBankInterest();
  assert.equal((await doDeal(depositor, '60', 'withdraw')).amount, '100000');
  const mainBeforeTax = await wallet(depositor);
  const cardBeforeTax = await wallet(depositor, 'card');
  const tax = await quote(depositor, '61', 'tax');
  const share = (mainBeforeTax + cardBeforeTax) / 10n;
  assert.equal(BigInt(tax.amount), share);
  await settle(depositor, '61');
  assert.equal(await wallet(depositor) + await wallet(depositor, 'card'), mainBeforeTax + cardBeforeTax - share);
  await assertReserve();
  assert.equal(BigInt((await report()).reserve.reserved), 0n);
  assert.equal(BigInt((await report()).flows.find(row => row.type === 'bank_loan_interest').month), 3_000n);
  const simulation = await api.getDiceBankSimulation();
  assert.equal(typeof simulation.commission, 'string');

  await command('70', 'deposits', 1);
  await doDeal(depositor, '71', 'deposit', '100000');
  await pool.execute("UPDATE wallets SET balance=140000000 WHERE player_id=? AND asset='PF' AND bucket='main'", [depositor]);
  now += DAY;
  await api.payBankInterest();
  assert.equal(await wallet(depositor), 140_000_000n);
  assert.equal(BigInt((await api.getBankOverview(depositor)).deposits.remaining_interest), 1_700n);
  await pool.execute("UPDATE wallets SET balance=139999900 WHERE player_id=? AND asset='PF' AND bucket='main'", [depositor]);
  now += 60_000;
  await api.payBankInterest();
  assert.equal(await wallet(depositor), 140_000_000n);
  assert.equal(BigInt((await api.getBankOverview(depositor)).deposits.remaining_interest), 1_600n);
  now += TERM;
  await assert.rejects(quote(depositor, '72', 'withdraw'), {
    code: 'DESTINATION_LIMIT', shortage: '100000',
  });
  await assertReserve();
  await doDeal(admin, '80', 'deposit', '20000');
  now += DAY;
  await doDeal(admin, '81', 'deposit', '30000');
  now += TERM;
  const combined = await doDeal(admin, '82', 'withdraw');
  assert.equal(combined.amount, '50000');
  assert.equal(combined.ids.length, 2);
  await assertReserve();
  return 7;
}

module.exports = { runPlayerBankChecks };
