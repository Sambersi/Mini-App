'use strict';

const {randomUUID} = require('node:crypto');
const {integer, authorizeSkinAdmin} = require('./skinCatalog');
const {skinAudit, skinOperationHash, clearMissingActive, fail, json} = require('./skinLedger');
const {lockWallet, saveWallet} = require('../repositories/wallets');
const {mainLimit, isBanned} = require('./financePolicy');
const {getBan} = require('../repositories/financeControls');
const {changeBankReserve} = require('../repositories/playerBank');
const {createSkinMarketAdministration} = require('./skinMarketAdministration');
const MAX = 9223372036854775807n;
const UUID = /^[a-f0-9-]{36}$/;
const feeFor = (price, asset) => BigInt(price) * (asset === 'PF' ? 5n : 3n) / 100n;

function createSkinMarket(runtime, {runTransaction, now = Date.now}) {
  const connection = () => runtime.currentExecutor();
  const mutex = () => runtime.one('SELECT * FROM skin_market_control WHERE id=1 FOR UPDATE');

  async function actor(id, side) {
    const player = await runtime.one('SELECT registered,archived_at_ms FROM players WHERE telegram_id=? FOR UPDATE', [String(id)]);
    if (!player?.registered || player.archived_at_ms != null) fail('PLAYER_UNAVAILABLE');
    const card = await runtime.one('SELECT * FROM player_cards WHERE player_id=? FOR UPDATE', [String(id)]);
    if (card?.account_blocked || card?.transfers_blocked || isBanned(await getBan(connection(), String(id)), now() / 1000)) fail('PLAYER_BLOCKED');
    const restriction = await runtime.one('SELECT * FROM skin_market_restrictions WHERE player_id=?', [String(id)]);
    if (restriction && (restriction.expires_ms == null || Number(restriction.expires_ms) > now()) && Number(restriction[side + '_blocked'])) fail('MARKET_BLOCKED');
    return card;
  }

  async function adjust(id, asset, delta, key, kind, {limit = false} = {}) {
    const wallet = {playerId: String(id), asset, bucket: 'main'};
    const before = await lockWallet(connection(), wallet, {allowArchived: kind === 'market_refund'});
    const after = before + delta;
    if (after < 0n) fail('INSUFFICIENT_FUNDS');
    if (after > MAX) fail('WALLET_LIMIT');
    if (limit && asset === 'PF') {
      const card = await runtime.one('SELECT account_level FROM player_cards WHERE player_id=?', [String(id)]);
      if (after > mainLimit(card.account_level)) fail('DESTINATION_LIMIT');
    }
    await saveWallet(connection(), wallet, after, delta, key, kind);
  }

  async function bounds(skin, asset, price) {
    if (!skin || !Number(skin.market_enabled)) fail('SKIN_UNAVAILABLE');
    const setting = await runtime.one('SELECT * FROM skin_rarity_settings WHERE rarity=?', [skin.rarity]);
    const prefix = asset.toLowerCase();
    if (!setting || BigInt(price) < BigInt(setting[prefix + '_min']) || BigInt(price) > BigInt(setting[prefix + '_max'])) fail('PRICE_OUTSIDE_LIMIT');
    return setting;
  }

  async function terms(actorId, input) {
    if (!['create', 'edit', 'accept', 'cancel'].includes(input.action)) fail('MARKET_REQUEST_INVALID');
    const control = await mutex();
    if (input.action !== 'cancel' && Number(control.paused)) fail('MARKET_PAUSED');
    let offer, skin, instance;
    if (input.action !== 'create') {
      offer = await runtime.one('SELECT * FROM skin_market_offers WHERE id=? FOR UPDATE', [integer(input.offerId, {zero: false})]);
      if (!offer || offer.state !== 'open') fail('OFFER_CLOSED');
      if (input.action !== 'accept' && offer.owner_id !== String(actorId)) fail('FORBIDDEN');
      if (input.action === 'accept' && offer.owner_id === String(actorId)) fail('SELF_TRADE');
      if (input.action === 'edit' && Number(offer.filled)) fail('OFFER_ALREADY_FILLED');
    }
    const side = offer?.side || input.side;
    if (side !== 'sell' && input.action !== 'cancel') fail('BUY_ORDERS_DISABLED');
    if (!['sell', 'buy'].includes(side)) fail('MARKET_REQUEST_INVALID');
    const skinId = String(offer?.skin_id || integer(input.skinId, {zero: false}));
    const asset = input.action === 'accept' || input.action === 'cancel' ? offer.asset : input.asset;
    if (!['PF', 'DF'].includes(asset)) fail('AMOUNT_INVALID');
    const price = integer(input.action === 'accept' || input.action === 'cancel' ? offer.price : input.price, {zero: false});
    const quantity = side === 'sell' ? 1 : Number(input.action === 'accept' || input.action === 'cancel' ? offer.remaining : input.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000 || BigInt(price) * BigInt(quantity) > MAX) fail('AMOUNT_INVALID');
    const ids = [...new Set([String(actorId), ...(input.action === 'accept' ? [offer.owner_id] : [])])].sort();
    for (const id of ids) {
      if (input.action === 'cancel') await runtime.one('SELECT telegram_id FROM players WHERE telegram_id=? FOR UPDATE', [id]);
      else await actor(id, input.action === 'accept' && id === String(actorId) ? (side === 'sell' ? 'buy' : 'sell') : side);
    }
    skin = await runtime.one('SELECT * FROM skins WHERE id=?', [skinId]);
    let settings;
    if (input.action !== 'cancel') settings = await bounds(skin, asset, price);
    const instanceId = side === 'sell' ? offer?.instance_id || input.instanceId : input.action === 'accept' ? input.instanceId : null;
    if (instanceId) {
      instance = await runtime.one('SELECT * FROM user_skins WHERE id=? FOR UPDATE', [integer(instanceId, {zero: false})]);
      const owner = side === 'sell' ? offer?.owner_id || String(actorId) : String(actorId);
      if (!instance || instance.user_id !== owner || String(instance.skin_id) !== skinId) fail('SKIN_NOT_OWNED');
      if (Number(instance.market_frozen) && input.action !== 'cancel') fail('SKIN_BLOCKED');
      const reserved = side === 'sell' && offer;
      if (reserved ? instance.state !== 'reserved' || String(instance.reserved_by) !== String(offer.id) : instance.state !== 'owned') fail('SKIN_RESERVED');
    } else if (side === 'sell' || input.action === 'accept') fail('SKIN_INSTANCE_REQUIRED');
    return {action: input.action, side, skinId, asset, price, quantity, instanceId: instance ? String(instance.id) : null,
      serial: instance?.serial_number || null, name: skin?.name || '', file_name: skin?.file_name || '',
      offerId: offer ? String(offer.id) : null, offerRevision: offer ? String(offer.revision) : null,
      skinRevision: String(skin?.revision || 0), settingsRevision: String(settings?.revision || 0), controlRevision: String(control.revision),
      reserve: String(BigInt(price) * BigInt(quantity)), fee: String(feeFor(price, asset)), proceeds: String(BigInt(price) - feeFor(price, asset))};
  }

  async function cancel(offer, actorId, reason, key) {
    if (offer.state !== 'open') return;
    if (offer.side === 'buy' && BigInt(offer.reserved_amount) > 0n) await adjust(offer.owner_id, offer.asset, BigInt(offer.reserved_amount), key + ':refund:' + offer.id, 'market_refund');
    if (offer.side === 'sell') await runtime.execute("UPDATE user_skins SET state='owned',reserved_by=NULL WHERE id=? AND reserved_by=? AND state='reserved'", [offer.instance_id, offer.id]);
    await runtime.execute("UPDATE skin_market_offers SET state='cancelled',reserved_amount=0,revision=revision+1,updated_ms=? WHERE id=?", [now(), offer.id]);
    await skinAudit(connection(), {actor: actorId, action: 'offer_cancel', entity: 'offer', id: offer.id, key, details: {reason, before: offer}});
  }

  async function execute(actorId, key, request, work) {
    const fingerprint = skinOperationHash(request);
    try {
      return await runTransaction(async () => {
        await mutex();
        await runtime.execute('INSERT INTO skin_market_operations(operation_key,actor_id,request_hash) VALUES (?,?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)', [key, String(actorId), fingerprint]);
        const receipt = await runtime.one('SELECT * FROM skin_market_operations WHERE operation_key=? FOR UPDATE', [key]);
        if (receipt.actor_id !== String(actorId) || receipt.request_hash !== fingerprint) fail('OPERATION_KEY_CONFLICT');
        if (receipt.result_json) return json(receipt.result_json);
        const result = await work();
        await runtime.execute('UPDATE skin_market_operations SET result_json=? WHERE operation_key=?', [JSON.stringify(result), key]);
        return result;
      });
    } catch (error) {
      try {await skinAudit(connection(), {actor: actorId, action: 'operation_failed', entity: 'operation', id: key, details: {action: request.action, code: error.code || 'FAILED'}});} catch {}
      throw error;
    }
  }

  async function cleanupBatch(actorId) {
    const offers = await runtime.many("SELECT o.* FROM skin_market_offers o JOIN skins s ON s.id=o.skin_id JOIN skin_rarity_settings r ON r.rarity=s.rarity LEFT JOIN user_skins u ON u.id=o.instance_id LEFT JOIN skin_market_restrictions b ON b.player_id=o.owner_id WHERE o.state='open' AND (s.market_enabled=0 OR (o.asset='PF' AND (o.price<r.pf_min OR o.price>r.pf_max)) OR (o.asset='DF' AND (o.price<r.df_min OR o.price>r.df_max)) OR (o.side='sell' AND u.market_frozen=1) OR ((b.expires_ms IS NULL OR b.expires_ms>?) AND (o.side='buy' AND b.buy_blocked=1 OR o.side='sell' AND b.sell_blocked=1))) ORDER BY o.id LIMIT 100 FOR UPDATE", [now()]);
    for (const offer of offers) await cancel(offer, actorId, 'market_policy', 'cleanup:' + randomUUID());
    return offers.length;
  }

  const api = {
    withSkinMarketLock: work => runTransaction(async () => {await mutex(); return work();}),
    async releaseSkinInstanceOffer(instanceId, actorId) {
      await mutex();
      const offers = await runtime.many("SELECT * FROM skin_market_offers WHERE instance_id=? AND state='open' FOR UPDATE", [instanceId]);
      for (const offer of offers) await cancel(offer, actorId, 'instance_admin_action', 'instance:' + randomUUID());
    },
    async prepareSkinMarketQuote(actorId, input) {
      return runTransaction(async () => {
        const value = await terms(String(actorId), input), id = randomUUID();
        await runtime.execute('INSERT INTO skin_market_quotes(id,actor_id,expires_ms,fingerprint,request_json,terms_json) VALUES (?,?,?,?,?,?)', [id, String(actorId), now() + 120000, skinOperationHash(value), JSON.stringify(input), JSON.stringify(value)]);
        await skinAudit(connection(), {actor: actorId, action: 'quote', entity: 'quote', id, details: value});
        return {id, expiresMs: now() + 120000, ...value};
      });
    },
    async commitSkinMarketQuote(actorId, quoteId) {
      if (!UUID.test(quoteId || '')) fail('MARKET_REQUEST_INVALID');
      return execute(actorId, 'market:' + quoteId, {action: 'commit', quoteId}, async () => {
        const quote = await runtime.one('SELECT * FROM skin_market_quotes WHERE id=? FOR UPDATE', [quoteId]);
        if (!quote || quote.actor_id !== String(actorId)) fail('FORBIDDEN');
        if (Number(quote.expires_ms) < now()) fail('QUOTE_CHANGED');
        const input = json(quote.request_json), value = await terms(String(actorId), input);
        if (skinOperationHash(value) !== quote.fingerprint) fail('QUOTE_CHANGED');
        const key = 'market:' + quoteId;
        let offer = value.offerId ? await runtime.one('SELECT * FROM skin_market_offers WHERE id=? FOR UPDATE', [value.offerId]) : null;
        if (input.action === 'cancel') {
          await cancel(offer, actorId, 'owner_cancel', key);
          return {success: true, offerId: value.offerId};
        }
        if (input.action === 'create' || input.action === 'edit') {
          if (offer?.side === 'buy') await adjust(actorId, offer.asset, BigInt(offer.reserved_amount), key + ':old_reserve', 'market_refund');
          if (value.side === 'buy') await adjust(actorId, value.asset, -BigInt(value.reserve), key + ':reserve', 'market_reserve');
          if (!offer) {
            const inserted = await runtime.execute('INSERT INTO skin_market_offers(owner_id,side,skin_id,instance_id,asset,price,quantity,remaining,reserved_amount,created_ms,updated_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
              [String(actorId), value.side, value.skinId, value.instanceId, value.asset, value.price, value.quantity, value.quantity, value.side === 'buy' ? value.reserve : '0', now(), now()]);
            value.offerId = String(inserted.lastInsertRowid);
            if (value.side === 'sell') {
              await runtime.execute("UPDATE user_skins SET state='reserved',reserved_by=? WHERE id=?", [value.offerId, value.instanceId]);
              await clearMissingActive(connection(), actorId, value.skinId);
            }
          } else {
            await runtime.execute('UPDATE skin_market_offers SET asset=?,price=?,quantity=?,remaining=?,reserved_amount=?,revision=revision+1,updated_ms=? WHERE id=?', [value.asset, value.price, value.quantity, value.quantity, value.side === 'buy' ? value.reserve : '0', now(), value.offerId]);
          }
          await skinAudit(connection(), {actor: actorId, action: 'offer_' + input.action, entity: 'offer', id: value.offerId, key, details: {before: offer, after: value}});
          return {success: true, offerId: value.offerId};
        }
        const buyer = offer.side === 'sell' ? String(actorId) : offer.owner_id;
        const seller = offer.side === 'sell' ? offer.owner_id : String(actorId);
        const gross = BigInt(offer.price), fee = feeFor(gross, offer.asset);
        if (offer.side === 'sell') await adjust(buyer, offer.asset, -gross, key + ':buyer', 'market_buy');
        await adjust(seller, offer.asset, gross - fee, key + ':seller', 'market_sell', {limit: true});
        const inserted = await runtime.execute('INSERT INTO skin_market_trades(offer_id,instance_id,buyer_id,seller_id,asset,price,fee,created_ms,snapshot) VALUES (?,?,?,?,?,?,?,?,?)', [offer.id, value.instanceId, buyer, seller, offer.asset, offer.price, String(fee), now(), JSON.stringify(value)]);
        const tradeId = String(inserted.lastInsertRowid);
        if (offer.asset === 'PF' && fee) await changeBankReserve(runtime, {key: key + ':bank', type: 'market_fee', playerId: seller, cash: fee, now: now(), details: {tradeId, offerId: String(offer.id)}});
        await runtime.execute("UPDATE user_skins SET user_id=?,state='owned',reserved_by=NULL WHERE id=?", [buyer, value.instanceId]);
        await clearMissingActive(connection(), seller, offer.skin_id);
        await runtime.execute("UPDATE skin_market_offers SET remaining=remaining-1,filled=filled+1,reserved_amount=IF(side='buy',reserved_amount-price,0),state=IF(remaining=0,'filled','open'),revision=revision+1,updated_ms=? WHERE id=?", [now(), offer.id]);
        await skinAudit(connection(), {actor: actorId, action: offer.asset === 'DF' ? 'trade_df_burn' : 'trade_pf_bank', entity: 'trade', id: tradeId, key, details: {buyer, seller, instanceId: value.instanceId, serial: value.serial, gross: String(gross), fee: String(fee), asset: offer.asset, offerId: String(offer.id)}});
        await skinAudit(connection(), {actor: actorId, action: 'transfer', entity: 'instance', id: value.instanceId, key, details: {buyer, seller, tradeId}});
        for (const id of [buyer, seller]) await runtime.execute('INSERT INTO skin_market_notifications(event_key,player_id,trade_id) VALUES (?,?,?)', [key + ':' + id, id, tradeId]);
        return {success: true, tradeId, instanceId: value.instanceId, serial: value.serial};
      });
    },
    async listSkinMarketOffers(actorId, filters = {}) {
      const params = [], where = ["o.side='sell'"];
      if (filters.mine === '1') {where.push('o.owner_id=?'); params.push(String(actorId));}
      else {where.push("o.state='open'", 's.market_enabled=1', "(o.asset='PF' AND o.price BETWEEN r.pf_min AND r.pf_max OR o.asset='DF' AND o.price BETWEEN r.df_min AND r.df_max)");}
      if (filters.mine !== '1') {
        where.push("(u.market_frozen IS NULL OR u.market_frozen=0)", "NOT EXISTS (SELECT 1 FROM skin_market_restrictions b WHERE b.player_id=o.owner_id AND (b.expires_ms IS NULL OR b.expires_ms>?) AND (o.side='buy' AND b.buy_blocked=1 OR o.side='sell' AND b.sell_blocked=1))");
        params.push(now());
      }
      for (const [field, column] of [['side', 'o.side'], ['skinId', 'o.skin_id'], ['asset', 'o.asset'], ['rarity', 's.rarity'], ['serial', 'u.serial_number']]) {
        if (filters[field]) {where.push(column + '=?'); params.push(filters[field]);}
      }
      if (filters.mine === '1' && filters.state === 'open') where.push("o.state='open'");
      if (filters.min) {where.push('o.price>=?'); params.push(integer(filters.min));}
      if (filters.max) {where.push('o.price<=?'); params.push(integer(filters.max));}
      const order = {cheap: 'o.price ASC,o.id DESC', expensive: 'o.price DESC,o.id DESC', old: 'o.created_ms ASC,o.id ASC'}[filters.sort] || 'o.created_ms DESC,o.id DESC';
      const offset = Math.min(100000, Math.max(0, Math.trunc(Number(filters.page) || 0))) * 20;
      const rows = await runtime.many("SELECT o.*,s.name,s.rarity,s.file_name,s.description,s.issue_limit,s.issued_count,u.serial_number,p.numeric_id AS owner_game_id,p.display_name AS owner_name FROM skin_market_offers o JOIN skins s ON s.id=o.skin_id JOIN skin_rarity_settings r ON r.rarity=s.rarity LEFT JOIN user_skins u ON u.id=o.instance_id LEFT JOIN players p ON p.telegram_id=o.owner_id WHERE " + where.join(' AND ') + ' ORDER BY ' + order + ' LIMIT 21 OFFSET ' + offset, params);
      return {items: rows.slice(0, 20).map(row => {const result = {...row, own: row.owner_id === String(actorId)}; delete result.owner_id; return result;}), hasMore: rows.length > 20, control: await runtime.one('SELECT paused FROM skin_market_control WHERE id=1')};
    },
    async getSkinMarketOffer(actorId, id) {
      const offer = await runtime.one('SELECT * FROM skin_market_offers WHERE id=?', [integer(id, {zero: false})]);
      if (!offer) fail('OFFER_CLOSED');
      const skin = await runtime.one('SELECT * FROM skins WHERE id=?', [offer.skin_id]);
      if(!skin)fail('OFFER_CLOSED');
      const owner = await runtime.one('SELECT numeric_id,display_name FROM players WHERE telegram_id=?', [offer.owner_id]);
      const sales = await runtime.one('SELECT COUNT(*) AS total FROM skin_market_trades WHERE seller_id=?', [offer.owner_id]);
      const instance = offer.instance_id ? await runtime.one('SELECT serial_number FROM user_skins WHERE id=?', [offer.instance_id]) : null;
      const result = {...offer, own: offer.owner_id === String(actorId), skin, serial: instance?.serial_number, owner: {id: owner?.numeric_id, name: owner?.display_name || 'Игрок'}, fee: String(feeFor(offer.price, offer.asset))};
      delete result.owner_id;
      result.sellerSales = String(sales.total);
      return result;
    },
    async getSkinMarketAccount(actorId, {before = '9223372036854775807', appealsBefore = '9223372036854775807', salesOnly = '0'} = {}) {
      return {
        appeals: await runtime.many('SELECT id,trade_id,state,message,resolution,created_ms,updated_ms FROM skin_market_appeals WHERE player_id=? AND id<? ORDER BY id DESC LIMIT 50', [String(actorId), integer(appealsBefore)]),
        reserves: await runtime.many("SELECT asset,SUM(reserved_amount) AS amount FROM skin_market_offers WHERE owner_id=? AND state='open' AND side='buy' GROUP BY asset", [String(actorId)]),
        trades: await runtime.many('SELECT id,offer_id,instance_id,asset,price,fee,created_ms,snapshot,IF(buyer_id=?,1,0) AS is_buyer FROM skin_market_trades WHERE (buyer_id=? OR seller_id=?) AND (?=0 OR seller_id=?) AND id<? ORDER BY id DESC LIMIT 50', [String(actorId), String(actorId), String(actorId), salesOnly==='1'?1:0, String(actorId), integer(before)]),
      };
    },
    async cancelPlayerSkinMarketOffers(playerId, actorId = playerId) {
      return runTransaction(async () => {
        await mutex();
        const offers = await runtime.many("SELECT * FROM skin_market_offers WHERE owner_id=? AND state='open' ORDER BY id FOR UPDATE", [String(playerId)]);
        for (const offer of offers) await cancel(offer, actorId, 'account_action', 'account:' + randomUUID());
      });
    },
    async cancelInvalidSkinMarketOffers(actorId, skinId = null) {
      return runTransaction(async () => {
        await mutex();
        const count = await cleanupBatch(actorId);
        if (count === 100) await runtime.execute('INSERT INTO skin_market_cleanup_jobs(actor_id,created_ms) VALUES (?,?)', [String(actorId), now()]);
      });
    },
  };
  return {...api, ...createSkinMarketAdministration(runtime, {runTransaction, mutex, execute, cancel, adjust, cleanupBatch, now})};
}
module.exports = {createSkinMarket, feeFor};
