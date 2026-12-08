'use strict';
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const {lockWallet,saveWallet}=require('../repositories/wallets');
const {mainLimit}=require('./financePolicy');
const fair=require('./crashFairness');
const fail=code=>{throw Object.assign(new Error(code),{code});};
function createCrash(runtime,{runTransaction,now=Date.now,seedSource=()=>randomBytes(32).toString('hex')}){
 async function viewer(id,ban=false){const p=await runtime.one('SELECT registered,archived_at_ms FROM players WHERE telegram_id=?',[id]);if(!p?.registered||p.archived_at_ms!=null)fail('PLAYER_MISSING');if(ban){const b=await runtime.one('SELECT banned_until FROM player_bans WHERE player_id=?',[id]);if(b&&(!Number(b.banned_until)||now()/1000<=Number(b.banned_until)))fail('PLAYER_BANNED');}}
 async function log(id,amount,key,type,round){await runtime.execute('INSERT INTO finance_log(ts,type,actor_user_id,amount,currency,ref,action,payload,success,operation_key,entity_type,entity_id) VALUES (?,?,?,?,?,?,?,?,1,?,?,?)',[now(),type,id,String(amount),'PF',round,type,'{}',key,'crash_round',round]);}
 async function settle(c,b,status,cents){
  const wallet={playerId:String(b.player_id),asset:'PF',bucket:'main'},before=await lockWallet(c,wallet,{allowArchived:true});
  const full=status==='cancelled'?BigInt(b.amount):BigInt(b.amount)*BigInt(cents)/100n;
  const card=await runtime.one('SELECT account_level FROM player_cards WHERE player_id=?',[b.player_id]);
  const limits=await runtime.one('SELECT limits_json FROM wallet_limit_settings WHERE id=1');
  const level=Number(card?.account_level||1),cap=limits?BigInt(JSON.parse(limits.limits_json)[level>=20?3:level>=15?2:level>=10?1:0]):mainLimit(level);
  const room=cap>before?cap-before:0n,credit=status==='cancelled'?full:full<room?full:room,key='crash_'+status+':'+b.id;
  await saveWallet(c,wallet,before+credit,credit,key,'crash_'+status);
  await runtime.execute('UPDATE crash_bets SET status=?,cash_cents=?,payout=?,burned=? WHERE id=?',[status,cents,String(credit),String(full-credit),b.id]);
  await log(b.player_id,credit,key,'crash_'+status,b.round_id);
 }
 async function advanceLocked(c){
  const s=await runtime.one('SELECT round_id FROM crash_state WHERE id=1 FOR UPDATE');
  let r=s.round_id?await runtime.one('SELECT * FROM crash_rounds WHERE id=?',[s.round_id]):null;
  if(r){
   if(r.status==='waiting')return r;
   const at=now(),ended=at>=Number(r.crash_ms);
   const bets=await runtime.many("SELECT * FROM crash_bets WHERE round_id=? AND status='active' ORDER BY player_id,id FOR UPDATE",[r.id]);
   for(const b of bets){const auto=Number(b.auto_cents);if(auto&&auto<Number(r.crash_cents)&&at>=Number(r.start_ms)+8000*Math.log2(auto/100))await settle(c,b,'won',auto);else if(ended)await settle(c,b,Number(r.crash_cents)===100000?'won':'lost',Number(r.crash_cents)===100000?100000:0);}
   if(ended&&r.status!=='finished'){await runtime.execute("UPDATE crash_rounds SET status='finished' WHERE id=?",[r.id]);r.status='finished';}
   if(!ended||at<Number(r.crash_ms)+4000)return r;
  }
  const seed=seedSource(),id=randomUUID(),start=0,cents=fair.result(seed),end=0;
  await runtime.execute("INSERT INTO crash_rounds(id,seed,commitment,start_ms,crash_ms,crash_cents,status) VALUES (?,?,?,?,?,?,'waiting')",[id,seed,fair.commitment(seed),start,end,cents]);
  await runtime.execute('UPDATE crash_state SET round_id=? WHERE id=1',[id]);
  return {id,seed,commitment:fair.commitment(seed),start_ms:start,crash_ms:end,crash_cents:cents,status:'waiting'};
 }
 const advanceCrash=()=>runTransaction(advanceLocked);
 async function mutation(id,body,action){
  id=String(id);const {roundId,hand,attempt}=body;
  if(!['left','right'].includes(hand)||typeof roundId!=='string'||!/^[-a-f0-9]{36}$/.test(roundId)||typeof attempt!=='string'||!/^[-a-f0-9]{36}$/.test(attempt))fail('CRASH_INVALID');
  if(action==='bet'&&(typeof body.amount!=='string'||!/^\d{1,18}$/.test(body.amount)||BigInt(body.amount)<1n||body.autoCents!=null&&(!Number.isInteger(body.autoCents)||body.autoCents<101||body.autoCents>100000)))fail('CRASH_INVALID');
  return runTransaction(async c=>{
   const r=await advanceLocked(c),key='crash_request:'+id+':'+attempt,hash=createHash('sha256').update(JSON.stringify([action,roundId,hand,body.amount??null,body.autoCents??null])).digest('hex');
   await runtime.execute('INSERT INTO wallet_operations(operation_key,request_hash) VALUES (?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)',[key,hash]);
   const receipt=await runtime.one('SELECT request_hash,result_json FROM wallet_operations WHERE operation_key=? FOR UPDATE',[key]);
   if(receipt.request_hash!==hash)fail('OPERATION_KEY_CONFLICT');if(receipt.result_json)return JSON.parse(receipt.result_json);
   await viewer(id,action==='bet');if(r.id!==roundId)fail('CRASH_CLOSED');
   const b=await runtime.one('SELECT * FROM crash_bets WHERE round_id=? AND player_id=? AND hand=? AND status<>\'cancelled\' FOR UPDATE',[roundId,id,hand]);
   if(action==='bet'){
    if(r.status!=='waiting'&&now()>=Number(r.start_ms)||b)fail('CRASH_CLOSED');
    const wallet={playerId:id,asset:'PF',bucket:'main'},before=await lockWallet(c,wallet),amount=BigInt(body.amount);
    if(before<amount)fail('INSUFFICIENT_FUNDS');
    if(r.status==='waiting'){const start=now()+5000,end=Math.ceil(start+8000*Math.log2(Number(r.crash_cents)/100));await runtime.execute("UPDATE crash_rounds SET start_ms=?,crash_ms=?,status='active' WHERE id=?",[start,end,r.id]);}
    await saveWallet(c,wallet,before-amount,-amount,key,'crash_bet');
    await runtime.execute('INSERT INTO crash_bets(round_id,player_id,hand,amount,auto_cents) VALUES (?,?,?,?,?)',[roundId,id,hand,body.amount,body.autoCents??null]);await log(id,amount,key,'crash_bet',roundId);
   }else{
    if(!b||b.status!=='active')fail('CRASH_CLOSED');
    if(action==='cancel'){if(now()>=Number(r.start_ms))fail('CRASH_CLOSED');await settle(c,b,'cancelled',0);}
    else {const at=now();if(at<Number(r.start_ms)||at>=Number(r.crash_ms))fail('CRASH_CLOSED');await settle(c,b,'won',fair.multiplier(at-Number(r.start_ms)));}
   }
   const result={ok:true,roundId,hand};await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?',[JSON.stringify(result),key]);return result;
  });
 }
 async function getCrashState(id){id=String(id);await viewer(id);return runTransaction(async c=>{
  const r=await advanceLocked(c),t=now(),finished=r.status==='finished',phase=r.status==='waiting'?'WAITING':t<Number(r.start_ms)?'BETTING':finished?'RESULT':'FLYING';
  const wallet=await runtime.one("SELECT balance FROM wallets WHERE player_id=? AND asset='PF' AND bucket='main'",[id]);
  const bets=await runtime.many('SELECT hand,amount,auto_cents AS autoCents,status,cash_cents AS cashCents,payout,burned FROM crash_bets WHERE round_id=? AND player_id=? AND status<>\'cancelled\'',[r.id,id]);
  const history=await runtime.many("SELECT id,crash_cents AS cents FROM crash_rounds WHERE status='finished' ORDER BY start_ms DESC LIMIT 30");
  return {roundId:r.id,serverNow:t,start:Number(r.start_ms),phase,deadline:phase==='BETTING'?Number(r.start_ms):finished?Number(r.crash_ms)+4000:null,cents:phase==='WAITING'?100:finished?Number(r.crash_cents):fair.multiplier(t-Number(r.start_ms)),commitment:r.commitment,balance:String(wallet?.balance||0),bets,history};
 });}
 async function getCrashBets(id,{filter='current',before=null}={}){await viewer(String(id));if(!['current','mine','wins','all'].includes(filter)||before!==null&&!/^\d{1,19}$/.test(before))fail('CRASH_INVALID');const where=[],args=[];if(filter==='current')where.push('b.round_id=(SELECT round_id FROM crash_state WHERE id=1)');if(['mine','wins'].includes(filter)){where.push('b.player_id=?');args.push(String(id));}if(filter==='wins')where.push("b.status='won'");if(before){where.push('b.id<?');args.push(before);}const rows=await runtime.many("SELECT b.id,b.round_id AS roundId,b.hand,b.amount,b.status,b.cash_cents AS cashCents,b.payout,b.burned,p.display_name AS name,p.numeric_id AS playerRef,r.start_ms AS started,CASE WHEN r.status='finished' THEN r.crash_cents ELSE NULL END AS roundCents FROM crash_bets b JOIN crash_rounds r ON r.id=b.round_id LEFT JOIN players p ON p.telegram_id=b.player_id"+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY b.id DESC LIMIT 31',args);return {items:rows.slice(0,30),next:rows.length>30?String(rows[29].id):null};}
 async function getCrashProof(id,round){await viewer(String(id));if(typeof round!=='string'||!/^[-a-f0-9]{36}$/.test(round))fail('CRASH_INVALID');const r=await runtime.one('SELECT * FROM crash_rounds WHERE id=?',[round]);if(!r)fail('CRASH_NOT_FOUND');const done=r.status==='finished';return {roundId:r.id,algorithm:'SHA256-52-crash-v1',commitment:r.commitment,...done?{seed:r.seed,cents:Number(r.crash_cents)}:{}};}
 async function getCrashBetAvatarPlayer(id,bet){await viewer(String(id));if(typeof bet!=='string'||!/^\d{1,19}$/.test(bet))fail('CRASH_INVALID');const p=await runtime.one('SELECT p.telegram_id FROM crash_bets b JOIN players p ON p.telegram_id=b.player_id WHERE b.id=? AND p.registered=1 AND p.archived_at_ms IS NULL',[bet]);return p?String(p.telegram_id):null;}
 return {getCrashBetAvatarPlayer,advanceCrash,getCrashState,getCrashBets,getCrashProof,placeCrashBet:(id,b)=>mutation(id,b,'bet'),cancelCrashBet:(id,b)=>mutation(id,b,'cancel'),cashoutCrashBet:(id,b)=>mutation(id,b,'cashout')};
}
module.exports={createCrash};
