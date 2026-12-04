'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('tech skin viewer hides arrows for one skin and ignores stale navigation callbacks', async t => {
  const file = require.resolve('../db'), previous = require.cache[file], admins = process.env.ADMIN_IDS;
  let skins = [{id: 1, name: 'Fixture', rarity: 'ORDINARY', serial_number: 'fixture', file_name: 'fixture-missing.png'}];
  require.cache[file] = {id: file, filename: file, loaded: true, exports: {
    getUserById: async () => ({id: '100', numeric_id: 100, username: 'Fixture'}),
    getPlayerByAnyIdPm: async () => ({id: '100'}),
    getUserStatuses: async () => [], getReferralCountPm: async () => 0,
    isUserBanned: async () => false, getBroadcastEditor: async () => null,
    getUserSkinsWithSerials: async () => skins,
  }};
  process.env.ADMIN_IDS = '10';
  t.after(() => {
    if (previous) require.cache[file] = previous; else delete require.cache[file];
    if (admins === undefined) delete process.env.ADMIN_IDS; else process.env.ADMIN_IDS = admins;
  });
  const {handleTechAdminCallback, handleTechAdminMessage} = require('../admin/techAdminPanel');
  let markup, renders = 0;
  const ctx = {from: {id: 10}, chat: {id: 10, type: 'private'}, reply: async (_text, options) => {
    renders++; markup = options.reply_markup;
  }, answerCbQuery: async () => {}};
  const press = data => handleTechAdminCallback({...ctx, callbackQuery: {data}});
  await press('tech_player_mgmt');
  await handleTechAdminMessage({...ctx, message: {text: '100'}});
  await press('pm_skins');
  const callbacks = () => markup.inline_keyboard.flat().map(button => button.callback_data);
  assert.ok(!callbacks().includes('pm_skin_prev'));
  assert.ok(!callbacks().includes('pm_skin_next'));
  const before = renders;
  await press('pm_skin_next');
  await press('pm_skin_prev');
  assert.equal(renders, before);
  skins = [...skins, {...skins[0], id: 2, serial_number: 'fixture-2'}];
  await press('pm_skins');
  assert.ok(callbacks().includes('pm_skin_prev'));
  assert.ok(callbacks().includes('pm_skin_next'));
  await press('pm_skin_next');
  assert.ok(renders > before + 1);
});
