'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path'),fs=require('node:fs');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('Dream mobile selection, multiplier payouts, server lock, history and replay identity',{skip:!findChrome()},async()=>{
 const app=express();app.use(express.json());let calls=[],fail=true;
 const state={serverNow:Date.now(),roundId:'test-round',phase:'WAITING',deadline:0,multiplier:'1',spinId:'0',sectorIndex:0,fromAngle:0,toAngle:0,balance:'1000000',bets:[],lastBets:[],history:[{id:'1',value:'m2'},{id:'2',value:2}]};
 app.get('/api/v2/dream/state',(req,res)=>res.json({...state,serverNow:Date.now()}));
 app.post('/api/v2/dream/bets',(req,res)=>{calls.push(req.body);if(fail){fail=false;return res.status(503).json({error:'UNAVAILABLE'});}res.json({success:true});});
 app.get('/v2/pages/play/',(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/v2/pages/play/play.css"></head><body><button id="dream-open">Dream</button><script src="/v2/auth-fetch.js"></script><script src="/v2/pages/play/play.js"></script></body></html>'));
 app.use('/v2',express.static(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const browser=await openBrowser();
 try{
  await browser.navigate('http://127.0.0.1:'+server.address().port+'/v2/pages/play/');await browser.waitFor("document.querySelector('#dream-open')");await browser.evaluate("document.querySelector('#dream-open').click()");await browser.waitFor("!document.querySelector('.dc-submit').disabled");
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-sector").length'),6);
  await browser.evaluate("document.querySelector('[data-sector=\"5\"]').click();document.querySelector('.dc-submit').click()");
  await browser.waitFor("!sessionStorage.getItem('dream-pending')",10000);assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].sector,5);
  state.multiplier='14';state.phase='MULTIPLIER';state.deadline=Date.now()+3500;
  await browser.waitFor("document.querySelector('.dc-submit').disabled && document.querySelector('[data-sector=\"5\"] small').textContent.includes('71')");
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true);
  await browser.screenshot(path.resolve('temp/dream-mobile.png'));
  await browser.evaluate("document.querySelector('.dc-help').click()");assert.equal(await browser.evaluate("document.querySelector('.dc-rules').hidden"),false);
 }catch(e){console.log(await browser.evaluate('document.body.innerText'));console.log(JSON.stringify(browser.events.filter(x=>x.method==="Runtime.exceptionThrown")));throw e;}finally{await browser.close();await new Promise(r=>server.close(r));}
});
