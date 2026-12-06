'use strict';
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
async function checkSkinMarket(api,sql){
const [[target]]=await sql.query('SELECT DATABASE() AS name');assert.match(target.name,/checks$/);
const previous=process.env.ADMIN_IDS;process.env.ADMIN_IDS='98001,98002';
const admin=values=>({operationKey:randomUUID(),...values});
const one=async(q,p=[]) => (await sql.execute(q,p))[0][0];
const submit=async(id,input)=>api.commitSkinMarketQuote(id,(await api.prepareSkinMarketQuote(id,input)).id);
try{
for(const id of ['98001','98002','98003','98004','98005']){await api.createUserOrUpdate({id,first_name:'Fixture'});await sql.execute('UPDATE players SET registered=1 WHERE telegram_id=?',[id]);await sql.execute('UPDATE wallets SET balance=100000 WHERE player_id=?',[id]);}
await api.setSkinMarketPause('98001',admin({paused:false}));
const base={name:'Fixture',file_name:'fixture.png',rarity:'EPIC',price:'100',currency_type:'PF',issue_limit:'10',shop_enabled:true,is_visible_in_shop:true,market_enabled:true,other_sources:true};
const type=await api.saveSkinType('98001',admin(base));
await assert.rejects(api.prepareSkinMarketQuote('98004',{action:'create',side:'buy',skinId:type.id,asset:'PF',price:'100',quantity:1}),{code:'BUY_ORDERS_DISABLED'});
const mint=()=>api.addSkinToUser('98003',type.id);
const first=await mint();assert.equal(first.success,true);
await api.selectSkinInstance('98003',first.instanceId);
const sale=await submit('98003',{action:'create',side:'sell',skinId:type.id,instanceId:first.instanceId,asset:'PF',price:'100'});
await assert.rejects(api.selectSkinInstance('98003',first.instanceId),{code:'SKIN_NOT_OWNED'});
assert.equal(await api.getSelectedSkinInstance('98003'),null);
assert.equal((await api.getSkinInstances('98003'))[0].state,'reserved');
const stale=await api.prepareSkinMarketQuote('98004',{action:'accept',offerId:sale.offerId});
await submit('98003',{action:'edit',offerId:sale.offerId,asset:'PF',price:'200'});
await assert.rejects(api.commitSkinMarketQuote('98004',stale.id),{code:'QUOTE_CHANGED'});
const q=await api.prepareSkinMarketQuote('98004',{action:'accept',offerId:sale.offerId});
const result=await api.commitSkinMarketQuote('98004',q.id);assert.deepEqual(await api.commitSkinMarketQuote('98004',q.id),result);
assert.equal((await one('SELECT user_id FROM user_skins WHERE id=?',[first.instanceId])).user_id,'98004');
assert.equal(String((await one('SELECT fee FROM skin_market_trades WHERE id=?',[result.tradeId])).fee),'10');
assert.equal((await api.getSkinMarketOffer('98004',sale.offerId)).sellerSales,'1');
const second=await mint();const df=await submit('98003',{action:'create',side:'sell',skinId:type.id,instanceId:second.instanceId,asset:'DF',price:'100'});const bought=await submit('98004',{action:'accept',offerId:df.offerId});assert.equal(String((await one('SELECT fee FROM skin_market_trades WHERE id=?',[bought.tradeId])).fee),'3');
const third=await mint(),cancel=await submit('98003',{action:'create',side:'sell',skinId:type.id,instanceId:third.instanceId,asset:'PF',price:'100'});await submit('98003',{action:'cancel',offerId:cancel.offerId});await api.selectSkinInstance('98003',third.instanceId);
const bid=await sql.execute("INSERT INTO skin_market_offers(owner_id,side,skin_id,asset,price,quantity,remaining,reserved_amount,created_ms,updated_ms) VALUES ('98004','buy',?,'PF',100,2,2,200,1,1)",[type.id]);
await sql.execute("UPDATE wallets SET balance=balance-200 WHERE player_id='98004' AND asset='PF' AND bucket='main'");const balance=await one("SELECT balance FROM wallets WHERE player_id='98004' AND asset='PF' AND bucket='main'");
await assert.rejects(api.prepareSkinMarketQuote('98003',{action:'accept',offerId:String(bid[0].insertId),instanceId:third.instanceId}),{code:'BUY_ORDERS_DISABLED'});
await api.runSkinMarketCleanup();assert.equal((await one('SELECT state FROM skin_market_offers WHERE id=?',[bid[0].insertId])).state,'cancelled');assert.equal(BigInt((await one("SELECT balance FROM wallets WHERE player_id='98004' AND asset='PF' AND bucket='main'")).balance),BigInt(balance.balance)+200n);
const last=await mint();const active=await submit('98003',{action:'create',side:'sell',skinId:type.id,instanceId:last.instanceId,asset:'PF',price:'100'});
const preview=await api.previewSkinDeletion('98001',type.id);assert.equal(Number(preview.copies),4);
await assert.rejects(api.previewSkinDeletion('98003',type.id),{code:'FORBIDDEN'});
const deletion=admin({skinId:type.id,revision:preview.revision,copies:preview.copies,confirmed:true,confirmAll:false});
await assert.rejects(api.deleteSkinTemplate('98001',deletion),{code:'CONFIRMATION_INVALID'});
await assert.rejects(api.deleteSkinTemplate('98001',admin({...deletion,copies:0,confirmAll:true})),{code:'REVISION_CHANGED'});
deletion.confirmAll=true;const removed=await api.deleteSkinTemplate('98001',deletion);assert.equal(removed.copies,4);assert.deepEqual(await api.deleteSkinTemplate('98001',deletion),removed);
assert.equal(await one('SELECT id FROM skins WHERE id=?',[type.id]),undefined);
assert.equal(String((await one("SELECT COUNT(*) AS total FROM user_skins WHERE skin_id=? AND state<>'destroyed'",[type.id])).total),'0');
assert.equal((await one('SELECT state FROM skin_market_offers WHERE id=?',[active.offerId])).state,'cancelled');

await sql.execute('UPDATE players SET numeric_id=numeric_id+100000');await sql.execute("UPDATE players SET numeric_id=1 WHERE telegram_id='98001'");const maintenance=require('./ensure-market-test-cards.cjs');const ready=await maintenance.ensureMarketTestCards(api,{actorId:'98001',requestKey:'fixture'});assert.ok(ready.available>=2);const testType=(await api.getSkinCatalog()).skins.find(s=>Number(s.market_enabled));assert.equal(String(testType.issue_limit),'2');assert.equal(Number(testType.shop_enabled),0);assert.equal(testType.drop_sources,'');assert.equal((await maintenance.ensureMarketTestCards(api,{actorId:'98001',requestKey:'fixture'})).issued,0);
assert.equal((await api.getSkinMarketAccount('98003',{salesOnly:'1'})).trades.length,2);
assert.equal((await api.getSkinMarketAccount('98004',{salesOnly:'1'})).trades.length,0);
console.log('SKIN_TEMPLATE_DELETION passed: permissions, second confirmation, stale count, all owners, listings, idempotency');
console.log('SKIN_MARKET_SALES_ONLY passed: no bids, reservation, activation block, stale quotes, PF/DF fees, replay, seller history, cancellation and legacy refund');
}finally{if(previous===undefined)delete process.env.ADMIN_IDS;else process.env.ADMIN_IDS=previous;}}
module.exports={checkSkinMarket};
