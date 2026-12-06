'use strict';

const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const {normalizeSkinImage, writeSkinImage} = require('../../src/http/skinImage');
const {isTechAdmin} = require('../../src/services/techAccounts');

const assetDirectory = path.resolve(__dirname, '../../images');
const evidenceDirectory = path.resolve(__dirname, '../../data/market-evidence');
function skinRoute(work) {
  return async (req, res, next) => {
    try { await work(req, res, next); }
    catch (error) {
      const code = error.code || 'SERVICE_UNAVAILABLE';
      const status = /FORBIDDEN|BLOCKED/.test(code) ? 403 : /CHANGED|RESERVED|OWNED|LIMIT|STOCK|SELF|PAUSED|CLOSED/.test(code) ? 409 : /INVALID|UNAVAILABLE|MISSING|LOW|INSUFFICIENT/.test(code) ? 400 : 503;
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
  router.get('/catalog/:id/removal',skinRoute(async(req,res)=>res.json(await db.previewSkinDeletion(req.auth.userId,req.params.id))));
  router.post('/catalog/:id/delete',skinRoute(async(req,res)=>res.json(await db.deleteSkinTemplate(req.auth.userId,{...req.body,skinId:req.params.id}))));
  router.post('/catalog', skinRoute(async (req, res) => {
    const file = String(req.body?.file_name || '');
    if (!/^[\p{L}\p{N}_.-]+\.(png|jpe?g|webp)$/iu.test(file)) return res.status(400).json({error: 'SKIN_INVALID'});
    await fs.access(path.join(assetDirectory, file));
    res.json(await db.saveSkinType(req.auth.userId, req.body));
  }));
  router.put('/rarities/:rarity', skinRoute(async (req, res) => {
    await db.saveSkinRarity(req.auth.userId, req.params.rarity, req.body);
    res.json({success: true});
  }));
  router.post('/upload', express.raw({type: ['image/png', 'image/jpeg', 'image/webp'], limit: '10mb'}), skinRoute(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({error: 'IMAGE_INVALID'});
    const image = await normalizeSkinImage(req.body);
    const name = 'upload_' + image.hash + '.png';
    const originals = path.resolve(__dirname, '../../data/skin-originals');
    await fs.mkdir(originals, {recursive: true});
    await writeSkinImage(path.join(originals, image.originalHash), req.body);
    await writeSkinImage(path.join(assetDirectory, name), image.bytes);
    await db.recordSkinUpload(req.auth.userId, {hash: image.hash, originalHash: image.originalHash, file: name, width: image.width, height: image.height});
    res.json({file_name: name, width: image.width, height: image.height, url: '/skin-assets/' + name});
  }));
  router.get('/audit', skinRoute(async (req, res) => res.json(await db.getSkinAudit(req.auth.userId, req.query))));
  router.get('/market/:view', skinRoute(async (req, res) => res.json(await db.getSkinMarketAdministration(req.auth.userId, req.params.view, req.query.before))));
  router.get('/market/trade/:id', skinRoute(async (req, res) => res.json(await db.getSkinMarketTradeDetail(req.auth.userId, req.params.id))));
  router.get('/market/player/:id', skinRoute(async (req, res) => {
    const player = await db.getUserByAnyId(req.params.id);
    if (!player) return res.status(404).json({error: 'PLAYER_MISSING'});
    res.json({id: player.id, numeric_id: player.numeric_id, name: player.username});
  }));
  const actions = {pause: 'setSkinMarketPause', restriction: 'setSkinMarketRestriction', freeze: 'freezeSkinMarketInstance', resolve: 'resolveSkinMarketAppeal', compensate: 'compensateSkinMarketTrade'};
  for (const [path, method] of Object.entries(actions)) router.post('/market/' + path, skinRoute(async (req, res) => res.json(await db[method](req.auth.userId, req.body || {}))));
  router.get('/evidence/:id', skinRoute(async (req, res) => {
    const record = await db.getSkinMarketEvidence(req.auth.userId, req.params.id, {admin: true});
    res.set('Cache-Control', 'no-store').type(record.mime).sendFile(path.join(evidenceDirectory, record.file_name));
  }));
  return router;
}
function createSkinMarketRouter(db) {
  const router = express.Router();
  const avatar=require('../../src/telegram/marketAvatar').createMarketAvatar({db,token:process.env.BOT_TOKEN});
  router.use(skinRoute(async (req, res, next) => {
    const player = await db.getUserById(req.auth.userId);
    if (!player?.is_registered || await db.isUserBanned(req.auth.userId)) return res.status(403).json({error: 'FORBIDDEN'});
    next();
  }));
  router.get('/catalog', skinRoute(async (req, res) => {
    const data = await db.getSkinCatalog();
    res.json({...data, skins: data.skins.filter(skin => Number(skin.market_enabled))});
  }));
  router.get('/instances', skinRoute(async (req, res) => res.json(await db.getSkinInstances(req.auth.userId))));
  router.post('/instances/activate', skinRoute(async (req, res) => res.json(await db.selectSkinInstance(req.auth.userId, req.body?.instanceId))));
  router.get('/offers', skinRoute(async (req, res) => res.json(await db.listSkinMarketOffers(req.auth.userId, req.query))));
  router.get('/offers/:id', skinRoute(async (req, res) => res.json(await db.getSkinMarketOffer(req.auth.userId, req.params.id))));
  router.get('/offers/:id/avatar',skinRoute(async(req,res)=>{const bytes=await avatar(req.auth.userId,req.params.id);res.set('Cache-Control','no-store');if(!bytes)return res.sendStatus(204);res.type('image/jpeg').send(bytes);}));
  router.get('/account', skinRoute(async (req, res) => res.json(await db.getSkinMarketAccount(req.auth.userId, req.query))));
  router.post('/quote', skinRoute(async (req, res) => res.json(await db.prepareSkinMarketQuote(req.auth.userId, req.body || {}))));
  router.post('/commit', skinRoute(async (req, res) => res.json(await db.commitSkinMarketQuote(req.auth.userId, req.body?.quoteId))));
  router.get('/appeals', skinRoute(async (req, res) => res.json(await db.getSkinMarketAppeals(req.auth.userId))));
  router.post('/appeals', skinRoute(async (req, res) => res.json(await db.createSkinMarketAppeal(req.auth.userId, req.body || {}))));
  router.post('/evidence', express.raw({type: ['image/png', 'image/jpeg', 'image/webp'], limit: '10mb'}), skinRoute(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({error: 'IMAGE_INVALID'});
    const image = await normalizeSkinImage(req.body);
    const mime = 'image/png';
    const filename = require('node:crypto').randomUUID();
    await fs.mkdir(evidenceDirectory, {recursive: true});
    const file = path.join(evidenceDirectory, filename);
    await writeSkinImage(file, image.bytes);
    try {res.json(await db.saveSkinMarketEvidence(req.auth.userId, {fileName: filename, mime}));}
    catch (error) {await fs.unlink(file); throw error;}
  }));
  router.get('/evidence/:id', skinRoute(async (req, res) => {
    const record = await db.getSkinMarketEvidence(req.auth.userId, req.params.id);
    res.set('Cache-Control', 'no-store').type(record.mime).sendFile(path.join(evidenceDirectory, record.file_name));
  }));
  return router;
}
module.exports = {createSkinAdminRouter, createSkinMarketRouter, skinRoute, skinAdmin, assetDirectory};
