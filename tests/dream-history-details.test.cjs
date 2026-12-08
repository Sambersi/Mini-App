const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto'),{commitment,dreamRandom}=require('../src/services/dreamFairness'),{pickDreamSector,SECTORS,createDreamCatcher}=require('../src/services/dreamCatcher');
test('browser reproduces standard and weighted round proofs, rejecting altered hash and results',async()=>{
 const window={};vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/play/dream-history-details.js','utf8'),{window,crypto:webcrypto,TextEncoder,Uint8Array,DataView});
 const verify=window.DreamHistoryDetails.verify,seed='12'.repeat(32);
 for(const weights of [null,[4259,2778,1296,741,370,185,185,186]]){
  const proof={seed,hash:commitment(seed),weights,spins:Array.from({length:6},(_,n)=>pickDreamSector(weights,dreamRandom(seed,n)))};
  assert.equal((await verify(proof,SECTORS)).hashMatches,true);assert.equal((await verify(proof,SECTORS)).spinsMatch,true);
  assert.equal((await verify({...proof,hash:'0'.repeat(64)},SECTORS)).hashMatches,false);
  assert.equal((await verify({...proof,spins:proof.spins.map(i=>(i+1)%54)},SECTORS)).spinsMatch,false);
 }
 await assert.rejects(verify({seed:null,spins:[]},SECTORS));
});
test('proof reader releases seed only for finished rounds and verifies viewer before avatar lookup',async()=>{
 let registered=1,status='active',writes=0,lookups=0;
 const runtime={async one(sql){if(sql.includes('FROM players'))return {registered,archived_at_ms:null};if(sql.includes('JOIN players')){lookups++;return {telegram_id:'123'};}return {round_id:'round',status,commitment:'hash',seed:'secret',odds_json:null,finished_ms:123};},async many(){return [{sector_index:2}]},async execute(){writes++;}};
 const api=createDreamCatcher(runtime,{runTransaction:work=>work(),now:()=>1000});
 const active=await api.getDreamSpinProof('viewer','1');assert.equal(active.complete,false);assert.equal('seed'in active,false);assert.equal('weights'in active,false);
 status='finished';assert.equal((await api.getDreamSpinProof('viewer','1')).seed,'secret');
 assert.equal(await api.getDreamBetAvatarPlayer('viewer','1'),'123');
 registered=0;await assert.rejects(api.getDreamBetAvatarPlayer('viewer','1'),{code:'PLAYER_MISSING'});assert.equal(lookups,1);
 await assert.rejects(api.getDreamSpinProof('viewer','bad'),{code:'DREAM_INVALID'});assert.equal(writes,0);
});
