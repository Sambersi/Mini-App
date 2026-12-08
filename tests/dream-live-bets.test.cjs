const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('live bets seed once, queue at most two, exclude own bets and stop on exit',{skip:!findChrome()},async()=>{
 const app=express();app.get('/',(q,r)=>r.send('<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/v2/pages/play/play.css"><section id="dream" data-variant="test"><div class="dc-stage" style="height:400px"></div></section><script src="/v2/pages/play/dream-live-bets.js"></script>'));app.use('/v2',express.static(path.resolve('app/frontend/plain')));const s=app.listen(0,'127.0.0.1');await new Promise(r=>s.once('listening',r));let b;
 try{b=await openBrowser();
  await b.navigate('http://127.0.0.1:'+s.address().port);await b.waitFor('window.DreamLiveBets');
  await b.evaluate('window.items=[{id:"1",roundId:"r",status:"accepted",mine:false,name:"Old",sector:2,amount:"1000"}];window.calls=0;window.shown=[];window.maximum=0;window.live=DreamLiveBets.create(document.querySelector(".dc-stage"),async()=>{calls++;return {items}});new MutationObserver(records=>{maximum=Math.max(maximum,document.querySelectorAll(".dc-live-bet").length);for(const r of records)for(const n of r.addedNodes)if(n.dataset?.betId)shown.push(n.dataset.betId)}).observe(document.querySelector(".dc-live-bets"),{childList:true});live.sync({roundId:"r",phase:"BETTING"},true)');
  await b.waitFor('calls===1');assert.equal(await b.evaluate('document.querySelectorAll(".dc-live-bet").length'),0);
  await b.evaluate('items=Array.from({length:15},(_,i)=>({id:String(i+2),roundId:"r",status:"accepted",mine:i===14,name:"<img src=x onerror=alert(1)>",sector:10,amount:"10000"})).reverse()');
  await b.waitFor('document.querySelectorAll(".dc-live-bet").length===2',7000);
  assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-live-bets")).pointerEvents'),'none');
  assert.equal(await b.evaluate('document.querySelectorAll(".dc-live-bet img").length'),0);
  assert.equal(await b.evaluate('shown.includes("1")||shown.includes("16")'),false);
  assert.equal(await b.evaluate('shown[0]'),'2','FIFO keeps the oldest queued bet first');
  await b.screenshot(path.resolve('temp/dream-live-bets.png'));
  await b.waitFor('shown.length>=4',8000);
  assert.equal(await b.evaluate('maximum'),2);assert.equal(await b.evaluate('new Set(shown).size===shown.length'),true);
  assert.equal(await b.evaluate('shown.every((id,i)=>!i||Number(id)>Number(shown[i-1]))'),true);
  await b.evaluate('live.stop()');assert.equal(await b.evaluate('document.querySelectorAll(".dc-live-bet").length'),0);
  // An old in-flight response must not reappear after changing rounds or exiting.
  await b.evaluate('window.resolveLate=null;window.late=DreamLiveBets.create(document.querySelector(".dc-stage"),()=>new Promise(r=>resolveLate=r));late.sync({roundId:"a",phase:"BETTING"},true)');
  await b.waitFor('resolveLate');await b.evaluate('late.stop();resolveLate({items:[{id:"999",roundId:"a",mine:false,status:"accepted",name:"Late",sector:5,amount:"100"}]})');
  assert.equal(await b.evaluate('document.querySelectorAll(".dc-live-bet").length'),0);
 }finally{await b?.close();await new Promise(r=>s.close(r));}
});
