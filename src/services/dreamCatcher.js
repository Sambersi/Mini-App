'use strict';
const {canManageEconomy} = require('./economyAccess');
const {randomInt,randomUUID,randomBytes,createHash}=require('node:crypto');
const {lockWallet,saveWallet}=require('../repositories/wallets');
const {commitment,dreamRandom}=require('./dreamFairness');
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
 async function ensureCommitment(id){
  let row=await runtime.one('SELECT commitment FROM dream_randomness WHERE round_id=? FOR UPDATE',[id]);
  if(!row){const seed=randomBytes(32).toString('hex');await runtime.execute('INSERT INTO dream_randomness(round_id,seed,commitment,created_ms) VALUES (?,?,?,?)',[id,seed,commitment(seed),now()]);row={commitment:commitment(seed)};}
  return {roundId:id,hash:row.commitment,algorithm:'HMAC-SHA256-v1'};
 }
 async function spin(s){
  const round=await runtime.one('SELECT odds_json FROM dream_rounds WHERE id=?',[s.round_id]);
  const secret=await runtime.one('SELECT seed FROM dream_randomness WHERE round_id=?',[s.round_id]);
  const nonce=await runtime.one('SELECT COUNT(*) AS n FROM dream_spins WHERE round_id=?',[s.round_id]);
  const index=draw?draw():pickDreamSector(round?.odds_json?JSON.parse(round.odds_json):null,secret?dreamRandom(secret.seed,Number(nonce.n)):randomInt); if(!Number.isInteger(index)||index<0||index>=54)fail('DREAM_DRAW_INVALID');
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
 async function previousRoundBets(playerId){
  return runtime.many("SELECT sector,amount FROM dream_bets WHERE player_id=? AND settled=1 AND round_id=(SELECT id FROM dream_rounds WHERE status='finished' ORDER BY finished_ms DESC,id DESC LIMIT 1) ORDER BY id",[playerId]);
 }
 async function placeDreamBet(playerId,{roundId,sector,amount,attempt,mode,expectedBets}){
  playerId=String(playerId);
  const batch=mode!==undefined;
  const selection=batch
   ? ['repeat','double'].includes(mode)&&Number.isSafeInteger(expectedBets)&&(mode==='repeat'?expectedBets===0:expectedBets>0)
   : [1,2,5,10,20,40].includes(sector)&&typeof amount==='string'&&/^\d{3,6}$/.test(amount)&&BigInt(amount)>=100n&&BigInt(amount)<=500000n;
  if(!selection||typeof attempt!=='string'||! /^[a-f0-9-]{36}$/.test(attempt)||!(roundId===null||typeof roundId==='string'&&roundId.length===36))fail('DREAM_INVALID');
  const key='dream_bet:'+playerId+':'+attempt,hash=createHash('sha256').update(JSON.stringify(batch?{roundId,mode,expectedBets}:{roundId,sector,amount})).digest('hex');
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
   let bets=[{sector,amount}];
   if(batch){
    const active=await runtime.many('SELECT sector,amount FROM dream_bets WHERE round_id=? AND player_id=? AND settled=0 ORDER BY id FOR UPDATE',[s.round_id,playerId]);
    if(active.length!==expectedBets)fail('DREAM_BETS_CHANGED');
    bets=mode==='double'?active:await previousRoundBets(playerId);
    if(!bets.length)fail('DREAM_NO_PREVIOUS_BETS');
   }
   const wallet={playerId,asset:'PF',bucket:'main'},before=await lockWallet(connection,wallet);
   const stake=bets.reduce((total,bet)=>total+BigInt(bet.amount),0n);
   if(before<stake)fail('INSUFFICIENT_FUNDS');
   const id=s.round_id || randomUUID();
   if(s.phase==='WAITING'){
    await ensureCommitment(id);
    const odds=await getDreamOdds(true);
    await runtime.execute("INSERT INTO dream_rounds(id,started_ms,status,odds_json,odds_version) VALUES (?,?,'active',?,?)",[id,now(),odds.enabled?JSON.stringify(odds.weights):null,odds.version]);
    await runtime.execute("UPDATE dream_state SET round_id=?,phase='BETTING',deadline_ms=?,multiplier='1' WHERE id=1",[id,now()+15000]);
   }
   let balance=before;
   for(const [index,bet] of bets.entries()){
    const delta=BigInt(bet.amount),betKey=index?key+':'+index:key;
    balance-=delta;
    await saveWallet(connection,wallet,balance,-delta,betKey,'dream_bet');
    await runtime.execute('INSERT INTO dream_bets(round_id,player_id,sector,amount,operation_key) VALUES (?,?,?,?,?)',[id,playerId,bet.sector,bet.amount,betKey]);
    await runtime.execute("INSERT INTO finance_log(ts,type,actor_user_id,amount,currency,ref,action,payload,success,operation_key,entity_type,entity_id) VALUES (?,?,?,?,?,?,?,?,1,?,?,?)",[now(),'dream_bet',playerId,bet.amount,'PF',id,'dream_bet',JSON.stringify({sector:bet.sector}),betKey,'dream_round',id]);
   }
   const result={serverNow:now(),roundId:id,amount:String(stake),balance:String(balance)};
   if(batch)result.bets=bets.map(bet=>({sector:bet.sector,amount:String(bet.amount)}));
   else result.sector=sector;
   await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?',[JSON.stringify(result),key]);return result;
  });
 }
 let publicRead=null;
 async function publicState(s){
  const key=[s.round_id,s.phase,s.spin_id,s.multiplier].join(':');
  if(publicRead?.key===key&&now()-publicRead.time<250)return publicRead.value;
  const value=(async()=>{
  const proof=await runtime.one("SELECT r.id,r.finished_ms,d.seed,d.commitment,r.odds_json FROM dream_rounds r JOIN dream_randomness d ON d.round_id=r.id WHERE r.status='finished' ORDER BY r.finished_ms DESC,r.id LIMIT 1");
  const proofSpins=proof?await runtime.many('SELECT sector_index FROM dream_spins WHERE round_id=? ORDER BY id',[proof.id]):[];
  const lastProof=proof?{roundId:proof.id,finished:Number(proof.finished_ms),hash:proof.commitment,seed:proof.seed,weights:proof.odds_json?JSON.parse(proof.odds_json):null,spins:proofSpins.map(x=>Number(x.sector_index))}:null;
  const history=await runtime.many('SELECT id,sector_index,multiplier FROM dream_spins WHERE finished_ms<=? ORDER BY id DESC LIMIT 30',[now()]);
   return {lastProof,history};
  })();
  const entry={key,time:now(),value};publicRead=entry;
  try{return await value;}catch(error){if(publicRead===entry)publicRead=null;throw error;}
 }
 async function getDreamState(playerId){
 const snapshotTime=now();
 const result=await runTransaction(async()=>{
  const s=await runtime.one('SELECT * FROM dream_state WHERE id=1');
  if(!s.round_id)return null;
  const secretPublic=await runtime.one('SELECT round_id AS roundId,commitment AS hash FROM dream_randomness WHERE round_id=?',[s.round_id]);
  if(s.phase==='WAITING'&&!secretPublic)return null;
  if(secretPublic&&s.phase==='WAITING')secretPublic.algorithm='HMAC-SHA256-v1';
  const {lastProof,history}=await publicState(s);
  const wallet=await runtime.one("SELECT balance FROM wallets WHERE player_id=? AND asset='PF' AND bucket='main'",[String(playerId)]);
  if(!wallet)fail('PLAYER_MISSING');
  const bets=await runtime.many('SELECT sector,amount,settled,payout,burned FROM dream_bets WHERE round_id=? AND player_id=? ORDER BY id',[s.round_id,String(playerId)]);
  const lastBets=await runtime.many('SELECT payout,burned,amount,round_id FROM dream_bets WHERE player_id=? AND round_id=(SELECT round_id FROM dream_bets WHERE player_id=? AND settled=1 ORDER BY id DESC LIMIT 1) AND settled=1',[String(playerId),String(playerId)]);
  const resultRound=lastBets.length?await runtime.one('SELECT finished_ms FROM dream_rounds WHERE id=?',[lastBets[0].round_id]):null;
  const lastResult=lastBets.length?{roundId:lastBets[0].round_id,stake:String(lastBets.reduce((n,b)=>n+BigInt(b.amount),0n)),payout:String(lastBets.reduce((n,b)=>n+BigInt(b.payout||0),0n)),finished:Number(resultRound?.finished_ms||0)}:null;
  const config=await getDreamOdds(),round=await runtime.one('SELECT odds_json FROM dream_rounds WHERE id=?',[s.round_id]);
  const testOdds=s.phase==='WAITING'?config.enabled:!!round?.odds_json;
  const repeatSource=bets.length||!['WAITING','BETTING'].includes(s.phase)?[]:await previousRoundBets(String(playerId));
  const repeatCost=String(repeatSource.reduce((total,bet)=>total+BigInt(bet.amount),0n));
  return {lastResult,fairness:secretPublic,lastProof,testOdds,lastBets,repeatCost,snapshotAt:snapshotTime,serverNow:now(),roundId:s.round_id,phase:s.phase,deadline:Number(s.deadline_ms),multiplier:s.multiplier,spinId:String(s.spin_id),sectorIndex:s.sector_index,fromAngle:s.from_angle,toAngle:s.to_angle,balance:String(wallet.balance),bets,history:history.map(h=>({id:String(h.id),index:h.sector_index,value:SECTORS[h.sector_index],multiplier:String(h.multiplier||1)})),sectors:SECTORS};
 });
 if(result)return result;
 // Only initialization writes lock the singleton; normal polling is a snapshot read.
 await runTransaction(async()=>{let s=await state();if(!s.round_id){await runtime.execute('UPDATE dream_state SET round_id=? WHERE id=1',[randomUUID()]);s=await state();}await ensureCommitment(s.round_id);});
 return getDreamState(playerId);
 }
 async function getWalletLimits(){const s=await runtime.one('SELECT * FROM wallet_limit_settings WHERE id=1');return {version:String(s.version),limits:JSON.parse(s.limits_json)};}
 async function saveWalletLimits(actor,{version,limits}){
  if(!canManageEconomy(actor, mainAdmin))fail('FORBIDDEN');
  if(!Array.isArray(limits)||limits.length!==4||!limits.every(x=>typeof x==='string'&&/^[1-9]\d{0,17}$/.test(x)))fail('LIMITS_INVALID');
  return runTransaction(async()=>{
   const s=await runtime.one('SELECT version FROM wallet_limit_settings WHERE id=1 FOR UPDATE');if(String(s.version)!==version)fail('SETTINGS_CHANGED');
   await runtime.execute('UPDATE wallet_limit_settings SET limits_json=?,version=version+1,actor_id=?,updated_ms=? WHERE id=1',[JSON.stringify(limits),actor,now()]);
   await runtime.execute("INSERT INTO finance_log(ts,type,actor_user_id,action,payload,success) VALUES (?,'wallet_limits',?,'wallet_limits',?,1)",[now(),actor,JSON.stringify({before:version,limits})]);
   return getWalletLimits();
  });
 }
 async function getDreamBets(playerId,{filter='all',before=null}={}){
  if(!['current','all','mine','wins'].includes(filter)||before!==null&&(typeof before!=='string'||!/^\d{1,19}$/.test(before)))fail('DREAM_INVALID');
  const viewer=await runtime.one('SELECT registered,archived_at_ms FROM players WHERE telegram_id=?',[String(playerId)]);if(!viewer||!viewer.registered||viewer.archived_at_ms!=null)fail('PLAYER_MISSING');
  const where=[],args=[];
  if(filter==='current')where.push("b.round_id=(SELECT round_id FROM dream_state WHERE id=1) AND r.status='active'");
  if(filter==='mine'){where.push('b.player_id=?');args.push(String(playerId));}
  if(filter==='wins'){where.push('b.player_id=? AND b.settled=1 AND b.sector=r.result_sector');args.push(String(playerId));}
  if(before!==null){where.push('b.id<?');args.push(before);}
  const rows=await runtime.many('SELECT b.id,b.player_id,b.round_id,b.sector,b.amount,b.settled,b.payout,b.burned,r.result_sector,r.started_ms,p.display_name,p.numeric_id FROM dream_bets b JOIN dream_rounds r ON r.id=b.round_id LEFT JOIN players p ON p.telegram_id=b.player_id'+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY b.id DESC LIMIT 31',args);
  const roundIds=[...new Set(rows.slice(0,30).map(b=>b.round_id))],bonuses=new Map();
  if(roundIds.length){const spins=await runtime.many('SELECT round_id,sector_index FROM dream_spins WHERE round_id IN ('+roundIds.map(()=>'?').join(',')+') AND sector_index IN (?,?) AND finished_ms<=? ORDER BY id',[...roundIds,SECTORS.indexOf('m2'),SECTORS.indexOf('m7'),now()]);for(const spin of spins){if(!bonuses.has(spin.round_id))bonuses.set(spin.round_id,[]);bonuses.get(spin.round_id).push(Number(SECTORS[spin.sector_index].slice(1)));}}
  return {next:rows.length>30?String(rows[29].id):null,items:rows.slice(0,30).map(b=>({id:String(b.id),mine:String(b.player_id)===String(playerId),name:b.display_name||'Игрок',playerRef:b.numeric_id==null?'deleted:'+b.id:String(b.numeric_id),roundId:b.round_id,bonuses:bonuses.get(b.round_id)||[],multiplier:String((bonuses.get(b.round_id)||[]).reduce((n,v)=>n*BigInt(v),1n)),sector:b.sector,amount:String(b.amount),payout:String(b.payout||0),burned:String(b.burned||0),net:String(BigInt(b.payout||0)-BigInt(b.amount)),status:!b.settled?'accepted':Number(b.sector)===Number(b.result_sector)?'won':'lost',started:Number(b.started_ms)}))};
 }
 async function getDreamOdds(lock=false){const row=await runtime.one('SELECT * FROM dream_odds_settings WHERE id=1'+(lock?' FOR UPDATE':''));return {version:String(row.version),enabled:!!Number(row.enabled),weights:JSON.parse(row.weights_json)};}
 async function saveDreamOdds(actor,{version,enabled,weights}){
  if(!canManageEconomy(actor, mainAdmin))fail('FORBIDDEN');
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
 async function requireViewer(actor){const p=await runtime.one('SELECT registered,archived_at_ms FROM players WHERE telegram_id=?',[String(actor)]);if(!p?.registered||p.archived_at_ms!=null)fail('PLAYER_MISSING');}
 function validHistoryId(id){if(typeof id!=='string'||!/^\d{1,19}$/.test(id))fail('DREAM_INVALID');}
 async function getDreamBetAvatarPlayer(actor,id){validHistoryId(id);await requireViewer(actor);const b=await runtime.one('SELECT p.telegram_id FROM dream_bets b JOIN players p ON p.telegram_id=b.player_id WHERE b.id=? AND p.archived_at_ms IS NULL AND p.registered=1',[id]);return b?String(b.telegram_id):null;}
 async function getDreamSpinProof(actor,id){
  validHistoryId(id);await requireViewer(actor);
  const row=await runtime.one("SELECT s.round_id,r.status,r.odds_json,r.finished_ms,d.commitment,d.seed FROM dream_spins s JOIN dream_rounds r ON r.id=s.round_id LEFT JOIN dream_randomness d ON d.round_id=r.id WHERE s.id=? AND s.finished_ms<=?",[id,now()]);
  if(!row)fail('DREAM_NOT_FOUND');
  const complete=row.status==='finished';
  const result={roundId:row.round_id,hash:row.commitment||null,complete,finished:complete?Number(row.finished_ms):null};
  if(complete){result.seed=row.seed||null;result.weights=row.odds_json?JSON.parse(row.odds_json):null;result.spins=(await runtime.many('SELECT sector_index FROM dream_spins WHERE round_id=? ORDER BY id',[row.round_id])).map(s=>Number(s.sector_index));}
  return result;
 }
 return {getDreamBetAvatarPlayer,getDreamSpinProof,getDreamBets,getDreamOdds,saveDreamOdds,advanceDream:advance,placeDreamBet,getDreamState,getWalletLimits,saveWalletLimits};
}
module.exports={pickDreamSector,ODDS_VALUES,createDreamCatcher,SECTORS,SPIN_MS,BONUS_MS};
