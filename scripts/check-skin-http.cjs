'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHmac, scryptSync, randomUUID} = require('node:crypto');
const express = require('express');
const sharp = require('sharp');
const {telegramAuth} = require('../src/api/telegramAuth');
const {createTechAccess} = require('../src/api/techAccess');
const {createSkinAdminRouter, createSkinMarketRouter, assetDirectory} = require('../app/backend/skinRoutes');

async function checkSkinHttp(db) {
  const previous = process.env.ADMIN_IDS; process.env.ADMIN_IDS = '98001,98002';
  const token = 'isolated-http-fixture', salt = 'a'.repeat(32);
  const access = createTechAccess({env: {TECH_PANEL_SALT: salt, TECH_PANEL_HASHES: ['98001', '98002', '98003'].map(id => id + ':' + scryptSync('fixture-' + id, salt, 32).toString('hex')).join(',')}, canAccess: async () => true, audit: async () => {}, notify: async () => {}});
  const app = express(); app.use(express.json()); app.use('/api', telegramAuth({botToken: token}));
  app.use('/api/admin/tech/skins', access.authorize, createSkinAdminRouter(db)); app.use('/api/v2/skin-market', createSkinMarketRouter(db));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const root = 'http://127.0.0.1:' + server.address().port;
  const signed = id => {
    const data = new URLSearchParams({auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({id: Number(id)})});
    const chain = [...data].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => key + '=' + value).join('\n');
    data.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(token).digest()).update(chain).digest('hex')); return 'tma ' + data;
  };
  const request = (route, id, session, options = {}) => fetch(root + route, {...options, headers: {...(id ? {Authorization: signed(id)} : {}), ...(session ? {'X-Tech-Session': session} : {}), ...options.headers}});
  const cleanup = [];
  try {
    assert.equal((await request('/api/v2/skin-market/offers')).status, 401);
    assert.equal((await request('/api/admin/tech/skins/catalog', '98001')).status, 401);
    const ownSession = (await access.login('98001', 'fixture-98001')).token;
    const foreignSession = (await access.login('98003', 'fixture-98003')).token;
    assert.equal((await request('/api/admin/tech/skins/catalog', '98003', foreignSession)).status, 403);
    assert.equal((await request('/api/admin/tech/skins/catalog', '98002', ownSession)).status, 401);
    assert.equal((await request('/api/admin/tech/skins/catalog', '98001', ownSession)).status, 200);
    const bytes = await sharp({create: {width: 128, height: 96, channels: 3, background: '#ad71eb'}}).webp().toBuffer();
    const {normalizeSkinImage} = require('../src/http/skinImage'), image = await normalizeSkinImage(bytes);
    const files = [path.join(assetDirectory, 'upload_' + image.hash + '.png'), path.resolve('data/skin-originals', image.originalHash)];
    for (const file of files) {try {await fs.access(file);} catch {cleanup.push(file);}}
    const upload = await request('/api/admin/tech/skins/upload', '98001', ownSession, {method: 'POST', headers: {'Content-Type': 'image/webp'}, body: bytes});
    assert.equal(upload.status, 200); const asset = await upload.json(); assert.equal(asset.width, 128);
    assert.equal((await sharp(await fs.readFile(files[0])).metadata()).format, 'png');
    assert.equal((await request('/api/admin/tech/skins/upload', '98001', ownSession, {method: 'POST', headers: {'Content-Type': 'image/png'}, body: '<svg/>'})).status, 400);
    const evidence = await request('/api/v2/skin-market/evidence', '98004', null, {method: 'POST', headers: {'Content-Type': 'image/png'}, body: image.bytes});
    assert.equal(evidence.status, 200); const record = await evidence.json();
    cleanup.push(path.resolve('data/market-evidence', (await db.getSkinMarketEvidence('98004', record.id)).file_name));
    assert.equal((await request('/api/v2/skin-market/evidence/' + record.id, '98004')).status, 200);
    assert.equal((await request('/api/v2/skin-market/evidence/' + record.id, '98003')).status, 403);
    assert.equal((await request('/api/admin/tech/skins/evidence/' + record.id, '98001', ownSession)).status, 200);
    const result = await request('/api/admin/tech/skins/catalog', '98003', foreignSession, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({actor: '98001', operationKey: randomUUID()})});
    assert.equal(result.status, 403);
    console.log('SKIN_MARKET_SIGNED_HTTP passed');
  } finally {
    await new Promise(resolve => server.close(resolve)); for (const file of cleanup) await fs.unlink(file).catch(() => {});
    if (previous === undefined) delete process.env.ADMIN_IDS; else process.env.ADMIN_IDS = previous;
  }
}
module.exports = {checkSkinHttp};
