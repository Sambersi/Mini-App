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

test('bank admin preview requires confirmation and rejects another player', async t => {
  const dbPath = require.resolve('../db');
  const modulePath = require.resolve('../bank/playerBank');
  const previousDb = require.cache[dbPath];
  const previousModule = require.cache[modulePath];
  const previousAdmin = process.env.MAIN_ADMIN;
  process.env.MAIN_ADMIN = '42';
  const operations = [];
  const replies = [];
  const settings = { id: '75', key_bps: 100, deposit_margin_bps: 30, loan_margin_bps: 100,
    loan_steps: '["50000"]', loans_open: 0, deposits_open: 0 };
  require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
      getBankOverview: async () => ({ settings, tier: 0, loan: null,
        deposits: { principal: '0', available: '0', remaining_interest: '0' } }),
      getAccountLevel: async () => 15,
      createBankQuote: async ({ kind, amount }) => kind === 'tax'
        ? { mainBefore: '800', cardBefore: '200', amount: '100' }
        : { amount, interest: '70', rate: 70 },
      getBankAdministration: async () => ({ settings, reserve: { cash: '0', reserved: '0' },
        loans: {}, maturities: {}, flows: [] }),
      bankAdmin: async input => { operations.push(input); },
    },
  };
  delete require.cache[modulePath];
  t.after(() => {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousModule) require.cache[modulePath] = previousModule;
    else delete require.cache[modulePath];
    if (previousAdmin === undefined) delete process.env.MAIN_ADMIN;
    else process.env.MAIN_ADMIN = previousAdmin;
  });
  const { handleBankCallback, handleBankAmountReply } = require('../bank/playerBank');
  const ctx = { chat: { type: 'private' }, from: { id: 42 }, update: { update_id: 100 },
    answerCbQuery: async () => {}, reply: async (...args) => { replies.push(args); } };
  await handleBankCallback(ctx, 'admin');
  assert.equal(replies.at(-1)[1].reply_markup.inline_keyboard[0][0].callback_data, 'bank_admin_toggle_loans_1_75');
  await handleBankCallback(ctx, 'admin_toggle_loans_1_75');
  assert.equal(operations.length, 0);
  assert.equal(replies.at(-1)[1].reply_markup.inline_keyboard[0][0].callback_data, 'bank_admin_apply_loans_1_75');
  await handleBankCallback({ ...ctx, from: { id: 43 } }, 'admin_apply_loans_1_75');
  assert.equal(operations.length, 0);
  await handleBankCallback(ctx, 'admin_apply_loans_1_75');
  assert.deepEqual(operations, [{ actorId: '42', eventId: '100', kind: 'loans', value: 1, expectedSettingsId: '75' }]);

  await handleBankCallback(ctx, 'home');
  assert.match(replies.at(-1)[0], /Банк F Bot/);
  await handleBankCallback(ctx, 'make_tax');
  const [taxText, taxKeys] = replies.at(-1);
  assert.match(taxText, /1[\s\u00a0]000 PF/);
  assert.match(taxText, /10%.*100 PF/);
  assert.doesNotMatch(taxText, /карта|добровольный/i);
  assert.equal(taxKeys.reply_markup.inline_keyboard[0][0].text, 'Оплатить налог');
  await handleBankCallback(ctx, 'deposit');
  assert.equal(replies.at(-1)[1].reply_markup.inline_keyboard[0][0].text, 'Сделать вклад');
  settings.deposits_open = 1;
  await handleBankCallback(ctx, 'choose_deposit');
  assert.equal(replies.at(-1)[1].reply_markup.inline_keyboard[0][0].callback_data, 'bank_amount_deposit_10000');
  await handleBankCallback(ctx, 'input_deposit');
  const prompt = replies.at(-1)[0];
  const amountCtx = { ...ctx, botInfo: { id: 7 }, message: { text: '10к', reply_to_message: { from: { id: 7 }, text: prompt } } };
  assert.equal(await handleBankAmountReply(amountCtx), true);
  assert.match(replies.at(-1)[0], /Взнос во вклад.*10[\s\u00a0]000 PF/);
});
