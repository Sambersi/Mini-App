'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path'),fs=require('node:fs');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('Dream mobile selection, multiplier payouts, server lock, history and replay identity',{skip:!findChrome()},async()=>{
 const app=express();app.use(express.json());let calls=[],fail=true;
 const state={serverNow:Date.now(),roundId:'test-round',phase:'WAITING',deadline:0,multiplier:'1',spinId:'0',sectorIndex:0,fromAngle:0,toAngle:0,balance:'1000000',bets:[],lastBets:[],sectors:require('../src/services/dreamCatcher').SECTORS,history:[{id:'1',value:'m2'},{id:'2',value:2}]};
 app.get('/api/v2/dream/state',(req,res)=>res.json({...state,serverNow:Date.now()}));
 app.post('/api/v2/dream/bets',(req,res)=>{calls.push(req.body);if(fail){fail=false;return res.status(503).json({error:'UNAVAILABLE'});}res.json({success:true});});
 app.get('/v2/pages/play/',(req,res)=>{
  const html=fs.readFileSync(path.resolve('app/frontend/plain/pages/play/index.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,tag=>/src="(?:[^" ]*\/)?(?:auth-fetch|dream-wheel|dream-character|play)\.js/.test(tag)?tag:'');
  res.send(html);
 });
 app.use('/v2',express.static(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const browser=await openBrowser();
 try{
  await browser.navigate('http://127.0.0.1:'+server.address().port+'/v2/pages/play/');await browser.waitFor("document.querySelector('#dream')");
  await browser.waitFor('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
  assert.equal(await browser.evaluate('document.querySelectorAll(".game-card").length'),6);
  assert.equal(await browser.evaluate('document.querySelectorAll(".game-card--soon").length'),5);
  assert.equal(await browser.evaluate('document.querySelectorAll(".game-card--soon button,.game-card--soon a").length'),0);
  for(const [width,height] of [[320,568],[430,900]]){
    await browser.setViewport({width,height,mobile:true});
    await browser.waitFor('document.querySelector(".play-grid").clientHeight>100');
    assert.equal(await browser.evaluate('(()=>{const cards=[...document.querySelectorAll(".game-card")],nav=document.querySelector(".bottom-nav").getBoundingClientRect();return cards.every(c=>{const r=c.getBoundingClientRect();return r.width>80&&r.height>80&&r.left>=0&&r.right<=innerWidth&&r.bottom<=nav.top})})()'),true);
    await browser.screenshot(path.resolve(`temp/game-picker-${width}x${height}.png`));
  }
  await browser.evaluate("document.querySelector('#dream-open').click()");await browser.waitFor("!document.querySelector('.dc-submit').disabled");
  await browser.waitFor('document.querySelector(".dc-character").classList.contains("is-ready")');
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-sector").length'),6);
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-back svg path,.dc-help svg circle").length'),3);
  await browser.evaluate("document.querySelector('[data-sector=\"5\"]').click();document.querySelector('.dc-submit').click()");
  await browser.waitFor("!sessionStorage.getItem('dream-pending')",10000);assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].sector,5);
  state.bets=[1,2,5,10,20,40].map(sector=>({sector,amount:'9223372036854775807'}));
  state.testOdds=true;
  state.multiplier='14';state.phase='MULTIPLIER';state.deadline=Date.now()+3500;
  await browser.waitFor("document.querySelector('.dc-submit').disabled && document.querySelector('[data-sector=\"5\"] small').textContent.includes('71')");
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true);
  assert.equal(await browser.evaluate('document.querySelector("#dc-subtitle").textContent.includes("Тестовые шансы")'),true);
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-cell").length'),54);
  assert.deepEqual(await browser.evaluate('Array.from(document.querySelectorAll(".dc-cell")).sort((a,b)=>a.dataset.index-b.dataset.index).map(c=>c.dataset.value)'),state.sectors.map(String));
  assert.equal(await browser.evaluate('(()=>{const c=[...document.querySelectorAll(".dc-cell")];return c.every((v,i)=>v.dataset.value!==c[(i+1)%54].dataset.value)})()'),true);
  for(const size of [[320,568],[375,667],[390,740],[430,900]]){
    await browser.evaluate(`window.__size=${JSON.stringify(size)}`);
    // Set the actual emulated viewport, not a CSS approximation.
    await browser.setViewport({width:size[0],height:size[1],mobile:true});
    await browser.waitFor('document.querySelector(".dc-wheel").clientWidth > 100');
    assert.equal(await browser.evaluate('document.querySelector("#dream").scrollHeight<=document.querySelector("#dream").clientHeight+1'),true,'no vertical scrolling at '+size);
    assert.equal(await browser.evaluate('document.querySelector("#dream").scrollWidth<=window.innerWidth'),true);
    await browser.waitFor('[...document.querySelectorAll(".dc-sector em")].every(e=>e.textContent.includes("807"))');
    assert.equal(await browser.evaluate('(()=>{return [...document.querySelectorAll(".dc-sector em")].every(e=>{const r=e.getBoundingClientRect(),b=e.closest("button").getBoundingClientRect();return e.scrollWidth<=e.clientWidth+1&&r.bottom<=b.bottom&&r.left>=b.left&&r.right<=b.right})})()'),true,'large stakes fit at '+size);
    assert.equal(await browser.evaluate('(()=>{const h=document.querySelector(".dc-hub").getBoundingClientRect(),s=document.querySelector(".dc-stage").getBoundingClientRect();return h.top>=s.top&&h.bottom<=s.bottom})()'),true,'whole hub visible at '+size);
    assert.ok(await browser.evaluate('(()=>{const c=document.querySelector(".dc-character").getBoundingClientRect(),w=document.querySelector(".dc-wheel").getBoundingClientRect(),p=DreamCharacter.contact;const x=c.left+c.width*p.x/256-(w.left+w.width/2),y=c.top+c.height*p.y/256-(w.top+w.height/2);return Math.abs(Math.hypot(x,y)-(w.width*.135+2))})()')<1,'cane touches sector edge');
    await browser.screenshot(path.resolve('temp/dream-mobile-'+size.join('x')+'.png'));
  }
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-sector.has-bet").length'),6);
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-bonus-label").length'),2);
  assert.equal(await browser.evaluate('[...document.querySelectorAll(".dc-bonus-label")].every(t=>t.textContent==="MULTIPLIER"&&t.getAttribute("textLength")==="224")'),true);
  assert.equal(await browser.evaluate('(()=>{const c=[...document.querySelectorAll(".dc-cell")],i=c.findIndex(v=>v.dataset.value==="m7");return c[(i+c.length-1)%c.length].dataset.value!=="1"&&c[(i+1)%c.length].dataset.value!=="1"})()'),true);
  assert.equal(await browser.evaluate('document.querySelector(".dc-cell[data-value=m7] .dc-bonus-band").getAttribute("fill")'), '#161323');
  state.bets=[1,2,5,10,20,40].map(sector=>({sector,amount:'200000000'}));
  await browser.setViewport({width:375,height:667,mobile:true});
  await browser.waitFor('[...document.querySelectorAll(".dc-sector em")].every(e=>e.textContent.includes("200"))');
  await browser.screenshot(path.resolve('temp/dream-stakes-375x667.png'));
  assert.deepEqual(await browser.evaluate('DreamCharacter.sample({phase:"BETTING",deadline:15000},0,0)'),{clip:'watch',time:0});
  assert.deepEqual(await browser.evaluate('DreamCharacter.sample({phase:"BETTING",deadline:15000},15000,0)'),{clip:'launch',time:1.25});
  assert.deepEqual(await browser.evaluate('DreamCharacter.sample({phase:"SPINNING"},0,0)'),{clip:'launch',time:1.25});
  await browser.evaluate('document.querySelector(".dc-back").click()');
  state.phase='BETTING';state.deadline=Date.now()+15000;
  await browser.evaluate('document.querySelector("#dream-open").click()');
  await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="watch"');
  state.deadline=Date.now()+1000;
  await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="launch"');
  state.phase='SPINNING';state.spinId='2';state.fromAngle=0;state.toAngle=1920;state.deadline=Date.now()+8000;
  await browser.waitFor('document.querySelector(".dc-disc").getAnimations().length===1');
  assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".dc-hub")).transform'), 'none');
  await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="launch"');
  assert.ok(await browser.evaluate('Number(document.querySelector(".dc-character").dataset.frame)')>=75);
  await browser.evaluate('(()=>{const a=document.querySelector(".dc-disc").getAnimations()[0];a.pause();a.currentTime=0})()');
  await browser.waitFor('document.querySelector(".dc-character").dataset.frame==="75"');
  await browser.screenshot(path.resolve('temp/dream-character-contact.png'));
  await browser.evaluate('document.querySelector(".dc-back").click()');
  state.deadline=Date.now()+5500;
  await browser.evaluate('document.querySelector("#dream-open").click()');
  await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="idle"');
  state.phase='WAITING';state.toAngle=120;
  await browser.waitFor('document.querySelector(".dc-disc").getAnimations().length===0');
  for(const index of [0,6,7,26,53]){
    const angle=(360-index*360/54)%360;state.toAngle=angle;state.spinId=String(100+index);state.sectorIndex=index;
    const target=await browser.evaluate(`window.DreamWheel.angles({fromAngle:0,toAngle:${angle}}).to`);
    await browser.waitFor(`Math.abs(parseFloat(document.querySelector('.dc-disc').style.transform.slice(7))-${target})<0.02`);
    const delta=await browser.evaluate(`(()=>{const cell=document.querySelector('[data-index="${index}"] text').getBoundingClientRect();const wheel=document.querySelector('.dc-wheel').getBoundingClientRect();return Math.abs(cell.x+cell.width/2-wheel.x-wheel.width/2)})()`);
    assert.ok(delta<2,'selected cell under pointer: '+index);
  }
  await browser.screenshot(path.resolve('temp/dream-mobile.png'));
  await browser.evaluate("document.querySelector('.dc-help').click()");assert.equal(await browser.evaluate("document.querySelector('.dc-rules').hidden"),false);
 }catch(e){console.log(await browser.evaluate('document.body.innerText'));console.log(JSON.stringify(browser.events.filter(x=>x.method==="Runtime.exceptionThrown")));throw e;}finally{await browser.close();await new Promise(r=>server.close(r));}
});
