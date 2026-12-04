'use strict';
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

async function checkSkinMarket(api, sql) {
  const [[target]] = await sql.query('SELECT DATABASE() AS name');
  if (!/checks$/.test(target.name || '')) throw Object.assign(new Error('Separate checks database required'), {code: 'CHECK_DATABASE_REQUIRED'});
  const previous = process.env.ADMIN_IDS;
  process.env.ADMIN_IDS = '98001,98002';
  let checks = 0;
  const check = async (name, work) => {await work(); checks++; console.log('SKIN_MARKET_CHECK', name);};
  const admin = (values = {}) => ({operationKey: randomUUID(), ...values});
  const one = async (query, params = []) => (await sql.execute(query, params))[0][0];
  const balance = async (id, asset = 'PF') => BigInt((await one("SELECT balance FROM wallets WHERE player_id=? AND asset=? AND bucket='main'", [id, asset])).balance);
  const submit = async (id, input) => api.commitSkinMarketQuote(id, (await api.prepareSkinMarketQuote(id, input)).id);
  const offer = id => one('SELECT * FROM skin_market_offers WHERE id=?', [id]);
  try {
    for (const id of ['98001', '98002', '98003', '98004', '98005']) {
      await api.createUserOrUpdate({id, first_name: 'Market fixture'});
      await sql.execute('UPDATE players SET registered=1 WHERE telegram_id=?', [id]);
      await sql.execute('UPDATE wallets SET balance=1000000 WHERE player_id=?', [id]);
    }
    await api.setSkinMarketPause('98001', admin({paused: false}));
    const base = {name: 'Fixture market skin', description: 'Fixture', file_name: 'fixture.png', rarity: 'EPIC', currency_type: 'PF', price: '100', issue_limit: '20', is_visible_in_shop: true, shop_enabled: true, market_enabled: true, drop_sources: '2,3', other_sources: true};
    const typeInput = admin(base), type = await api.saveSkinType('98001', typeInput), typeId = type.id;
    await check('admin authorization and create replay', async () => {
      await assert.rejects(api.saveSkinType('98003', admin(base)), {code: 'FORBIDDEN'});
      assert.deepEqual(await api.saveSkinType('98001', typeInput), type);
      assert.equal((await sql.execute('SELECT id FROM skins WHERE name=?', [base.name]))[0].length, 1);
    });
    const mint = async (id, key = randomUUID()) => {
      const result = await api.addSkinToUser(id, typeId, {key, actorId: '98001'});
      assert.equal(result.success, true, result.code); return result;
    };
    const first = await mint('98003', 'fixture-mint-first');
    const second = await mint('98003');
    await check('multiple copies, active copy and issuance receipt', async () => {
      assert.notEqual(first.instanceId, second.instanceId);
      assert.notEqual(first.serial, second.serial);
      assert.deepEqual(await mint('98003', 'fixture-mint-first'), first);
      await api.selectSkinInstance('98003', second.instanceId);
      assert.equal(await api.getSelectedSkinInstance('98003'), second.instanceId);
      await assert.rejects(api.selectSkinInstance('98004', second.instanceId), {code: 'SKIN_NOT_OWNED'});
    });
    const sale = await submit('98003', {action: 'create', side: 'sell', skinId: typeId, instanceId: first.instanceId, asset: 'PF', price: '100'});
    await check('instance reserved; failed removal cannot cancel unrelated offer', async () => {
      assert.equal((await one('SELECT state FROM user_skins WHERE id=?', [first.instanceId])).state, 'reserved');
      await assert.rejects(api.prepareSkinMarketQuote('98003', {action: 'create', side: 'sell', skinId: typeId, instanceId: first.instanceId, asset: 'PF', price: '100'}), {code: 'SKIN_RESERVED'});
      assert.equal((await api.takeSkinFromUser('98004', typeId, first.instanceId)).success, false);
      assert.equal((await offer(sale.offerId)).state, 'open');
    });
    const stale = await api.prepareSkinMarketQuote('98004', {action: 'accept', offerId: sale.offerId});
    await submit('98003', {action: 'edit', offerId: sale.offerId, asset: 'PF', price: '200'});
    await check('edit invalidates existing quote; self trade rejected', async () => {
      await assert.rejects(api.commitSkinMarketQuote('98004', stale.id), {code: 'QUOTE_CHANGED'});
      await assert.rejects(api.prepareSkinMarketQuote('98003', {action: 'accept', offerId: sale.offerId}), {code: 'SELF_TRADE'});
      assert.equal((await api.getSkinMarketOffer('98004', sale.offerId)).owner_id, undefined);
    });
    const buyerBefore = await balance('98004'), sellerBefore = await balance('98003');
    const bankBefore = BigInt((await one('SELECT cash FROM bank_reserve WHERE id=1')).cash);
    const q1 = await api.prepareSkinMarketQuote('98004', {action: 'accept', offerId: sale.offerId});
    const q2 = await api.prepareSkinMarketQuote('98005', {action: 'accept', offerId: sale.offerId});
    const outcomes = await Promise.allSettled([api.commitSkinMarketQuote('98004', q1.id), api.commitSkinMarketQuote('98005', q2.id)]);
    const winner = outcomes.findIndex(result => result.status === 'fulfilled');
    const trade = outcomes[winner].value, winningBuyer = winner === 0 ? '98004' : '98005';
    await check('competing buyers settle once, preserve serial and account PF fee', async () => {
      assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
      assert.ok(trade?.tradeId);
      assert.equal(await balance('98004'), buyerBefore - (winner === 0 ? 200n : 0n));
      assert.equal(await balance('98003'), sellerBefore + 190n);
      assert.equal(BigInt((await one('SELECT cash FROM bank_reserve WHERE id=1')).cash), bankBefore + 10n);
      const instance = await one('SELECT * FROM user_skins WHERE id=?', [first.instanceId]);
      assert.equal(instance.user_id, winningBuyer); assert.equal(instance.serial_number, first.serial);
      assert.deepEqual(await api.commitSkinMarketQuote(winningBuyer, winner === 0 ? q1.id : q2.id), trade);
      assert.equal((await offer(sale.offerId)).state, 'filled');
    });
    const third = await mint('98003'), fourth = await mint('98003');
    const dfBefore = await balance('98004', 'DF'), sellerDF = await balance('98003', 'DF');
    const bid = await submit('98004', {action: 'create', side: 'buy', skinId: typeId, asset: 'DF', price: '100', quantity: '3'});
    await check('buy order escrow can be edited before first fill', async () => {
      assert.equal(await balance('98004', 'DF'), dfBefore - 300n);
      await submit('98004', {action: 'edit', offerId: bid.offerId, asset: 'DF', price: '200', quantity: '2'});
      assert.equal(await balance('98004', 'DF'), dfBefore - 400n);
      assert.equal(String((await offer(bid.offerId)).reserved_amount), '400');
    });
    const dfTrade = await submit('98003', {action: 'accept', offerId: bid.offerId, instanceId: third.instanceId});
    await check('partial fill, 3 percent DF burn, no edit after first fill and full remainder refund', async () => {
      const partial = await offer(bid.offerId);
      assert.equal(String(partial.remaining), '1'); assert.equal(String(partial.filled), '1'); assert.equal(String(partial.reserved_amount), '200');
      assert.equal(await balance('98003', 'DF'), sellerDF + 194n);
      await assert.rejects(api.prepareSkinMarketQuote('98004', {action: 'edit', offerId: bid.offerId, asset: 'DF', price: '1', quantity: '1'}), {code: 'OFFER_ALREADY_FILLED'});
      await submit('98004', {action: 'cancel', offerId: bid.offerId});
      assert.equal(await balance('98004', 'DF'), dfBefore - 200n);
      assert.equal(String((await one('SELECT fee FROM skin_market_trades WHERE id=?', [dfTrade.tradeId])).fee), '6');
    });
    await check('insufficient balance rolls back offer and lock', async () => {
      await sql.execute("UPDATE wallets SET balance=0 WHERE player_id='98005' AND asset='PF' AND bucket='main'");
      const quote = await api.prepareSkinMarketQuote('98005', {action: 'create', side: 'buy', skinId: typeId, asset: 'PF', price: '1', quantity: '1'});
      await assert.rejects(api.commitSkinMarketQuote('98005', quote.id), {code: 'INSUFFICIENT_FUNDS'});
      assert.equal((await sql.execute("SELECT id FROM skin_market_offers WHERE owner_id='98005'"))[0].length, 0);
    });
    const pending = await submit('98003', {action: 'create', side: 'sell', skinId: typeId, instanceId: fourth.instanceId, asset: 'PF', price: '200'});
    await check('market restriction cancels affected offers and blocks new ones', async () => {
      await api.setSkinMarketRestriction('98001', admin({playerId: '98003', buyBlocked: false, sellBlocked: true, reason: 'Fixture restriction'}));
      assert.equal((await offer(pending.offerId)).state, 'cancelled');
      await assert.rejects(api.prepareSkinMarketQuote('98003', {action: 'create', side: 'sell', skinId: typeId, instanceId: fourth.instanceId, asset: 'PF', price: '200'}), {code: 'MARKET_BLOCKED'});
      await api.setSkinMarketRestriction('98001', admin({playerId: '98003', buyBlocked: false, sellBlocked: false, reason: 'Fixture cleared'}));
    });
    await check('instance freeze cancels listing and unfrozen copy is usable again', async () => {
      const sale = await submit('98003', {action: 'create', side: 'sell', skinId: typeId, instanceId: fourth.instanceId, asset: 'PF', price: '200'});
      await api.freezeSkinMarketInstance('98001', admin({instanceId: fourth.instanceId, frozen: true, reason: 'Fixture'}));
      assert.equal((await offer(sale.offerId)).state, 'cancelled');
      await assert.rejects(api.prepareSkinMarketQuote('98003', {action: 'create', side: 'sell', skinId: typeId, instanceId: fourth.instanceId, asset: 'PF', price: '200'}), {code: 'SKIN_BLOCKED'});
      await api.freezeSkinMarketInstance('98001', admin({instanceId: fourth.instanceId, frozen: false, reason: 'Fixture cleared'}));
    });
    await check('rarity limits invalidate old offers, refund escrow and reject new prices', async () => {
      const bid = await submit('98004', {action: 'create', side: 'buy', skinId: typeId, asset: 'PF', price: '100', quantity: '2'});
      const old = (await api.getSkinCatalog()).rarities.find(row => row.rarity === 'EPIC');
      await api.saveSkinRarity('98001', 'EPIC', admin({...old, pf_min: '150'}));
      assert.equal((await offer(bid.offerId)).state, 'cancelled');
      await assert.rejects(api.prepareSkinMarketQuote('98004', {action: 'create', side: 'buy', skinId: typeId, asset: 'PF', price: '100', quantity: '1'}), {code: 'PRICE_OUTSIDE_LIMIT'});
    });
    await check('appeal parties, private evidence, resolution, detailed ledger and idempotent compensation', async () => {
      await assert.rejects(api.createSkinMarketAppeal(winner === 0 ? '98005' : '98004', admin({tradeId: trade.tradeId, message: 'Fixture', images: []})), {code: 'FORBIDDEN'});
      const evidence = await api.saveSkinMarketEvidence(winningBuyer, {fileName: 'fixture-private', mime: 'image/png'});
      await assert.rejects(api.getSkinMarketEvidence('98003', evidence.id), {code: 'FORBIDDEN'});
      const appeal = await api.createSkinMarketAppeal(winningBuyer, admin({tradeId: trade.tradeId, message: 'Fixture', images: [evidence.id]}));
      await api.resolveSkinMarketAppeal('98001', admin({appealId: appeal.id, resolution: 'Fixture resolved'}));
      const before = await balance(winningBuyer), compensation = admin({tradeId: trade.tradeId, playerId: winningBuyer, asset: 'PF', amount: '1', reason: 'Fixture correction'});
      await api.compensateSkinMarketTrade('98001', compensation); await api.compensateSkinMarketTrade('98001', compensation);
      assert.equal(await balance(winningBuyer), before + 1n);
      const detail = await api.getSkinMarketTradeDetail('98001', trade.tradeId);
      assert.ok(detail.walletEntries.length >= 3); assert.ok(detail.bankEntries.length >= 2); assert.equal(detail.appeals[0].state, 'resolved');
      await assert.rejects(api.getSkinMarketTradeDetail('98003', trade.tradeId), {code: 'FORBIDDEN'});
    });
    await check('destroy tombstone never restores lifetime issuance and live views exclude it', async () => {
      assert.equal((await api.takeSkinFromUser('98003', typeId, fourth.instanceId)).success, true);
      assert.equal((await one('SELECT state FROM user_skins WHERE id=?', [fourth.instanceId])).state, 'destroyed');
      assert.equal((await api.getSkinInstances('98003')).some(row => row.instance_id === fourth.instanceId), false);
      const current = (await api.getSkinCatalog()).skins.find(row => String(row.id) === typeId);
      await api.saveSkinType('98001', admin({...current, issue_limit: String(current.issued_count)}));
      assert.equal((await api.addSkinToUser('98003', typeId)).code, 'SKIN_OUT_OF_STOCK');
      const reward = await api.awardContainerSkin('98003', 'EPIC', 2);
      assert.equal(reward.compensationPF, '10000');
    });
    await check('last remaining issuance competes atomically across sources', async () => {
      const created = await api.saveSkinType('98001', admin({...base, name: 'Single fixture', issue_limit: '1'}));
      const results = await Promise.all([api.addSkinToUser('98003', created.id), api.addSkinToUser('98004', created.id)]);
      assert.equal(results.filter(row => row.success).length, 1);
      assert.equal(String((await one('SELECT issued_count FROM skins WHERE id=?', [created.id])).issued_count), '1');
    });
    await check('disabled sources and exhausted gifts preserve inventory; gift receipt replays once', async () => {
      await sql.execute('UPDATE skins SET other_sources=0');
      await api.adjustInventory({playerId: '98003', item: 'secret_gifts', quantity: 2, operationKey: 'fixture-gifts'});
      await assert.rejects(api.openSkinSecretGift({playerId: '98003', operationKey: 'fixture-empty'}), {code: 'SKIN_OUT_OF_STOCK'});
      assert.equal(await api.getSecretGifts('98003'), 2);
      const created = await api.saveSkinType('98001', admin({...base, name: 'Gift fixture', issue_limit: '1'}));
      const result = await api.openSkinSecretGift({playerId: '98003', operationKey: 'fixture-gift'});
      assert.equal(String(result.skin.id), created.id);
      assert.deepEqual(await api.openSkinSecretGift({playerId: '98003', operationKey: 'fixture-gift'}), result);
      assert.equal(await api.getSecretGifts('98003'), 1);
    });
    await check('account reset cancels orders atomically and replay does not cancel later offers', async () => {
      const created = await api.saveSkinType('98001', admin({...base, name: 'Reset fixture'}));
      const reserve = await submit('98004', {action: 'create', side: 'buy', skinId: created.id, asset: 'PF', price: '150', quantity: '1'});
      const reset = {actorId: '98001', playerId: '98004', action: 'currencies', operationKey: 'fixture-market-reset'};
      assert.equal((await api.performTechAccountAction(reset)).success, true);
      assert.equal((await offer(reserve.offerId)).state, 'cancelled'); assert.equal(await balance('98004'), 0n);
      await sql.execute("UPDATE wallets SET balance=1000 WHERE player_id='98004' AND asset='PF' AND bucket='main'");
      const later = await submit('98004', {action: 'create', side: 'buy', skinId: created.id, asset: 'PF', price: '150', quantity: '1'});
      await api.performTechAccountAction(reset);
      assert.equal((await offer(later.offerId)).state, 'open');
    });
    await check('notification receipts retry known rejection independently of trades', async () => {
      const item = await api.claimSkinMarketNotification(); assert.ok(item);
      await api.finishSkinMarketNotification(item.id, 'wrong-token', 'sent');
      assert.equal((await one('SELECT state FROM skin_market_notifications WHERE id=?', [item.id])).state, 'sending');
      await api.finishSkinMarketNotification(item.id, item.token, 'pending', 10);
      assert.equal((await one('SELECT state FROM skin_market_notifications WHERE id=?', [item.id])).state, 'pending');
      assert.ok((await api.getSkinAudit('98001', {entity: 'trade', id: trade.tradeId})).length);
    });
    await check('large policy cleanup resumes in bounded jobs and refunds every remaining bid', async () => {
      await sql.execute("UPDATE wallets SET balance=1000 WHERE player_id='98004' AND asset='DF' AND bucket='main'");
      const type = (await api.getSkinCatalog()).skins.find(row => row.name === 'Reset fixture'), before = await balance('98004', 'DF');
      for (let i = 0; i < 101; i++) await submit('98004', {action: 'create', side: 'buy', skinId: type.id, asset: 'DF', price: '1', quantity: '1'});
      const page = await api.listSkinMarketOffers('98004', {mine: '1'}); assert.equal(page.items.length, 20); assert.equal(page.hasMore, true);
      await api.setSkinMarketRestriction('98001', admin({playerId: '98004', buyBlocked: true, sellBlocked: false, reason: 'Fixture batch cleanup'}));
      assert.ok(Number((await one("SELECT COUNT(*) AS total FROM skin_market_offers WHERE owner_id='98004' AND state='open'")).total) > 0);
      await api.runSkinMarketCleanup();
      assert.equal(String((await one("SELECT COUNT(*) AS total FROM skin_market_offers WHERE owner_id='98004' AND state='open'")).total), '0');
      assert.equal(await balance('98004', 'DF'), before);
      await api.setSkinMarketRestriction('98001', admin({playerId: '98004', buyBlocked: false, sellBlocked: false, reason: 'Fixture clear'}));
    });
    console.log('SKIN_MARKET_MARIADB passed', checks);
  } finally {if (previous === undefined) delete process.env.ADMIN_IDS; else process.env.ADMIN_IDS = previous;}
}
module.exports = {checkSkinMarket};
