'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {validateParts} = require('../src/services/broadcastDrafts');
const {compileBroadcast} = require('../src/services/broadcastContent');
test('text and photo compile into one message and retain entity offsets', () => {
  assert.equal(compileBroadcast({parts:[{type:'text',text:'One'},{type:'text',text:'Two'}]}).parts[0].text,'One\n\nTwo');
  const data = compileBroadcast({parts:[{type:'text',text:'Hi',entities:[{type:'bold',offset:0,length:2}]},{type:'photo',fileId:'fixture',caption:'Photo'}]});
  assert.equal(data.parts.length,1);
  assert.equal(data.parts[0].caption,'Hi\n\nPhoto');
  assert.equal(data.parts[0].entities[0].length,2);
  assert.throws(()=>compileBroadcast({parts:[{type:'text',text:'x'.repeat(1025)},{type:'photo',fileId:'fixture'}]}));
});

test('broadcast content validation rejects unsupported and oversized parts', () => {
  assert.throws(() => validateParts([{type: 'text', text: ''}]));
  assert.throws(() => validateParts([{type: 'text', text: 'a'.repeat(4097)}]));
  assert.throws(() => validateParts([{type: 'photo', fileId: '', caption: ''}]));
  assert.throws(() => validateParts([{type: 'forward', chatId: 'other', messageId: 1}]));
  assert.throws(() => validateParts([{type: 'unsupported'}]));
  assert.doesNotThrow(() => validateParts([{type: 'text', text: 'Fixture'}, {type: 'photo', fileId: 'fixture'}]));
});

test('broadcast controller denies outsiders and invalidates confirmation before failed preview', async t => {
  const file = require.resolve('../db'), old = require.cache[file], admins = process.env.ADMIN_IDS;
  process.env.ADMIN_IDS = '10,20';
  const events = [];
  require.cache[file] = {id: file, filename: file, loaded: true, exports: {
    setBroadcastInput: async () => events.push('invalidate'),
    prepareBroadcastPreview: async () => ({data: {parts: [{type: 'photo', fileId: 'fixture'}]}}),
    saveBroadcastPreview: async () => events.push('save'),
  }};
  const controllerFile = require.resolve('../admin/broadcast');
  delete require.cache[controllerFile];
  const controller = require('../admin/broadcast');
  t.after(() => {
    if (old) require.cache[file] = old; else delete require.cache[file];
    delete require.cache[controllerFile];
    if (admins === undefined) delete process.env.ADMIN_IDS; else process.env.ADMIN_IDS = admins;
  });
  const context = {from: {id: 10}, chat: {id: 10, type: 'private'}, callbackQuery: {data: 'bc_preview'},
    answerCbQuery: async () => {}, reply: async () => {}, telegram: {sendPhoto: async () => {events.push('photo'); throw new Error('Fixture failure');}}};
  await controller.handleBroadcastCallback({...context, from: {id: 30}});
  assert.deepEqual(events, []);
  await controller.handleBroadcastCallback({...context, chat: {id: -1, type: 'supergroup'}});
  assert.deepEqual(events, []);
  await controller.handleBroadcastCallback(context);
  assert.deepEqual(events, ['invalidate', 'photo']);
});

test('draft deletion refreshes buttons using the original Telegram context and shows a toast', async t => {
  const file = require.resolve('../db'), old = require.cache[file], admins = process.env.ADMIN_IDS;
  process.env.ADMIN_IDS = '10';
  const events = [];
  require.cache[file] = {id: file, filename: file, loaded: true, exports: {
    deleteBroadcastDraft: async (_actor, id) => events.push(['delete', id]),
    listBroadcastDrafts: async (_actor, page) => {events.push(['list', page]); return [];},
  }};
  const controllerFile = require.resolve('../admin/broadcast');
  delete require.cache[controllerFile];
  const {handleBroadcastCallback} = require('../admin/broadcast');
  t.after(() => {
    if (old) require.cache[file] = old; else delete require.cache[file];
    delete require.cache[controllerFile];
    if (admins === undefined) delete process.env.ADMIN_IDS; else process.env.ADMIN_IDS = admins;
  });
  const ctx = Object.create({
    get from() {return {id: 10};},
    get chat() {return {id: 10, type: 'private'};},
    get telegram() {return {editMessageText: async (_chat, id) => events.push(['edit', id])};},
  });
  ctx.callbackQuery = {data: 'bc_delete_fixture:2', message: {message_id: 42}};
  ctx.answerCbQuery = async text => events.push(['toast', text]);
  ctx.reply = async () => assert.fail('The existing list must be edited');
  await handleBroadcastCallback(ctx);
  assert.deepEqual(events, [['delete', 'fixture'], ['toast', 'Черновик удалён'], ['list', 2], ['edit', 42]]);
});

test('idle broadcast sessions leave messages alone and cancellation fully closes the editor', async t => {
  const file = require.resolve('../db'), old = require.cache[file], admins = process.env.ADMIN_IDS;
  process.env.ADMIN_IDS = '10';
  let editor = {mode: 'idle'}, replies = 0, closed = 0;
  require.cache[file] = {id: file, filename: file, loaded: true, exports: {
    getBroadcastEditor: async () => editor,
    closeBroadcastEditor: async () => {closed++; editor = null;},
  }};
  const moduleFile = require.resolve('../admin/broadcast');
  delete require.cache[moduleFile];
  const controller = require('../admin/broadcast');
  t.after(() => {
    if (old) require.cache[file] = old; else delete require.cache[file];
    delete require.cache[moduleFile];
    if (admins === undefined) delete process.env.ADMIN_IDS; else process.env.ADMIN_IDS = admins;
  });
  const ctx = {from: {id: 10}, chat: {id: 10, type: 'private'}, reply: async () => {replies++;}, telegram: {}};
  for (let id = 1; id <= 5; id++) assert.equal(await controller.handleBroadcastMessage({...ctx, message: {message_id: id, text: 'Fixture'}}), false);
  assert.equal(replies, 0);
  assert.equal(await controller.handleBroadcastMessage({...ctx, message: {text: '/cancel'}}), true);
  assert.equal(closed, 1);
  assert.equal(editor, null);
  assert.equal(await controller.handleBroadcastMessage({...ctx, message: {text: 'Fixture'}}), false);
  assert.equal(replies, 1);
});
