'use strict';

const {randomUUID} = require('node:crypto');
const {integer, authorizeSkinAdmin} = require('./skinCatalog');
const {skinAudit, fail, json} = require('./skinLedger');
const {changeBankReserve} = require('../repositories/playerBank');

function createSkinMarketAdministration(runtime, {runTransaction, mutex, execute, cancel, adjust, cleanupBatch, now}) {
  const connection = () => runtime.currentExecutor();
  const adminAction = (actor, input, work) => {
    authorizeSkinAdmin(actor);
    if (!/^[a-f0-9-]{36}$/.test(input.operationKey || '')) fail('MARKET_REQUEST_INVALID');
    return execute(actor, 'market-admin:' + input.operationKey, input, work);
  };
  const api = {
    async previewSkinDeletion(actor,id) {
      authorizeSkinAdmin(actor);
      const skin=await runtime.one('SELECT id,name,revision FROM skins WHERE id=?',[integer(id,{zero:false})]);
      if(!skin)fail('SKIN_UNAVAILABLE');
      const counts=await runtime.one("SELECT COUNT(*) AS copies,COUNT(DISTINCT user_id) AS owners FROM user_skins WHERE skin_id=? AND state<>'destroyed'",[skin.id]);
      return {...skin,...counts};
    },
    async deleteSkinTemplate(actor,input) {
      return adminAction(actor,input,async()=>{
        const skin=await runtime.one('SELECT * FROM skins WHERE id=? FOR UPDATE',[integer(input.skinId,{zero:false})]);
        if(!skin)fail('SKIN_UNAVAILABLE');
        const copies=await runtime.many("SELECT * FROM user_skins WHERE skin_id=? AND state<>'destroyed' ORDER BY id FOR UPDATE",[skin.id]);
        if(String(input.revision)!==String(skin.revision)||String(input.copies)!==String(copies.length))fail('REVISION_CHANGED');
        if(input.confirmed!==true||(copies.length&&input.confirmAll!==true))fail('CONFIRMATION_INVALID');
        const offers=await runtime.many("SELECT * FROM skin_market_offers WHERE skin_id=? AND state='open' ORDER BY id FOR UPDATE",[skin.id]);
        for(const offer of offers)await cancel(offer,actor,'template_deleted','delete-type:'+input.operationKey);
        await runtime.execute("UPDATE user_skins SET state='destroyed',destroyed_ms=?,reserved_by=NULL WHERE skin_id=? AND state<>'destroyed'",[now(),skin.id]);
        await runtime.execute('UPDATE player_preferences p JOIN user_skins u ON u.id=p.selected_instance_id SET p.selected_instance_id=NULL WHERE u.skin_id=?',[skin.id]);
        await runtime.execute('UPDATE player_preferences SET selected_skin_id=NULL,selected_instance_id=NULL WHERE selected_skin_id=?',[skin.id]);
        for(const copy of copies)await skinAudit(connection(),{actor,action:'destroy',entity:'instance',id:copy.id,key:'delete-type:'+input.operationKey,details:{reason:'template_deleted',skinId:String(skin.id),playerId:copy.user_id,serial:copy.serial_number}});
        await skinAudit(connection(),{actor,action:'type_delete',entity:'skin',id:skin.id,details:{template:skin,instances:copies.map(copy=>({id:String(copy.id),owner:copy.user_id,serial:copy.serial_number})),offers:offers.map(offer=>String(offer.id))}});
        await runtime.execute('DELETE FROM skins WHERE id=?',[skin.id]);
        return {success:true,copies:copies.length};
      });
    },
    runSkinAdminOperation: adminAction,
    async getSkinMarketTradeDetail(actor, id) {
      authorizeSkinAdmin(actor);
      const trade = await runtime.one('SELECT * FROM skin_market_trades WHERE id=?', [integer(id, {zero: false})]);
      if (!trade) fail('TRADE_MISSING');
      const parties = await runtime.many('SELECT telegram_id,numeric_id,display_name,archived_at_ms FROM players WHERE telegram_id IN (?,?)', [trade.buyer_id, trade.seller_id]);
      const instance = await runtime.one('SELECT * FROM user_skins WHERE id=?', [trade.instance_id]);
      const offer = await runtime.one('SELECT * FROM skin_market_offers WHERE id=?', [trade.offer_id]);
      const audit = await runtime.many("SELECT * FROM skin_market_audit WHERE (entity_type='trade' AND entity_id=?) OR (entity_type='offer' AND entity_id=?) OR (entity_type='instance' AND entity_id=?) ORDER BY id DESC LIMIT 300", [String(trade.id), String(trade.offer_id), String(trade.instance_id)]);
      const keys = [...new Set(audit.map(entry => entry.operation_key).filter(Boolean))];
      const walletEntries = [], bankEntries = [];
      for (const key of keys) {
        walletEntries.push(...await runtime.many('SELECT * FROM wallet_entries WHERE operation_key LIKE ?', [key + ':%']));
        bankEntries.push(...await runtime.many('SELECT * FROM bank_journal WHERE operation_key LIKE ?', [key + ':%']));
      }
      return {trade, parties, instance, offer, audit, walletEntries, bankEntries, appeals: await runtime.many('SELECT * FROM skin_market_appeals WHERE trade_id=? ORDER BY id', [trade.id])};
    },
    async getSkinMarketAdministration(actor, view = 'overview', before = '9223372036854775807') {
      authorizeSkinAdmin(actor);
      const cursor = integer(before);
      const queries = {
        offers: "SELECT * FROM skin_market_offers WHERE side='sell' AND id<? ORDER BY id DESC LIMIT 50",
        trades: 'SELECT * FROM skin_market_trades WHERE id<? ORDER BY id DESC LIMIT 50',
        appeals: 'SELECT * FROM skin_market_appeals WHERE id<? ORDER BY id DESC LIMIT 50',
        restrictions: 'SELECT b.*,b.player_id AS id FROM skin_market_restrictions b WHERE CAST(b.player_id AS UNSIGNED)<? ORDER BY CAST(b.player_id AS UNSIGNED) DESC LIMIT 50',
        jobs: 'SELECT * FROM skin_market_cleanup_jobs WHERE id<? ORDER BY id DESC LIMIT 50',
        notifications: 'SELECT * FROM skin_market_notifications WHERE id<? ORDER BY id DESC LIMIT 50',
      };
      if (view === 'overview') return {
        control: await runtime.one('SELECT * FROM skin_market_control WHERE id=1'),
        reserves: await runtime.many("SELECT asset,SUM(reserved_amount) AS amount FROM skin_market_offers WHERE state='open' GROUP BY asset"),
        totals: await runtime.many('SELECT asset,COUNT(*) AS trades,SUM(price) AS turnover,SUM(fee) AS fees FROM skin_market_trades GROUP BY asset'),
        jobs: await runtime.many("SELECT * FROM skin_market_cleanup_jobs WHERE state='pending' ORDER BY id LIMIT 20"),
      };
      if (!queries[view]) fail('MARKET_REQUEST_INVALID');
      return runtime.many(queries[view], [cursor]);
    },
    async setSkinMarketPause(actor, input) {
      return adminAction(actor, input, async () => {
        if (typeof input.paused !== 'boolean') fail('MARKET_REQUEST_INVALID');
        const old = await mutex();
        await runtime.execute('UPDATE skin_market_control SET paused=?,revision=revision+1 WHERE id=1', [input.paused]);
        await skinAudit(connection(), {actor, action: 'market_pause', entity: 'market', id: 1, details: {before: old, paused: input.paused}});
        return {success: true};
      });
    },
    async setSkinMarketRestriction(actor, input) {
      return adminAction(actor, input, async () => {
        if (typeof input.buyBlocked !== 'boolean' || typeof input.sellBlocked !== 'boolean' || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 1000) fail('MARKET_REQUEST_INVALID');
        const playerId = String(input.playerId);
        if (!await runtime.one('SELECT telegram_id FROM players WHERE telegram_id=?', [playerId])) fail('PLAYER_MISSING');
        const expires = input.expiresMs == null ? null : Number(input.expiresMs);
        if (expires != null && (!Number.isSafeInteger(expires) || expires <= now())) fail('MARKET_REQUEST_INVALID');
        const old = await runtime.one('SELECT * FROM skin_market_restrictions WHERE player_id=?', [playerId]);
        await runtime.execute('INSERT INTO skin_market_restrictions(player_id,buy_blocked,sell_blocked,expires_ms,reason,actor_id,updated_ms) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE buy_blocked=VALUES(buy_blocked),sell_blocked=VALUES(sell_blocked),expires_ms=VALUES(expires_ms),reason=VALUES(reason),actor_id=VALUES(actor_id),updated_ms=VALUES(updated_ms)',
          [playerId, input.buyBlocked, input.sellBlocked, expires, input.reason.trim(), String(actor), now()]);
        await runtime.execute('INSERT INTO skin_market_cleanup_jobs(actor_id,created_ms) VALUES (?,?)', [String(actor), now()]);
        await cleanupBatch(actor);
        await skinAudit(connection(), {actor, action: 'market_restriction', entity: 'player', id: playerId, details: {before: old, after: input}});
        return {success: true};
      });
    },
    async freezeSkinMarketInstance(actor, input) {
      return adminAction(actor, input, async () => {
        if (typeof input.frozen !== 'boolean' || !String(input.reason || '').trim()) fail('MARKET_REQUEST_INVALID');
        const instance = await runtime.one('SELECT * FROM user_skins WHERE id=? FOR UPDATE', [integer(input.instanceId, {zero: false})]);
        if (!instance) fail('SKIN_UNAVAILABLE');
        await runtime.execute('UPDATE user_skins SET market_frozen=? WHERE id=?', [input.frozen, instance.id]);
        const offers = await runtime.many("SELECT * FROM skin_market_offers WHERE instance_id=? AND state='open' ORDER BY id FOR UPDATE", [instance.id]);
        if (input.frozen) for (const offer of offers) await cancel(offer, actor, 'instance_frozen', 'freeze:' + input.operationKey);
        await skinAudit(connection(), {actor, action: 'instance_freeze', entity: 'instance', id: instance.id, details: {frozen: input.frozen, reason: input.reason}});
        return {success: true};
      });
    },
    async runSkinMarketCleanup() {
      return runTransaction(async () => {
        await mutex();
        const bids = await runtime.many("SELECT * FROM skin_market_offers WHERE side='buy' AND state='open' ORDER BY id LIMIT 100 FOR UPDATE");
        for (const bid of bids) await cancel(bid, 'system', 'buy_orders_disabled', 'retire-bid:' + bid.id);
        const job = await runtime.one("SELECT * FROM skin_market_cleanup_jobs WHERE state='pending' ORDER BY id LIMIT 1 FOR UPDATE");
        if (!job) return {processed: 0};
        const count = await cleanupBatch(job.actor_id);
        if (count < 100) await runtime.execute("UPDATE skin_market_cleanup_jobs SET state='completed',finished_ms=? WHERE id=?", [now(), job.id]);
        return {processed: count};
      });
    },
    async createSkinMarketAppeal(actor, input) {
      if (!/^[a-f0-9-]{36}$/.test(input.operationKey || '')) fail('MARKET_REQUEST_INVALID');
      return execute(actor, 'appeal:' + input.operationKey, input, async () => {
        const trade = await runtime.one('SELECT * FROM skin_market_trades WHERE id=?', [integer(input.tradeId, {zero: false})]);
        if (!trade || ![trade.buyer_id, trade.seller_id].includes(String(actor))) fail('FORBIDDEN');
        if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 4000 || !Array.isArray(input.images) || input.images.length > 5) fail('MARKET_REQUEST_INVALID');
        for (const id of input.images) if (!await runtime.one('SELECT id FROM skin_market_evidence WHERE id=? AND player_id=?', [id, String(actor)])) fail('FORBIDDEN');
        const result = await runtime.execute("INSERT INTO skin_market_appeals(trade_id,player_id,message,images_json,created_ms,updated_ms) VALUES (?,?,?,?,?,?)", [trade.id, String(actor), input.message.trim(), JSON.stringify(input.images), now(), now()]);
        await skinAudit(connection(), {actor, action: 'appeal_create', entity: 'appeal', id: result.lastInsertRowid, details: {tradeId: String(trade.id), images: input.images}});
        return {success: true, id: String(result.lastInsertRowid)};
      });
    },
    async resolveSkinMarketAppeal(actor, input) {
      return adminAction(actor, input, async () => {
        if (typeof input.resolution !== 'string' || !input.resolution.trim() || input.resolution.length > 4000) fail('MARKET_REQUEST_INVALID');
        const old = await runtime.one('SELECT * FROM skin_market_appeals WHERE id=? FOR UPDATE', [integer(input.appealId, {zero: false})]);
        if (!old || old.state !== 'open') fail('APPEAL_CLOSED');
        await runtime.execute("UPDATE skin_market_appeals SET state='resolved',resolution=?,actor_id=?,updated_ms=? WHERE id=?", [input.resolution.trim(), String(actor), now(), old.id]);
        await skinAudit(connection(), {actor, action: 'appeal_resolve', entity: 'appeal', id: old.id, details: {resolution: input.resolution, tradeId: String(old.trade_id)}});
        await runtime.execute('INSERT INTO skin_market_notifications(event_key,player_id,trade_id,kind,appeal_id) VALUES (?,?,?,?,?)', ['appeal:' + old.id + ':resolved', old.player_id, old.trade_id, 'appeal', old.id]);
        return {success: true};
      });
    },
    async getSkinMarketAppeals(actor) {
      return runtime.many('SELECT * FROM skin_market_appeals WHERE player_id=? ORDER BY id DESC LIMIT 100', [String(actor)]);
    },
    async compensateSkinMarketTrade(actor, input) {
      return adminAction(actor, input, async () => {
        const trade = await runtime.one('SELECT * FROM skin_market_trades WHERE id=?', [integer(input.tradeId, {zero: false})]);
        if (!trade || ![trade.buyer_id, trade.seller_id].includes(String(input.playerId))) fail('FORBIDDEN');
        if (!['PF', 'DF'].includes(input.asset) || !String(input.reason || '').trim() || String(input.reason).length > 1000) fail('MARKET_REQUEST_INVALID');
        const amount = BigInt(integer(input.amount, {zero: false})), key = 'market_comp:' + input.operationKey;
        const player = await runtime.one('SELECT telegram_id FROM players WHERE telegram_id=? AND archived_at_ms IS NULL FOR UPDATE', [String(input.playerId)]);
        if (!player) fail('PLAYER_MISSING');
        if (input.asset === 'PF') await changeBankReserve(runtime, {key: key + ':bank', type: 'market_compensation', playerId: input.playerId, cash: -amount, now: now(), details: {tradeId: String(trade.id), actor: String(actor), reason: input.reason}});
        else await adjust(actor, 'DF', -amount, key + ':source', 'market_compensation_debit');
        await adjust(input.playerId, input.asset, amount, key + ':recipient', 'market_compensation_credit', {limit: true});
        await skinAudit(connection(), {actor, action: 'trade_compensation', entity: 'trade', id: trade.id, key, details: {playerId: input.playerId, asset: input.asset, amount: String(amount), source: input.asset === 'PF' ? 'bank_reserve' : String(actor), reason: input.reason}});
        return {success: true};
      });
    },
    async saveSkinMarketEvidence(actor, {fileName, mime}) {
      return runTransaction(async () => {
        await runtime.one('SELECT telegram_id FROM players WHERE telegram_id=? FOR UPDATE', [String(actor)]);
        const count = await runtime.one('SELECT COUNT(*) AS total FROM skin_market_evidence WHERE player_id=? AND created_ms>?', [String(actor), now() - 86400000]);
        if (Number(count.total) >= 20) fail('EVIDENCE_LIMIT');
        const id = randomUUID();
        await runtime.execute('INSERT INTO skin_market_evidence(id,player_id,file_name,mime,created_ms) VALUES (?,?,?,?,?)', [id, String(actor), fileName, mime, now()]);
        await skinAudit(connection(), {actor, action: 'evidence_upload', entity: 'evidence', id, details: {mime}});
        return {id};
      });
    },
    async getSkinMarketEvidence(actor, id, {admin = false} = {}) {
      if (admin) authorizeSkinAdmin(actor);
      const row = await runtime.one('SELECT * FROM skin_market_evidence WHERE id=?', [id]);
      if (!row || (!admin && row.player_id !== String(actor))) fail('FORBIDDEN');
      return row;
    },
    async claimSkinMarketNotification() {
      return runTransaction(async () => {
        await mutex();
        const row = await runtime.one("SELECT * FROM skin_market_notifications WHERE (state='pending' AND next_ms<=?) OR (state='sending' AND lease_ms<?) ORDER BY id LIMIT 1 FOR UPDATE", [now(), now()]);
        if (!row) return null;
        if (row.state === 'sending') {
          await runtime.execute("UPDATE skin_market_notifications SET state='unknown' WHERE id=?", [row.id]);
          return null;
        }
        const token = randomUUID();
        await runtime.execute("UPDATE skin_market_notifications SET state='sending',token=?,lease_ms=?,attempts=attempts+1 WHERE id=?", [token, now() + 90000, row.id]);
        return {...row, token};
      });
    },
    async finishSkinMarketNotification(id, token, state, retryAfter = 0) {
      if (!['sent', 'pending', 'failed', 'unknown'].includes(state)) fail('MARKET_REQUEST_INVALID');
      await runtime.execute('UPDATE skin_market_notifications SET state=?,next_ms=? WHERE id=? AND token=? AND state=\'sending\'', [state, now() + Math.max(1000, retryAfter * 1000), id, token]);
    },
  };
  return api;
}
module.exports = {createSkinMarketAdministration};
