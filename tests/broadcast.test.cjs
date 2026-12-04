'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {validateParts} = require('../src/services/broadcastDrafts');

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
