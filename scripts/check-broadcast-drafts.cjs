'use strict';
const assert = require('node:assert/strict');
async function checkBroadcastDrafts(api) {
  const saved = {...process.env};
  Object.assign(process.env, {ADMIN_IDS: '91001,91002', LOG_CHAT_ID: '-9001', DICE_CHAT_ID: '-9002'});
  try {
    await api.observeBroadcastChat({id: -9001, type: 'supergroup', title: 'Fixture log'});
    await api.observeBroadcastChat({id: -9002, type: 'group', title: 'Fixture official'});
    await api.observeBroadcastChat({id: -9003, type: 'supergroup', title: 'Fixture group'});
    await api.observeBroadcastChat({id: -9004, type: 'channel', title: 'Fixture channel'});
    await assert.rejects(api.createBroadcastDraft('91003', 'Fixture'), {code: 'BROADCAST_ACCESS'});
    const id = await api.createBroadcastDraft('91001', 'Fixture author');
    const editor = await api.getBroadcastEditor('91001');
    editor.data.parts = [{type: 'text', text: 'Fixture text'}, {type: 'photo', fileId: 'fixture-photo', caption: 'Fixture caption'}, {type: 'forward', chatId: '91001', messageId: 1}];
    editor.data.audience = 'all';
    await api.updateBroadcastDraft('91001', id, editor.revision, editor.data);
    await assert.rejects(api.updateBroadcastDraft('91001', id, editor.revision, editor.data));
    const preview = await api.prepareBroadcastPreview('91001');
    assert.ok(preview.targets.some(chat => chat.type === 'channel'));
    assert.ok(preview.testTargets.some(chat => chat.chat_id === '-9001'));
    assert.ok(!preview.testTargets.some(chat => chat.chat_id === '-9003'));
    await api.saveBroadcastPreview('91001', preview);
    assert.ok((await api.getBroadcastEditor('91001')).preview);
    await api.setBroadcastInput('91001', 'edit', 0);
    assert.equal((await api.getBroadcastEditor('91001')).preview, null);
    assert.equal((await api.getBroadcastEditor('91001')).partIndex, 0);
    assert.ok((await api.getBroadcastAudience('91001', 'groups')).every(chat => ['group', 'supergroup'].includes(chat.type)));
    assert.ok((await api.getBroadcastAudience('91001', 'private')).every(chat => chat.type === 'private'));
    assert.ok((await api.getBroadcastAudience('91001', 'combined')).every(chat => chat.type !== 'channel'));
    assert.deepEqual((await api.getBroadcastAudience('91001', 'official')).map(chat => chat.chat_id), ['-9002']);
    const copy = await api.createBroadcastDraft('91002', 'Fixture editor', editor.data, id);
    assert.equal((await api.getBroadcastDraft('91002', copy)).source_id, id);
    await api.closeBroadcastEditor('91001');
    assert.equal(await api.getBroadcastEditor('91001'), null);
    assert.ok((await api.listBroadcastDrafts('91002')).some(draft => draft.id === id));
    await assert.rejects(api.deleteBroadcastDraft('91003', copy), {code: 'BROADCAST_ACCESS'});
    await api.deleteBroadcastDraft('91001', copy);
    assert.equal(await api.getBroadcastDraft('91002', copy), null);
    assert.equal(await api.getBroadcastEditor('91002'), null);
    assert.ok(await api.getBroadcastDraft('91001', id));
    console.log('BROADCAST_DRAFTS_MARIADB passed');
  } finally {
    for (const key of ['ADMIN_IDS', 'LOG_CHAT_ID', 'DICE_CHAT_ID']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}
module.exports = {checkBroadcastDrafts};
