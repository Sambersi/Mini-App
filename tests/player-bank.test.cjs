'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { interestAt, taxSplit, bankRates } = require('../src/services/bankTerms');
const { refreshPlayerMentions, replaceDebtDeadline, setLinkPreference, formatPlayerLink, isDebtor } = require('../utils/userLink');

test('bank interest accrues once per elapsed day and splits a voluntary tax exactly', () => {
  assert.equal(interestAt(200_000n, 70, 1), 200n);
  assert.equal(interestAt(200_000n, 70, 7), 1_400n);
  assert.equal(interestAt(999n, 70, 7), 6n);
  assert.equal(interestAt(100_001n, 200, 7, true), 2_001n);
  assert.deepEqual(taxSplit(80_000n, 20_000n), { amount: 10_000n, mainPart: 8_000n, cardPart: 2_000n });
  assert.deepEqual(taxSplit(17n, 4n), { amount: 2n, mainPart: 1n, cardPart: 1n });
  assert.deepEqual(bankRates({ key_bps: 20, deposit_margin_bps: 30, loan_margin_bps: 100 }),
    { key: 20, deposit: 0, loan: 120 });
});

test('player links reflect passed deadlines, privacy and a completed repayment', async () => {
  await refreshPlayerMentions(async () => [{ player_id: '42', due_ms: 10, disable_hyperlink: 1 }]);
  assert.equal(isDebtor('42', 9), false);
  assert.equal(isDebtor('42', 10), true);
  assert.equal(formatPlayerLink('42', '<tag>&'), '&lt;tag&gt;&amp; ⚠️ Должник');
  setLinkPreference('42', false);
  assert.match(formatPlayerLink('42', 'Name'), /tg:\/\/user\?id=42.*Должник/);
  assert.equal(formatPlayerLink('42', 'A_[B]', false, 'MarkdownV2'), '[A\\_\\[B\\] ⚠️ Должник](tg://user?id=42)');
  replaceDebtDeadline('42', null);
  assert.doesNotMatch(formatPlayerLink('42', 'Name'), /Должник/);
});
