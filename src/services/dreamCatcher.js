'use strict';
const {randomInt,randomUUID,createHash}=require('node:crypto');
const {lockWallet,saveWallet}=require('../repositories/wallets');
const {mainLimit}=require('./financePolicy');
const fail=code=>{throw Object.assign(new Error(code),{code});};
// Stable positions shared with future designer artwork. Bonus sectors are distinct.
const SECTORS=[];
const counts=[23,15,7,4,2,1,1,1], values=[1,2,5,10,20,40,'m2','m7'];
// Interleave deterministically; never shuffle between rounds.
for(let slot=0;slot<54;slot++){
 let best=0;
 for(let i=1;i<counts.length;i++)if(counts[i]/[23,15,7,4,2,1,1,1][i]>counts[best]/[23,15,7,4,2,1,1,1][best])best=i;
 SECTORS.push(values[best]); counts[best]--;
}
const SPIN_MS=8000, BONUS_MS=3500;
const ODDS_VALUES=[1,2,5,10,20,40,'m2','m7'];
function pickDreamSector(weights,random=randomInt){
 if(!weights)return random(54);
 let ticket=random(10000),group=0;
 while(ticket>=weights[group]){ticket-=weights[group];group++;}
 const indexes=SECTORS.map((v,i)=>v===ODDS_VALUES[group]?i:-1).filter(i=>i>=0);
 return indexes[random(indexes.length)];
}
function createDreamCatcher(runtime,{runTransaction,now=Date.now,draw,mainAdmin=''}){
 const state=()=>runtime.one('SELECT * FROM dream_state WHERE id=1 FOR UPDATE');
 async function spin(s){
  const round=await runtime.one('SELECT odds_json FROM dream_rounds WHERE id=?',[s.round_id]);
  const index=draw?draw():pickDreamSector(round?.odds_json?JSON.parse(round.odds_json):null); if(!Number.isInteger(index)||index<0||index>=54)fail('DREAM_DRAW_INVALID');
  const start=Number(s.to_angle)%360, target=(360-index*360/54)%360;
  const end=start+1800+(target-start+360)%360;
  const result=await runtime.execute('INSERT INTO dream_spins(round_id,sector_index,multiplier,finished_ms) VALUES (?,?,?,?)',[s.round_id,index,s.multiplier,now()+SPIN_MS]);
  await runtime.execute("UPDATE dream_state SET phase='SPINNING', deadline_ms=?,spin_id=?,sector_index=?,from_angle=?,to_angle=? WHERE id=1",[now()+SPIN_MS,String(result.lastInsertRowid),index,start,end]);
 }
 async function advance(){return runTransaction(async connection=>{
  let s=await state(); if(s.phase==='WAITING'||now()<Number(s.deadline_ms))return;
  if(s.phase==='BETTING'||s.phase==='MULTIPLIER'){await spin(s);return;}
  if(s.phase==='SPINNING'){
   const value=SECTORS[s.sector_index];
   if(typeof value==='string'){
    const multiplier=String(BigInt(s.multiplier)*BigInt(value.slice(1)));
    await runtime.execute("UPDATE dream_state SET phase='MULTIPLIER',multiplier=?,deadline_ms=? WHERE id=1",[multiplier,now()+BONUS_MS]);return;
   }
   await runtime.execute("UPDATE dream_state SET phase='SETTLEMENT',deadline_ms=? WHERE id=1",[now()]);return;
  }
  if(s.phase!=='SETTLEMENT')fail('DREAM_STATE_INVALID');
  const bets=await runtime.many('SELECT * FROM dream_bets WHERE round_id=? AND settled=0 ORDER BY player_id,id FOR UPDATE',[s.round_id]);
  for(const bet of bets){
   const card=await runtime.one('SELECT account_level FROM player_cards WHERE player_id=?',[bet.player_id]);
   const wallet={playerId:bet.player_id,asset:'PF',bucket:'main'},before=await lockWallet(connection,wallet);
   const full=bet.sector===SECTORS[s.sector_index]?BigInt(bet.amount)*(BigInt(bet.sector)*BigInt(s.multiplier)+1n):0n;
   const room=mainLimit(card?.account_level)>before?mainLimit(card?.account_level)-before:0n,credit=full<room?full:room;
   const key='dream_payout:'+bet.id;
   await saveWallet(connection,wallet,before+credit,credit,key,'dream_payout');
   await runtime.execute('UPDATE dream_bets SET settled=1,payout=?,burned=? WHERE id=?',[String(credit),String(full-credit),bet.id]);
   await runtime.execute("INSERT INTO finance_log(ts,type,actor_user_id,amount,currency,ref,action,payload,success,operation_key,entity_type,entity_id) VALUES (?,?,?,?,?,?,?,?,1,?,?,?)",[now(),'dream_payout',bet.player_id,String(credit),'PF',s.round_id,'dream_payout',JSON.stringify({betId:String(bet.id),full:String(full),burned:String(full-credit)}),key,'dream_round',s.round_id]);
  }
  await runtime.execute("UPDATE dream_rounds SET status='finished',finished_ms=?,result_sector=?,multiplier=? WHERE id=?",[now(),SECTORS[s.sector_index],s.multiplier,s.round_id]);
  await runtime.execute("UPDATE dream_state SET phase='WAITING',round_id=?,deadline_ms=0,multiplier='1' WHERE id=1",[randomUUID()]);
 });}
 async function placeDreamBet(playerId,{roundId,sector,amount,attempt}){
  playerId=String(playerId);
  if(![1,2,5,10,20,40].includes(sector)||typeof amount!=='string'||!/^\d{3,6}$/.test(amount)||BigInt(amount)<100n||BigInt(amount)>500000n||typeof attempt!=='string'||! /^[a-f0-9-]{36}$/.test(attempt)||!(roundId===null||typeof roundId==='string'&&roundId.length===36))fail('DREAM_INVALID');
  const key='dream_bet:'+playerId+':'+attempt,hash=createHash('sha256').update(JSON.stringify({roundId,sector,amount})).digest('hex');
  return runTransaction(async connection=>{
   await runtime.execute('INSERT INTO wallet_operations(operation_key,request_hash) VALUES (?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)',[key,hash]);
   const receipt=await runtime.one('SELECT request_hash,result_json FROM wallet_operations WHERE operation_key=? FOR UPDATE',[key]);
   if(receipt.request_hash!==hash)fail('OPERATION_KEY_CONFLICT');if(receipt.result_json)return JSON.parse(receipt.result_json);
   const s=await state();
   if(!['WAITING','BETTING'].includes(s.phase)||s.phase==='BETTING'&&(now()>=Number(s.deadline_ms)||roundId!==s.round_id)||s.phase==='WAITING'&&roundId!==s.round_id)fail('DREAM_CLOSED');
   const p=await runtime.one('SELECT registered,archived_at_ms FROM players WHERE telegram_id=? FOR UPDATE',[playerId]);
   if(!p||!p.registered||p.archived_at_ms!=null)fail('PLAYER_MISSING');
   const ban=await runtime.one('SELECT banned_until FROM player_bans WHERE player_id=? FOR UPDATE',[playerId]);
   if(ban&&(!Number(ban.banned_until)||Math.floor(now()/1000)<=Number(ban.banned_until)))fail('PLAYER_BANNED');
   const wallet={playerId,asset:'PF',bucket:'main'},before=await lockWallet(connection,wallet),stake=BigInt(amount);if(before<stake)fail('INSUFFICIENT_FUNDS');
   const id=s.round_id || randomUUID();
   if(s.phase==='WAITING'){
    const odds=await getDreamOdds();
    await runtime.execute("INSERT INTO dream_rounds(id,started_ms,status,odds_json,odds_version) VALUES (?,?,'active',?,?)",[id,now(),odds.enabled?JSON.stringify(odds.weights):null,odds.version]);
    await runtime.execute("UPDATE dream_state SET round_id=?,phase='BETTING',deadline_ms=?,multiplier='1' WHERE id=1",[id,now()+15000]);
   }
   await saveWallet(connection,wallet,before-stake,-stake,key,'dream_bet');
   await runtime.execute('INSERT INTO dream_bets(round_id,player_id,sector,amount,operation_key) VALUES (?,?,?,?,?)',[id,playerId,sector,amount,key]);
   await runtime.execute("INSERT INTO finance_log(ts,type,actor_user_id,amount,currency,ref,action,payload,success,operation_key,entity_type,entity_id) VALUES (?,?,?,?,?,?,?,?,1,?,?,?)",[now(),'dream_bet',playerId,amount,'PF',id,'dream_bet',JSON.stringify({sector}),key,'dream_round',id]);
   const result={roundId:id,amount,sector,balance:String(before-stake)};
   await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?',[JSON.stringify(result),key]);return result;
  });
 }
 async function getDreamState(playerId){return runTransaction(async()=>{
  let s=await state();
  if(!s.round_id){await runtime.execute('UPDATE dream_state SET round_id=? WHERE id=1',[randomUUID()]);s=await state();}
  const wallet=await runtime.one("SELECT balance FROM wallets WHERE player_id=? AND asset='PF' AND bucket='main'",[String(playerId)]);
  if(!wallet)fail('PLAYER_MISSING');
  const bets=await runtime.many('SELECT sector,amount,settled,payout,burned FROM dream_bets WHERE round_id=? AND player_id=? ORDER BY id',[s.round_id,String(playerId)]);
  const history=await runtime.many('SELECT id,sector_index FROM dream_spins WHERE finished_ms<=? ORDER BY id DESC LIMIT 30',[now()]);
  const lastBets=await runtime.many('SELECT payout,burned FROM dream_bets WHERE player_id=? AND round_id=(SELECT round_id FROM dream_bets WHERE player_id=? AND settled=1 ORDER BY id DESC LIMIT 1) AND settled=1',[String(playerId),String(playerId)]);
  const config=await getDreamOdds(),round=await runtime.one('SELECT odds_json FROM dream_rounds WHERE id=?',[s.round_id]);
  const testOdds=s.phase==='WAITING'?config.enabled:!!round?.odds_json;
  return {testOdds,lastBets,serverNow:now(),roundId:s.round_id,phase:s.phase,deadline:Number(s.deadline_ms),multiplier:s.multiplier,spinId:String(s.spin_id),sectorIndex:s.sector_index,fromAngle:s.from_angle,toAngle:s.to_angle,balance:String(wallet.balance),bets,history:history.map(h=>({id:String(h.id),index:h.sector_index,value:SECTORS[h.sector_index]})),sectors:SECTORS};
 });}
 async function getWalletLimits(){const s=await runtime.one('SELECT * FROM wallet_limit_settings WHERE id=1');return {version:String(s.version),limits:JSON.parse(s.limits_json)};}
 async function saveWalletLimits(actor,{version,limits}){
  if(actor!==mainAdmin)fail('FORBIDDEN');
  if(!Array.isArray(limits)||limits.length!==4||!limits.every(x=>typeof x==='string'&&/^[1-9]\d{0,17}$/.test(x)))fail('LIMITS_INVALID');
  return runTransaction(async()=>{
   const s=await runtime.one('SELECT version FROM wallet_limit_settings WHERE id=1 FOR UPDATE');if(String(s.version)!==version)fail('SETTINGS_CHANGED');
   await runtime.execute('UPDATE wallet_limit_settings SET limits_json=?,version=version+1,actor_id=?,updated_ms=? WHERE id=1',[JSON.stringify(limits),actor,now()]);
   await runtime.execute("INSERT INTO finance_log(ts,type,actor_user_id,action,payload,success) VALUES (?,'wallet_limits',?,'wallet_limits',?,1)",[now(),actor,JSON.stringify({before:version,limits})]);
   return getWalletLimits();
  });
 }
 async function getDreamOdds(){const row=await runtime.one('SELECT * FROM dream_odds_settings WHERE id=1');return {version:String(row.version),enabled:!!Number(row.enabled),weights:JSON.parse(row.weights_json)};}
 async function saveDreamOdds(actor,{version,enabled,weights}){
  if(!mainAdmin||actor!==mainAdmin)fail('FORBIDDEN');
  if(typeof enabled!=='boolean'||typeof version!=='string'||!Array.isArray(weights)||weights.length!==8||weights.some(v=>!Number.isInteger(v)||v<0||v>10000)||weights.reduce((a,b)=>a+b,0)!==10000||weights.slice(0,6).reduce((a,b)=>a+b,0)===0)fail('DREAM_ODDS_INVALID');
  return runTransaction(async()=>{
   await state();
   const before=await runtime.one('SELECT * FROM dream_odds_settings WHERE id=1 FOR UPDATE');
   if(String(before.version)!==version)fail('SETTINGS_CHANGED');
   await runtime.execute('UPDATE dream_odds_settings SET enabled=?,weights_json=?,version=version+1,actor_id=?,updated_ms=? WHERE id=1',[enabled?1:0,JSON.stringify(weights),actor,now()]);
   await runtime.execute("INSERT INTO finance_log(ts,type,actor_user_id,action,payload,success) VALUES (?,'dream_odds_settings',?,'dream_odds_settings',?,1)",[now(),actor,JSON.stringify({before:{version:String(before.version),enabled:!!Number(before.enabled),weights:JSON.parse(before.weights_json)},after:{enabled,weights}})]);
   return getDreamOdds();
  });
 }
 return {getDreamOdds,saveDreamOdds,advanceDream:advance,placeDreamBet,getDreamState,getWalletLimits,saveWalletLimits};
}
module.exports={pickDreamSector,ODDS_VALUES,createDreamCatcher,SECTORS,SPIN_MS,BONUS_MS};
