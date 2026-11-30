'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

test('technical lookup keeps access checks and reports the inspected player’s card', async t => {
  const options = { allowed: true, ids: ['42'], cardNumber: 'fixture-card', skin: { name: 'Gold & Black' } };
  const lookups = [];
  const stubs = {
    '../db': {
      getUserStatuses: async id => id === '1' && options.allowed ? ['Модератор'] : [],
      getPlayerIdsByNickname: async name => { lookups.push(name); return options.ids; },
      getTargetUserId: async () => ({ type: 'telegramId', value: '2' }),
      getUserById: async () => ({ id: '2', numeric_id: 42, username: 'Fixture', card_number: options.cardNumber }),
      isUserBanned: async () => false,
      getReferralsByReferrerId: async () => [],
      getDoubleStats: async () => ({}),
      getSelectedSkin: async id => { assert.equal(id, '2'); return 7; },
      getSkinById: async () => options.skin,
    },
    '../handlers/referralSystem': {},
    '../handlers/changeNickname': {},
    '../admin/addBalance': {},
  };
  for (const [path, exports] of Object.entries(stubs)) {
    const key = require.resolve(path);
    const previous = require.cache[key];
    require.cache[key] = { id: key, filename: key, loaded: true, exports };
    t.after(() => {
      if (previous) require.cache[key] = previous;
      else delete require.cache[key];
    });
  }
  const { idHandler, profHandler } = require('../handlers/technicalCommands');
  const reply = message => message;
  const ctx = { from: { id: 1 }, reply, replyWithHTML: reply, message: { text: '/ид Two Words' } };

  options.allowed = false;
  assert.match(await idHandler(ctx), /нет прав/);
  assert.deepEqual(lookups, []);
  options.allowed = true;
  assert.match(await idHandler(ctx), /<code>42<\/code>/);
  assert.deepEqual(lookups, ['Two Words']);
  options.ids = ['42', '43'];
  assert.match(await idHandler(ctx), /несколько игроков/);
  ctx.message.reply_to_message = { from: { id: 2 } };
  assert.match(await idHandler(ctx), /<code>42<\/code>/);
  assert.match(await profHandler(ctx), /Карта: Gold &amp; Black/);
  options.skin = null;
  assert.match(await profHandler(ctx), /Стандартная карта/);
  options.cardNumber = null;
  assert.match(await profHandler(ctx), /Карта не зарегистрирована/);
});
