'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scryptSync } = require('node:crypto');
const { createTechAccess } = require('../src/api/techAccess');

test('tech access rejects a colleague password, alerts the owner and binds login to Telegram identity', async () => {
  const salt = 'a'.repeat(32);
  const env = { TECH_PANEL_SALT: salt, TECH_PANEL_HASHES: ['1', '2'].map(id =>
    id + ':' + scryptSync('fixture-' + id, salt, 32).toString('hex')).join(',') };
  let now = 0;
  const audit = [];
  const alerts = [];
  const access = createTechAccess({ env, now: () => now, canAccess: id => id !== '3',
    audit: item => audit.push(item), notify: (...ids) => alerts.push(ids) });
  const check = async (id, token) => {
    const res = { set() {}, status(code) { this.code = code; return this; }, json() {} };
    await access.authorize({ auth: { userId: id }, get: () => token }, res, () => { res.code = 200; });
    return res.code;
  };
  assert.equal((await access.login('1', 'fixture-2')).status, 401);
  assert.deepEqual(alerts, [['1', '2']]);
  assert.deepEqual(audit[0], { id: '1', foreign: '2', outcome: 'foreign', success: false });
  assert.equal((await access.login('3', 'fixture-2')).status, 403);
  assert.equal(await check('1', ''), 401);
  const { token, status } = await access.login('1', 'fixture-1');
  assert.equal(status, 200);
  assert.equal(audit.at(-1).outcome, 'own');
  assert.equal(await check('1', token), 200);
  assert.equal(await check('2', token), 401);
  for (let i = 0; i < 5; i++) assert.equal((await access.login('2', 'invalid')).status, 401);
  assert.equal((await access.login('2', 'fixture-2')).status, 429);
  now += 31 * 60 * 1000;
  assert.equal(await check('1', token), 401);
  assert.equal((await access.login('2', 'fixture-2')).status, 200);
  access.logout('2');
  assert.equal(await check('2', token), 401);
});
