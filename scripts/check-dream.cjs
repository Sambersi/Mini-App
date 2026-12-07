'use strict';
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
async function checkDream(runtime,sql){
 const [[db]]=await sql.query('SELECT DATABASE() AS name');assert.match(db.name,/checks$/);
 const api=require('../src/db/api').createMysqlApi(runtime);
 for(const id of ['99001','99002']){await api.createUserOrUpdate({id,first_name:'Synthetic'});await sql.execute('UPDATE players SET registered=1 WHERE telegram_id=?',[id]);await sql.execute("UPDATE wallets SET balance=1000000 WHERE player_id=? AND asset='PF' AND bucket='main'",[id]);}
 let time=100000,draws=[];
 const {createDreamCatcher,SECTORS}=require('../src/services/dreamCatcher');
 const runTransaction=work=>runtime.transaction(()=>work(runtime.currentExecutor()));
 const create=()=>createDreamCatcher(runtime,{runTransaction,now:()=>time,draw:()=>{assert.ok(draws.length);return draws.shift();},mainAdmin:'99001'});
 let svc=create(),count=0;
 const state=()=>svc.getDreamState('99001');
 const bet=async(id,sector,amount='1000',extra={})=>svc.placeDreamBet(id,{roundId:(await state()).roundId,sector,amount,attempt:randomUUID(),...extra});
 const finish=async(value)=>{draws.push(SECTORS.indexOf(value));time+=15000;await svc.advanceDream();assert.equal((await state()).phase,'SPINNING');time+=8000;await svc.advanceDream();if(typeof value==='number'){assert.equal((await state()).phase,'SETTLEMENT');await svc.advanceDream();}else assert.equal((await state()).phase,'MULTIPLIER');};
 assert.equal(SECTORS.length,54);for(const [v,n] of [[1,23],[2,15],[5,7],[10,4],[20,2],[40,1],['m2',1],['m7',1]])assert.equal(SECTORS.filter(x=>x===v).length,n);count++;
 const concurrent=await Promise.all([state(),state()]);assert.equal(concurrent[0].fairness.hash,concurrent[1].fairness.hash);count++;
 assert.equal((await state()).phase,'WAITING');time+=10000;await svc.advanceDream();assert.equal((await state()).phase,'WAITING');count++;
 const r=(await state()).roundId,request={roundId:r,sector:5,amount:'1000',attempt:randomUUID()};
 await Promise.all([svc.placeDreamBet('99001',request),svc.placeDreamBet('99001',request),bet('99002',2)]);
 assert.equal((await state()).bets.length,1);const deadline=(await state()).deadline;await bet('99001',2);assert.equal((await state()).deadline,deadline);count++;
 await assert.rejects(svc.placeDreamBet('99001',{...request,amount:'2000'}),{code:'OPERATION_KEY_CONFLICT'});count++;
 await assert.rejects(bet('99001',1,'99'),{code:'DREAM_INVALID'});await assert.rejects(bet('99001',1,'500001'),{code:'DREAM_INVALID'});count++;
 time=deadline;await assert.rejects(bet('99001',1),{code:'DREAM_CLOSED'});count++;
 await finish(5);assert.equal((await state()).balance,'1004000');await svc.advanceDream();assert.equal((await state()).balance,'1004000');count++;
 const personal=(await state()).lastResult;assert.equal(personal.roundId,r);assert.equal(personal.stake,'2000');assert.equal(personal.payout,'6000');assert.ok(personal.finished>0);count++;
 for(const value of [1,2,5,10,20,40]){const before=BigInt((await state()).balance);await bet('99001',value,'100');await finish(value);assert.equal(BigInt((await state()).balance),before+100n*BigInt(value));count++;}
 await bet('99001',5);await finish('m7');assert.equal((await state()).multiplier,'7');assert.deepEqual((await svc.getDreamBets('99001',{filter:'current'})).items[0].bonuses,[7]);await assert.rejects(bet('99002',1),{code:'DREAM_CLOSED'});count++;
 for(const value of ['m2','m7',5]){const revealed=(await svc.getDreamBets('99001',{filter:'current'})).items[0].bonuses;time+=3500;draws.push(SECTORS.indexOf(value));svc=create();await svc.advanceDream();const spinning=await state();assert.equal(spinning.phase,'SPINNING');svc=create();assert.equal((await state()).sectorIndex,spinning.sectorIndex);time+=8000;await svc.advanceDream();count++;}
 assert.equal((await state()).multiplier,'98');const bonusHistory=await svc.getDreamBets('99001',{filter:'mine'});assert.deepEqual(bonusHistory.items[0].bonuses,[7,2,7]);assert.equal(bonusHistory.items[0].multiplier,'98');await svc.advanceDream();assert.equal((await state()).phase,'WAITING');count++;
 const settings=await svc.getWalletLimits();await svc.saveWalletLimits('99001',{version:settings.version,limits:['1000000','1000000','1000000','1000000']});
 await assert.rejects(svc.saveWalletLimits('99001',{version:settings.version,limits:settings.limits}),{code:'SETTINGS_CHANGED'});count++;
 await sql.execute("UPDATE wallets SET balance=999950 WHERE player_id='99001' AND asset='PF' AND bucket='main'");
 assert.equal((await api.updateMainBalance('99001',1000,randomUUID())),true);assert.equal((await state()).balance,'1000000');count++;
 await sql.execute("UPDATE wallets SET balance=999950 WHERE player_id='99001' AND asset='PF' AND bucket='main'");await bet('99001',40,'100');await finish(40);const final=await state();assert.equal(final.balance,'1000000');assert.equal(final.lastBets[0].payout,'150');assert.equal(final.lastBets[0].burned,'3950');count++;
 assert.equal(final.lastResult.stake,'100');assert.equal(final.lastResult.payout,'150');count++;
 await bet('99001',1,'100');await finish(2);const lost=await state();assert.equal(lost.lastResult.stake,'100');assert.equal(lost.lastResult.payout,'0');count++;
 const before=(await state()).balance;await assert.rejects(runtime.transaction(async()=>{await bet('99001',1);throw Error('ROLLBACK');}));assert.equal((await state()).balance,before);count++;
 await svc.saveWalletLimits('99001',{version:(await svc.getWalletLimits()).version,limits:settings.limits});

 const express=require('express'),{createHmac}=require('node:crypto'),app=express(),token='dream-isolated-token';
 app.use(express.json());app.use('/api',require('../src/api/telegramAuth').telegramAuth({botToken:token}));app.use('/api/v2/dream',require('../app/backend/dreamRoutes')({...svc}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const signed=id=>{const d=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:Number(id)})});const chain=[...d].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n');d.set('hash',createHmac('sha256',createHmac('sha256','WebAppData').update(token).digest()).update(chain).digest('hex'));return 'tma '+d;};
 const url='http://127.0.0.1:'+server.address().port+'/api/v2/dream';
 try{
  assert.equal((await fetch(url+'/state')).status,401);
  assert.equal((await fetch(url+'/state',{headers:{Authorization:signed('99001')+'tampered'}})).status,401);
  const snapshot=await (await fetch(url+'/state',{headers:{Authorization:signed('99001')}})).json();assert.equal(snapshot.balance,(await state()).balance);
  const response=await fetch(url+'/bets',{method:'POST',headers:{Authorization:signed('99001'),'Content-Type':'application/json'},body:JSON.stringify({roundId:snapshot.roundId,sector:1,amount:'100',attempt:randomUUID(),userId:'99002'})});assert.equal(response.status,200);
  assert.equal((await svc.getDreamState('99002')).bets.length,0);assert.equal((await state()).bets.length,1);
  const missing=await fetch(url+'/bets',{method:'POST',headers:{Authorization:signed('99009'),'Content-Type':'application/json'},body:JSON.stringify({roundId:snapshot.roundId,sector:1,amount:'100',attempt:randomUUID()})});assert.equal(missing.status,404);assert.equal((await missing.json()).error,'PLAYER_MISSING');count++;
  await finish(1);count+=4;
 }finally{await new Promise(r=>server.close(r));}

 const initial=await svc.getDreamOdds();assert.equal(initial.enabled,false);
 await assert.rejects(svc.saveDreamOdds('99002',{...initial,enabled:true}),{code:'FORBIDDEN'});
 await assert.rejects(svc.saveDreamOdds('99001',{...initial,weights:[0,0,0,0,0,0,0,10000]}),{code:'DREAM_ODDS_INVALID'});
 await assert.rejects(svc.saveDreamOdds('99001',{...initial,weights:[1,2,3]}),{code:'DREAM_ODDS_INVALID'});
 const custom=await svc.saveDreamOdds('99001',{...initial,enabled:true,weights:[10000,0,0,0,0,0,0,0]});
 await assert.rejects(svc.saveDreamOdds('99001',initial),{code:'SETTINGS_CHANGED'});
 await bet('99001',1,'100');const roundId=(await state()).roundId;
 assert.equal((await state()).testOdds,true);
 await svc.saveDreamOdds('99001',{...custom,enabled:false});
 svc=create();assert.equal((await state()).testOdds,true);
 const [[frozen]]=await sql.execute('SELECT odds_json,odds_version FROM dream_rounds WHERE id=?',[roundId]);assert.deepEqual(JSON.parse(frozen.odds_json),[10000,0,0,0,0,0,0,0]);assert.equal(String(frozen.odds_version),custom.version);
 await finish(1);await bet('99001',1,'100');assert.equal((await state()).testOdds,false);await finish(1);
 count+=9;
 const feed=await svc.getDreamBets('99001',{filter:'mine'});assert.ok(feed.items.length);assert.ok(feed.items.every(b=>b.mine));assert.ok(feed.items.every(b=>!Object.hasOwn(b,'player_id')));assert.ok(feed.items.some(b=>b.status==='won'));const wins=await svc.getDreamBets('99002',{filter:'wins'});assert.ok(wins.items.every(b=>b.status==='won'&&b.mine));assert.equal(wins.items.length,0);const ownWins=await svc.getDreamBets('99001',{filter:'wins'});assert.ok(ownWins.items.length>0);assert.ok(ownWins.items.every(b=>b.mine&&b.status==='won'));await assert.rejects(svc.getDreamBets('99001',{filter:'invalid'}),{code:'DREAM_INVALID'});count+=3;
 assert.deepEqual((await svc.getDreamBets('99001',{filter:'current'})).items,[]);count++;
 await bet('99001',1,'100');await bet('99002',2,'100');const activeId=(await state()).roundId;
 const activeFeed=await svc.getDreamBets('99001',{filter:'current'});assert.equal(activeFeed.items.length,2);assert.ok(activeFeed.items.every(b=>b.roundId===activeId&&b.status==='accepted'));assert.ok(activeFeed.items.some(b=>!b.mine));count++;
 await finish('m2');assert.equal((await svc.getDreamBets('99001',{filter:'current'})).items.length,2);time+=3500;await finish(1);
 assert.deepEqual((await svc.getDreamBets('99001',{filter:'current'})).items,[]);
 const history=await svc.getDreamBets('99001',{filter:'all'});assert.ok(history.items.some(b=>b.roundId===activeId&&b.mine));assert.ok(history.items.some(b=>b.roundId===activeId&&!b.mine));count++;
 const oddsBefore=await svc.getDreamOdds();const fixed=await svc.saveDreamOdds('99001',{...oddsBefore,enabled:true,weights:[10000,0,0,0,0,0,0,0]});
 await bet('99001',1,'100');const proofBefore=await state();assert.match(proofBefore.fairness.hash,/^[a-f0-9]{64}$/);assert.equal(proofBefore.fairness.seed,undefined);
 const real=createDreamCatcher(runtime,{runTransaction,now:()=>time,mainAdmin:'99001'});time+=15000;await real.advanceDream();const spun=await real.getDreamState('99001');time+=8000;await real.advanceDream();await real.advanceDream();const proof=(await real.getDreamState('99001')).lastProof;
 const {commitment,dreamRandom}=require('../src/services/dreamFairness');assert.equal(commitment(proof.seed),proofBefore.fairness.hash);assert.equal(require('../src/services/dreamCatcher').pickDreamSector(proof.weights,dreamRandom(proof.seed,0)),spun.sectorIndex);assert.equal(proof.spins[0],spun.sectorIndex);await svc.saveDreamOdds('99001',{...fixed,enabled:false,weights:oddsBefore.weights});count+=3;
 console.log('DREAM_MARIADB',count,'checks passed');
}
module.exports={checkDream};
