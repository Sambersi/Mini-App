'use strict';
const assert = require('node:assert/strict');

async function checkBroadcastDelivery(api, connection) {
  const saved = {...process.env};
  Object.assign(process.env, {ADMIN_IDS: '91001,91002', LOG_CHAT_ID: '-9001'});
  const prepare = async () => {
    await api.createBroadcastDraft('91001', 'Fixture author', {audience: 'all', parts: [{type: 'text', text: 'Fixture text'}, {type: 'photo', fileId: 'fixture-photo', caption: 'Fixture caption'}]});
    const preview = await api.prepareBroadcastPreview('91001');
    await api.saveBroadcastPreview('91001', preview);
    return {preview, id: await api.startBroadcastRun('91001', 'Fixture confirmer', preview.nonce)};
  };
  const sendCalls = [];
  const send = async (target, part) => { sendCalls.push([target, part.type]); return {message_id: sendCalls.length}; };
  try {
    await assert.rejects(api.startBroadcastRun('91003', 'Fixture', 'forged'), {code: 'BROADCAST_ACCESS'});
    const first = await prepare();
    assert.equal(await api.getBroadcastEditor('91001'), null);
    await assert.rejects(api.startBroadcastRun('91001', 'Fixture', first.preview.nonce));
    const results = await Promise.all([api.processBroadcastRun(first.id, {send, pause: async () => {}}), api.processBroadcastRun(first.id, {send, pause: async () => {}})]);
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(sendCalls.length, first.preview.testTargets.length * first.preview.data.parts.length);
    assert.ok(sendCalls.every(([id]) => first.preview.testTargets.some(target => target.chat_id === id)));
    const completed = await api.getBroadcastRun('91002', first.id);
    assert.equal(completed.state, 'completed');
    assert.ok(completed.deliveries.every(part => part.state === 'sent'));
    assert.equal(completed.author_name, 'Fixture author');
    const {reportText} = require('../src/services/broadcastReport');
    const text = reportText(completed);
    assert.ok(text.includes('Fixture text'));
    assert.ok(text.includes('Fixture author'));
    assert.ok(text.includes('message_id 1'));
    const stopped = await prepare();
    let calls = 0;
    await api.processBroadcastRun(stopped.id, {pause: async () => {}, send: async () => {
      calls++;
      await api.stopBroadcastRun('91002', stopped.id);
      return {message_id: 1};
    }});
    assert.equal(calls, 1);
    const stoppedRun = await api.getBroadcastRun('91001', stopped.id);
    assert.equal(stoppedRun.state, 'stopped');
    assert.equal(stoppedRun.stopped_by, '91002');
    assert.equal(stoppedRun.deliveries.filter(item => item.state === 'sent').length, 1);
    assert.ok(stoppedRun.deliveries.some(item => item.state === 'skipped'));
    const uncertain = await prepare();
    calls = 0;
    await api.processBroadcastRun(uncertain.id, {pause: async () => {}, send: async () => {calls++; throw new Error('Fixture timeout');}});
    const uncertainRun = await api.getBroadcastRun('91001', uncertain.id);
    assert.equal(calls, 1);
    assert.equal(uncertainRun.state, 'interrupted');
    assert.equal(uncertainRun.deliveries.filter(item => item.state === 'unknown').length, 1);
    const failed = await prepare();
    await api.processBroadcastRun(failed.id, {pause: async () => {}, send: async () => {throw {response: {error_code: 403}};}});
    assert.ok((await api.getBroadcastRun('91001', failed.id)).deliveries.some(item => item.error_code === 'TELEGRAM_403'));
    assert.ok((await api.getBroadcastRun('91001', failed.id)).deliveries.every(item => item.state === 'skipped'));
    const limited = await prepare();
    let attempts = 0;
    await api.processBroadcastRun(limited.id, {pause: async () => {}, send: async () => {
      if (++attempts === 1) throw {response: {error_code: 429, parameters: {retry_after: 2}}};
      return {message_id: attempts};
    }});
    const retried = await api.getBroadcastRun('91001', limited.id);
    assert.equal(attempts, retried.deliveries.length + 1);
    assert.ok(retried.deliveries.every(item => item.state === 'sent'));
    assert.ok(retried.deliveries.some(item => item.error_code === 'RETRIED_429'));
    const stopWaiting = await prepare();
    let waitAttempts = 0;
    await api.processBroadcastRun(stopWaiting.id, {pause: async () => {await api.stopBroadcastRun('91002', stopWaiting.id);}, send: async () => {
      waitAttempts++;
      throw {response: {error_code: 429, parameters: {retry_after: 120}}};
    }});
    assert.equal(waitAttempts, 1);
    const cancelledWait = await api.getBroadcastRun('91001', stopWaiting.id);
    assert.equal(cancelledWait.state, 'stopped');
    assert.ok(cancelledWait.deliveries.every(item => item.state === 'skipped'));
    const crashed = await prepare();
    await connection.execute("UPDATE broadcast_runs SET state='running',worker_token='fixture',created_ms=1,lease_until_ms=1 WHERE id=?", [crashed.id]);
    await connection.execute("UPDATE broadcast_deliveries SET state='inflight' WHERE run_id=? LIMIT 1", [crashed.id]);
    assert.ok((await api.recoverBroadcastRuns()).includes(crashed.id));
    const recovered = await api.getBroadcastRun('91001', crashed.id);
    assert.equal(recovered.state, 'interrupted');
    assert.ok(recovered.deliveries.some(item => item.state === 'unknown'));
    const changed = await prepare();
    process.env.LOG_CHAT_ID = '-9005';
    const changedCalls = [];
    await api.processBroadcastRun(changed.id, {pause: async () => {}, send: async target => {changedCalls.push(target); return {message_id: 1};}});
    assert.ok(!changedCalls.includes('-9001'));
    console.log('BROADCAST_DELIVERY_MARIADB passed');
  } finally {
    for (const key of ['ADMIN_IDS', 'LOG_CHAT_ID']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
}
module.exports = {checkBroadcastDelivery};
