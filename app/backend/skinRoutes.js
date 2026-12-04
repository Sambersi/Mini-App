'use strict';

const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {loadImage} = require('canvas');
const {isTechAdmin} = require('../../src/services/techAccounts');

const assetDirectory = path.resolve(__dirname, '../../images');
function skinRoute(work) {
  return async (req, res) => {
    try { await work(req, res); }
    catch (error) {
      const code = error.code || 'SERVICE_UNAVAILABLE';
      const status = code === 'FORBIDDEN' ? 403 : /CHANGED|RESERVED|OWNED|LIMIT|STOCK|SELF|PAUSED|CLOSED/.test(code) ? 409 : /INVALID|UNAVAILABLE|MISSING|LOW|INSUFFICIENT/.test(code) ? 400 : 503;
      console.error('[SKIN_API]', /^[A-Z_]+$/.test(code) ? code : 'SERVICE_UNAVAILABLE');
      res.status(status).json({error: /^[A-Z_]+$/.test(code) ? code : 'SERVICE_UNAVAILABLE'});
    }
  };
}
function skinAdmin(req, res, next) {
  if (!isTechAdmin(req.auth?.userId)) return res.status(403).json({error: 'FORBIDDEN'});
  next();
}
function createSkinAdminRouter(db) {
  const router = express.Router();
  router.use(skinAdmin);
  router.get('/catalog', skinRoute(async (req, res) => res.json(await db.getSkinCatalog({admin: true, actor: req.auth.userId}))));
  router.post('/catalog', skinRoute(async (req, res) => {
    const file = String(req.body?.file_name || '');
    if (!/^[\p{L}\p{N}_.-]+$/u.test(file)) return res.status(400).json({error: 'SKIN_INVALID'});
    await fs.access(path.join(assetDirectory, file));
    res.json(await db.saveSkinType(req.auth.userId, req.body));
  }));
  router.put('/rarities/:rarity', skinRoute(async (req, res) => {
    await db.saveSkinRarity(req.auth.userId, req.params.rarity, req.body);
    res.json({success: true});
  }));
  router.post('/upload', express.raw({type: ['image/png', 'image/jpeg', 'image/webp'], limit: '10mb'}), skinRoute(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({error: 'IMAGE_INVALID'});
    const image = await loadImage(req.body);
    if (image.width > 4096 || image.height > 4096 || image.width < 64 || image.height < 64) return res.status(400).json({error: 'IMAGE_INVALID'});
    const extension = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp'}[req.get('content-type')?.split(';')[0]];
    if (!extension) return res.status(400).json({error: 'IMAGE_INVALID'});
    const name = 'upload_' + createHash('sha256').update(req.body).digest('hex') + '.' + extension;
    await fs.writeFile(path.join(assetDirectory, name), req.body, {flag: 'wx'}).catch(error => {if (error.code !== 'EEXIST') throw error;});
    res.json({file_name: name, width: image.width, height: image.height, url: '/skin-assets/' + name});
  }));
  router.get('/audit', skinRoute(async (req, res) => res.json(await db.getSkinAudit(req.auth.userId, req.query))));
  return router;
}
module.exports = {createSkinAdminRouter, skinRoute, skinAdmin, assetDirectory};
