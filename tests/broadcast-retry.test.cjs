'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {sendWithRateLimitRetry, isUnreachable} = require('../src/services/broadcastRetry');
const limited = seconds => ({response: {error_code: 429, parameters: {retry_after: seconds}}});

test('429 waits retry_after and repeats only the rejected request', async () => {
  let calls = 0, retries = 0;
  const waits = [];
  const result = await sendWithRateLimitRetry(async () => {
    if (++calls < 3) throw limited(2);
    return {message_id: 7};
  }, {isActive: async () => true, pause: async ms => waits.push(ms), onRetry: async () => retries++});
  assert.equal(result.message.message_id, 7);
  assert.equal(calls, 3);
  assert.equal(retries, 2);
  assert.equal(waits.reduce((sum, ms) => sum + ms, 0), 4000);
});
test('stop interrupts a long retry wait without sending again', async () => {
  let active = true, calls = 0;
  const result = await sendWithRateLimitRetry(async () => {calls++; throw limited(120);}, {
    isActive: async () => active, pause: async () => {active = false;}, onRetry: async () => {},
  });
  assert.equal(result.cancelled, true);
  assert.equal(calls, 1);
});
test('unreachable chats are skipped and uncertain errors are never retried', async () => {
  assert.equal(isUnreachable({response: {error_code: 403}}), true);
  assert.equal(isUnreachable({response: {error_code: 400, description: 'Bad Request: chat not found'}}), true);
  assert.equal(isUnreachable({response: {error_code: 400, description: 'Bad Request: caption too long'}}), false);
  let calls = 0;
  await assert.rejects(sendWithRateLimitRetry(async () => {calls++; throw new Error('Fixture timeout');}, {
    isActive: async () => true, pause: async () => {}, onRetry: async () => {},
  }));
  assert.equal(calls, 1);
});
