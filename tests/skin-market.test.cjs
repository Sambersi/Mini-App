'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const {normalizeSkinImage} = require('../src/http/skinImage');
const {integer} = require('../src/services/skinCatalog');
const {feeFor} = require('../src/services/skinMarket');
const {createSkinMarketNotifications} = require('../src/telegram/skinMarketNotifications');

test('skin money validation preserves exact integers and fee rounding', () => {
  assert.equal(integer('9223372036854775807'), '9223372036854775807');
  for (const bad of [9007199254740992, '9223372036854775808', '-1', '1e3', '1.1', null, true]) assert.throws(() => integer(bad), {code: 'AMOUNT_INVALID'});
  assert.equal(feeFor('101', 'PF'), 5n); assert.equal(feeFor('101', 'DF'), 3n);
  assert.equal(feeFor('1', 'DF'), 0n);
  assert.equal(feeFor('9223372036854775807', 'DF'), 276701161105643274n);
});

test('designer uploads normalize PNG, JPEG and WebP while rejecting active and oversized images', async () => {
  const source = sharp({create: {width: 128, height: 96, channels: 4, background: '#ff00aa'}});
  for (const format of ['png', 'jpeg', 'webp']) {
    const normalized = await normalizeSkinImage(await source.clone()[format]().toBuffer());
    assert.equal(normalized.width, 128); assert.equal(normalized.height, 96);
    assert.equal((await sharp(normalized.bytes).metadata()).format, 'png');
    assert.match(normalized.hash, /^[a-f0-9]{64}$/);
  }
  for (const bytes of [Buffer.from('bad'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>'), await sharp({create: {width: 5000, height: 64, channels: 3, background: '#000'}}).png().toBuffer()]) await assert.rejects(normalizeSkinImage(bytes), {code: 'IMAGE_INVALID'});
});

test('market notification rejection 429 retries later; forbidden and unknown delivery never repeat trades', async () => {
  const finished = [], sent = [];
  const entries = [{id: '1', token: 'a', player_id: 'fixture', trade_id: '1'}, {id: '2', token: 'b', player_id: 'fixture', trade_id: '2'}, {id: '3', token: 'c', player_id: 'fixture', trade_id: '3'}, {id: '4', token: 'd', player_id: 'fixture', appeal_id: '4', kind: 'appeal'}];
  const db = {runSkinMarketCleanup: async () => {}, claimSkinMarketNotification: async () => entries.shift(), finishSkinMarketNotification: async (...args) => finished.push(args)};
  const telegram = {sendMessage: async (id, text) => {
    sent.push(text);
    if (sent.length === 1) throw {response: {error_code: 429, parameters: {retry_after: 7}}};
    if (sent.length === 2) throw {response: {error_code: 403}};
    if (sent.length === 3) throw Error('network');
    return {message_id: 1};
  }};
  await createSkinMarketNotifications({db, telegram, miniAppUrl: 'https://fixture.example/v2/', pause: async () => {}})();
  assert.deepEqual(finished, [['1', 'a', 'pending', 7], ['2', 'b', 'failed', 0], ['3', 'c', 'unknown', 0], ['4', 'd', 'sent']]);
  assert.equal(sent.length, 4);
});

test('skin media backup retains originals, normalized assets and private evidence with verified hashes', async t => {
  const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
  const {backupSkinMedia} = require('../src/services/skinMediaBackup');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mybot-skin-backup-test-'));
  t.after(async () => {assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep)); await fs.rm(root, {recursive: true, force: true});});
  for (const directory of ['images', 'data/skin-originals', 'data/market-evidence']) await fs.mkdir(path.join(root, directory), {recursive: true});
  await fs.writeFile(path.join(root, 'images', 'upload_' + 'a'.repeat(64) + '.png'), 'normalized');
  await fs.writeFile(path.join(root, 'images', 'tracked.png'), 'tracked');
  await fs.writeFile(path.join(root, 'data/skin-originals/original'), 'original');
  await fs.writeFile(path.join(root, 'data/market-evidence/private'), 'evidence');
  await fs.writeFile(path.join(root, 'data/market-evidence/incomplete.partial'), 'partial');
  const date = new Date('2026-12-05T09:00:00Z');
  assert.deepEqual(await backupSkinMedia(root, date), {files: 3});
  assert.deepEqual(await backupSkinMedia(root, date), {files: 3});
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'backups/skin-media/2026-12-05/manifest.json'), 'utf8'));
  assert.equal(manifest.entries.length, 3); assert.ok(manifest.entries.every(entry => /^[a-f0-9]{64}$/.test(entry.sha256)));
});
