'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path'),fs=require('node:fs'),vm=require('node:vm');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('suggested stake uses five percent and the balance decade step',()=>{
 const window={};vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/play/dream-ui.js','utf8'),{window});
 for(const [balance,stake]of [['0','100'],['2000','100'],['10000','500'],['100000','5000'],['999999','45000'],['1000000','50000'],['1283643','50000'],['9999999','450000'],['10000000','500000'],['200000000','500000']])assert.equal(window.DreamUI.suggestedStake(balance),stake,balance);
 for(const [n,formatted]of [['999','999'],['1000','1к'],['1250','1.25к'],['9000','9к'],['9450','9к'],['9500','10к'],['999499','999к'],['999500','1кк'],['1000000','1кк'],['1250000','1.25кк'],['1000000000','1ккк'],['9223372036854775807','9кккккк']])assert.equal(window.DreamUI.compactStake(n),formatted);
 for(const [mult,tier]of [['1',0],['2',1],['7',1],['4',2],['14',2],['49',2],['8',3],['98',3],['343',3],['2401',3]])assert.equal(window.DreamUI.bonusTier(mult),tier);
 for(const [balance,step]of [['10000',500n],['100000',5000n],['999999',5000n],['1000000',50000n],['1283643',50000n],['10000000',500000n]])assert.equal(window.DreamUI.stakeStep(balance),step);
});
test('pocket clock follows two rounds and retains timer with missing media',{skip:!findChrome()},async()=>{
 const app=express();app.get('/',(req,res)=>res.send('<link rel="stylesheet" href="/v2/pages/play/play.css"><div class="dc-stage" style="width:320px;height:340px"><div class="dc-wheel" style="width:400px"><div class="dc-disc"></div><div class="dc-hub"><img src="/v2/img/dream-logo.png"></div></div></div><script src="/v2/pages/play/dream-character.js"></script>'));app.use('/v2',express.static(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const url='http://127.0.0.1:'+server.address().port;
 async function setup(blockedUrls=[]){const browser=await openBrowser({blockedUrls});await browser.navigate(url);await browser.waitFor('window.DreamCharacter');await browser.evaluate('window.__time=100000;Date.now=()=>window.__time;window.__spin=0;window.__character=DreamCharacter.create(document.querySelector(".dc-wheel"),()=>window.__spin)');return browser;}
 const browser=await setup();
 try{
  assert.equal(await browser.evaluate('__character.loaded'),true);
  for(let round=0;round<2;round++){
   const start=100000+round*24000;
   await browser.evaluate(`__time=${start};__character.sync({phase:"BETTING",deadline:${start+15000},serverNow:__time})`);
   await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="watch"');
   assert.equal(await browser.evaluate('document.querySelector(".dc-hub-timer").textContent'),'00:15');
   await browser.evaluate(`__time=${start+1000}`);await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="loop"');
   await browser.evaluate(`__time=${start+8000}`);await browser.waitFor('document.querySelector(".dc-hub-timer").textContent==="00:07"');
   await browser.evaluate(`__time=${start+14999}`);await browser.waitFor('document.querySelector(".dc-hub-timer").textContent==="00:01"');
   assert.equal(await browser.evaluate('document.querySelector(".dc-character").dataset.clip'),'loop');
   await browser.evaluate(`__time=${start+15000};__spin=0;__character.sync({phase:"SPINNING",deadline:${start+23000},serverNow:__time})`);
   assert.equal(await browser.evaluate('document.querySelector(".dc-hub-timer").hidden'),true);
   await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="stow"');
   await browser.evaluate('__spin=601');await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="idle"');
   assert.equal(await browser.evaluate('document.querySelector(".dc-hub").parentElement===document.querySelector(".dc-wheel")'),true);
   await browser.evaluate('__character.stop()');
  }
 }finally{await browser.close();}
 const fallback=await setup(['*pocket-loop.png']);
 try{
  assert.equal(await fallback.evaluate('__character.loaded'),false);
  await fallback.evaluate('__character.sync({phase:"BETTING",deadline:107000,serverNow:100000})');
  await fallback.waitFor('document.querySelector(".dc-hub-timer").textContent==="00:07"');
  assert.equal(await fallback.evaluate('getComputedStyle(document.querySelector(".dc-hub img")).visibility'),'visible');
  await fallback.evaluate('__time=101000');await fallback.waitFor('document.querySelector(".dc-hub-timer").textContent==="00:06"');
  await fallback.evaluate('__character.stop()');
 }finally{await fallback.close();await new Promise(r=>server.close(r));}
});
