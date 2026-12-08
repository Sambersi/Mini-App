'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('Crash two hands on mobile, independent actions and proof',{skip:!findChrome()},async()=>{
 const app=express();app.use(express.json());const fair=require('../src/services/crashFairness');const seed='ab'.repeat(32),round='11111111-1111-1111-1111-111111111111';let calls=[];
 const state={roundId:round,phase:'BETTING',start:Date.now()+5000,balance:'1000000',bets:[],history:[{id:round,cents:110}],cents:100};
 app.get('/api/crash/state',(q,r)=>r.json({...state,serverNow:Date.now()}));app.get('/api/crash/bets',(q,r)=>r.json({items:[],next:null}));app.get('/api/crash/rounds/:id/proof',(q,r)=>r.json({roundId:round,seed,commitment:fair.commitment(seed),cents:110}));
 app.post('/api/crash/:action',(q,r)=>{calls.push({action:q.params.action,...q.body});if(q.params.action==='bets')state.bets.push({hand:q.body.hand,amount:q.body.amount,status:'active',autoCents:q.body.autoCents});else state.bets.find(b=>b.hand===q.body.hand).status='won';r.json({ok:true});});
 app.get('/v2/pages/play/',(q,r)=>r.send(require('fs').readFileSync(path.resolve('app/frontend/plain/pages/play/index.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,tag=>/src="(?:crash|.*auth-fetch)\.js/.test(tag)?tag:'')));
 app.use('/v2',express.static(path.resolve('app/frontend/plain')));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const browser=await openBrowser({viewport:{width:320,height:820,mobile:true}});
 try{await browser.navigate('http://127.0.0.1:'+server.address().port+'/v2/pages/play/');await browser.waitFor('document.querySelector("#crash-open")');await browser.evaluate('document.querySelector("#crash-open").click()');await browser.waitFor('!document.querySelector(".crash-action").disabled');assert.equal(await browser.evaluate('document.querySelector(".crash-head h1").textContent'),'Crash');
 assert.equal(await browser.evaluate('(()=>{const a=[...document.querySelectorAll(".crash-hand")].map(e=>e.getBoundingClientRect());return a[0].top===a[1].top&&a[1].right<=320})()'),true);
 await browser.evaluate('document.querySelector(".crash-action").click()');await browser.waitFor('document.querySelector(".crash-action").textContent.includes("Отменить")');assert.equal(calls[0].hand,'left');assert.equal(calls[0].amount,'1000');
 state.phase='FLYING';state.start=Date.now()-4000;await browser.waitFor('document.querySelector(".crash-action").textContent.includes("Забрать")');await browser.screenshot(path.resolve('temp/crash-mobile.png'));await browser.evaluate('document.querySelector(".crash-action").click()');await browser.waitFor('document.querySelector(".crash-action").textContent.includes("Забрано")');assert.equal(calls[1].action,'cashout');
 await browser.evaluate('document.querySelector(".crash-history button").click()');await browser.waitFor('document.querySelector(".crash-proof pre").textContent.includes("Проверка пройдена")');await browser.evaluate('document.querySelector(".crash-proof button").click();document.querySelector(".crash-back").click()');assert.equal(await browser.evaluate('document.querySelector(".crash-screen").hidden'),true);
 }finally{await browser.close();await new Promise(r=>server.close(r));}
});
