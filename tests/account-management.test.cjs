'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('tech panel binds account confirmation to the admin and selected profile', async t => {
  const dbPath = require.resolve('../db');
  const previousDb = require.cache[dbPath];
  const previousAdmins = process.env.ADMIN_IDS;
  const calls = [];
  const player = id => ({id, numeric_id: Number(id), username: 'Fixture'});
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    getUserById: async id => player(id),
    getPlayerByAnyIdPm: async id => player(id),
    getUserStatuses: async () => [],
    getReferralCountPm: async () => 0,
    getBroadcastEditor: async () => null,
    isUserBanned: async () => false,
    isAccountArchived: async () => false,
    deleteUserAccount: async id => { calls.push(['delete',id]); return {success:true}; },
    resetAccount: async id => { calls.push(['reset',id]); return {success:true}; },
    performTechAccountAction: async ({action,playerId})=>{calls.push([action,playerId]);return {success:true};},
  }};
  process.env.ADMIN_IDS = '10';
  t.after(() => {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousAdmins === undefined) delete process.env.ADMIN_IDS;
    else process.env.ADMIN_IDS = previousAdmins;
  });

  const {handleTechAdminCallback,handleTechAdminMessage} = require('../admin/techAdminPanel');
  let markup;
  const base = {from:{id:10},chat:{id:10},update:{update_id:1},reply:async (_text,options) => {markup=options.reply_markup;},answerCbQuery:async () => {}};
  const press = (data,id=10) => handleTechAdminCallback({...base,from:{id},callbackQuery:{data}});
  const select = async id => {
    await press('tech_player_mgmt');
    await handleTechAdminMessage({...base,message:{text:id}});
  };
  const confirmation = async action => {
    await press('pm_'+action);
    return markup.inline_keyboard.flat().find(button=>button.callback_data.startsWith('pm_'+action+'_confirm:')).callback_data;
  };

  await select('100');
  const staleDelete = await confirmation('delete');
  await select('200');
  await press(staleDelete);
  await press('pm_delete_confirm');
  assert.deepEqual(calls,[]);
  const reset = await confirmation('reset');
  await press(reset,20);
  await press('pm_main');
  await press(reset);
  assert.deepEqual(calls,[]);
  const currentReset = await confirmation('reset');
  await press(currentReset);
  await press(currentReset);
  const currentDelete = await confirmation('delete');
  await press(currentDelete);
  await press(currentDelete);
  assert.deepEqual(calls,[['reset','200'],['delete','200']]);
});
