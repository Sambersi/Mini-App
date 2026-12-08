'use strict';
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),fair=require('../src/services/crashFairness');
async function checkCrash(runtime,sql){
 const [[db]]=await sql.query('SELECT DATABASE() AS name');assert.match(db.name,/checks$/);
 const api=require('../src/db/api').createMysqlApi(runtime);
 for(const id of ['98001','98002']){await api.createUserOrUpdate({id,first_name:'Crash fixture'});await sql.execute('UPDATE players SET registered=1 WHERE telegram_id=?',[id]);await sql.execute("UPDATE wallets SET balance=1000000 WHERE player_id=? AND asset='PF' AND bucket='main'",[id]);}
 let time=100000,seed='';for(let i=0;;i++){seed=String(i).padStart(64,'0');if(fair.result(seed)>300)break;}
 const create=()=>require('../src/services/crash').createCrash(runtime,{now:()=>time,seedSource:()=>seed,runTransaction:work=>runtime.transaction(()=>work(runtime.currentExecutor()))});let svc=create();
 const state=()=>svc.getCrashState('98001'),request=(r,h,extra={})=>({roundId:r,hand:h,attempt:randomUUID(),amount:'1000',...extra});
 let s=await state();assert.equal(s.phase,'WAITING');const waitingRound=s.roundId;time+=60000;await svc.advanceCrash();s=await state();assert.equal(s.phase,'WAITING');assert.equal(s.roundId,waitingRound);assert.equal(s.start,0);assert.equal('seed' in s,false);
 const left=request(s.roundId,'left',{autoCents:200}),right=request(s.roundId,'right');
 await assert.rejects(svc.placeCrashBet('98001',request(s.roundId,'left',{amount:'1000001'})),{code:'INSUFFICIENT_FUNDS'});assert.equal((await state()).phase,'WAITING');
 await Promise.all([svc.placeCrashBet('98001',left),svc.placeCrashBet('98001',left),svc.placeCrashBet('98001',right)]);
 s=await state();assert.equal(s.phase,'BETTING');assert.equal(s.start,time+5000);assert.equal(s.bets.length,2);assert.equal((await state()).balance,'998000');
 await assert.rejects(svc.placeCrashBet('98001',{...left,amount:'2000'}),{code:'OPERATION_KEY_CONFLICT'});
 await assert.rejects(svc.placeCrashBet('98001',request(s.roundId,'left')),{code:'CRASH_CLOSED'});
 await assert.rejects(svc.placeCrashBet('98002',request(s.roundId,'left',{amount:'1000001'})),{code:'INSUFFICIENT_FUNDS'});
 const cancel=request(s.roundId,'left');await svc.placeCrashBet('98002',cancel);await svc.cancelCrashBet('98002',{...cancel,attempt:randomUUID()});
 const [[w]]=await sql.execute("SELECT balance FROM wallets WHERE player_id='98002' AND asset='PF' AND bucket='main'");assert.equal(String(w.balance),'1000000');const rebet=request(s.roundId,'left');await Promise.all([svc.placeCrashBet('98002',rebet),svc.placeCrashBet('98002',rebet)]);await svc.cancelCrashBet('98002',{...rebet,attempt:randomUUID()});assert.equal((await svc.getCrashState('98002')).bets.length,0);
 assert.equal('seed' in await svc.getCrashProof('98001',s.roundId),false);
 const current=await svc.getCrashBets('98001',{filter:'current'});assert.ok(current.items.every(b=>b.roundCents===null));assert.equal(await svc.getCrashBetAvatarPlayer('98001',String(current.items[0].id)),'98002');assert.equal(await svc.getCrashBetAvatarPlayer('98001','99999999'),null);assert.equal((await state()).start,s.start);
 time=s.start;await assert.rejects(svc.cancelCrashBet('98001',{...right,attempt:randomUUID()}),{code:'CRASH_CLOSED'});
 await assert.rejects(svc.placeCrashBet('98002',request(s.roundId,'right')),{code:'CRASH_CLOSED'});
 time+=4000;const out={...right,attempt:randomUUID()};await Promise.all([svc.cashoutCrashBet('98001',out),svc.cashoutCrashBet('98001',out)]);
 s=await state();assert.equal(s.bets.find(b=>b.hand==='right').payout,'1410');assert.equal(s.bets.find(b=>b.hand==='left').status,'active');
 time+=4000;svc=create();await svc.advanceCrash();s=await state();assert.equal(s.bets.find(b=>b.hand==='left').payout,'2000');assert.equal(s.balance,'1001410');
 const [[r]]=await sql.execute('SELECT crash_ms FROM crash_rounds WHERE id=?',[s.roundId]);time=Number(r.crash_ms);await svc.advanceCrash();s=await state();assert.equal(s.phase,'RESULT');const proof=await svc.getCrashProof('98001',s.roundId);assert.equal(fair.commitment(proof.seed),proof.commitment);assert.equal(fair.result(proof.seed),proof.cents);
 await svc.cashoutCrashBet('98001',out);assert.equal((await state()).balance,'1001410');
 time+=4000;s=await state();assert.equal(s.phase,'WAITING');assert.notEqual(s.roundId,out.roundId);
 const lose=request(s.roundId,'left',{autoCents:fair.result(seed)});await svc.placeCrashBet('98001',lose);const [[r2]]=await sql.execute('SELECT crash_ms FROM crash_rounds WHERE id=?',[s.roundId]);time=Number(r2.crash_ms);await svc.advanceCrash();assert.equal((await state()).bets[0].status,'lost');
 assert.equal((await svc.getCrashBets('98001',{filter:'wins'})).items.length,2);
 // Immediate 1.00x and capped 1000x rounds, including offline recovery.
 for(const target of [100,100000]){for(let i=0;;i++){seed=String(i).padStart(64,'0');if(fair.result(seed)===target)break;}time+=4000;s=await state();await svc.placeCrashBet('98001',request(s.roundId,'left'));const [[r3]]=await sql.execute('SELECT crash_ms FROM crash_rounds WHERE id=?',[s.roundId]);time=Number(r3.crash_ms);svc=create();await svc.advanceCrash();assert.equal((await state()).bets[0].status,target===100?'lost':'won');}
 for(const id of ['98001','98002']){const [[w]]=await sql.execute("SELECT balance FROM wallets WHERE player_id=? AND asset='PF' AND bucket='main'",[id]);const [[e]]=await sql.execute("SELECT COALESCE(SUM(amount),0) AS total FROM wallet_entries WHERE player_id=? AND entry_type LIKE 'crash_%'",[id]);assert.equal(BigInt(w.balance),1000000n+BigInt(e.total));}
 const express=require('express'),app=express();app.use(express.json());const token='synthetic-crash-token';app.use(require('../src/api/telegramAuth').telegramAuth({botToken:token}));app.use('/api/crash',require('../app/backend/crashRoutes')(svc));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{const base='http://127.0.0.1:'+server.address().port+'/api/crash',crypto=require('node:crypto'),params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:98001})});const chain=[...params].sort().map(([k,v])=>k+'='+v).join('\n');params.set('hash',crypto.createHmac('sha256',crypto.createHmac('sha256','WebAppData').update(token).digest()).update(chain).digest('hex'));const headers={Authorization:'tma '+params};assert.equal((await fetch(base+'/state')).status,401);const response=await fetch(base+'/state',{headers});assert.equal(response.status,200);assert.equal('seed' in await response.json(),false);assert.equal((await fetch(base+'/bets?filter=mine',{headers})).status,200);assert.equal((await fetch(base+'/rounds/'+s.roundId+'/proof',{headers})).status,200);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
 console.log('CRASH_DB passed: concurrency, receipts, hands, cancellation, deadlines, auto/offline, proof, immediate crash, cap, ledger and signed HTTP');
}
module.exports={checkCrash};
