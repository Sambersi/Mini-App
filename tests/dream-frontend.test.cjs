'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path'),fs=require('node:fs');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('Dream mobile selection, multiplier payouts, server lock, history and replay identity',{skip:!findChrome()},async()=>{
 const app=express();app.use(express.json());let calls=[],fail=true,dropRefresh=false;
 const state={fairness:{hash:require('../src/services/dreamFairness').commitment('12'.repeat(32))},serverNow:Date.now(),roundId:'test-round',phase:'WAITING',deadline:0,multiplier:'1',spinId:'0',sectorIndex:0,fromAngle:0,toAngle:0,balance:'1000000',bets:[],lastBets:[],sectors:require('../src/services/dreamCatcher').SECTORS,history:[{id:'1',value:'m2'},{id:'2',value:2}]};
 app.get('/api/v2/dream/state',(req,res)=>{if(dropRefresh){dropRefresh=false;return res.status(502).send('temporary upstream failure');}res.json({...state,serverNow:Date.now()});});
 app.get('/api/v2/dream/bets',(req,res)=>res.json({next:null,items:[{id:'3',name:'Player',amount:'1000',sector:5,status:'accepted',mine:true},{id:'2',name:'Loser',amount:'2000',sector:2,status:'lost',net:'-2000',mine:false},{id:'1',name:'Winner',amount:'1000',sector:5,status:'won',net:'5000',mine:true}]}));
 app.post('/api/v2/dream/bets',(req,res)=>{calls.push(req.body);if(calls.length===4)return res.status(404).json({error:'PLAYER_MISSING'});if(fail){fail=false;return res.status(503).send('Temporary gateway failure');}dropRefresh=true;res.json({success:true,balance:'999000'});});
 app.get('/v2/pages/play/',(req,res)=>{
  const html=fs.readFileSync(path.resolve('app/frontend/plain/pages/play/index.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,tag=>/src="(?:[^" ]*\/)?(?:auth-fetch|wheel-sound|dream-ui|dream-wheel|dream-character|play)\.js/.test(tag)?tag:'');
  res.send(html);
 });
 app.use('/v2',express.static(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const browser=await openBrowser({initScript:'Object.defineProperty(crypto,"randomUUID",{value:undefined});'});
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
  await browser.evaluate("document.querySelector('#dream-open').click()");await browser.waitFor("!document.querySelector('.dc-sector').disabled");
  await browser.waitFor('document.querySelector(".dc-character").classList.contains("is-ready")');
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-sector").length'),6);
  assert.equal(await browser.evaluate('document.querySelector("#dc-amount").value.replace(/\\s/g,"")'),'50000');
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-back svg path,.dc-help svg circle").length'),3);
  await browser.evaluate("document.querySelector('[data-sector=\"5\"]').click()");
  await browser.waitFor("!sessionStorage.getItem('dream-pending')",10000);assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].sector,5);
  await browser.waitFor('!document.querySelector(".dc-sector").disabled');
  await browser.evaluate('document.querySelector(".dc-sector:nth-child(4)").click()');
  await browser.waitFor('!document.querySelector(".dc-sector").disabled');
  assert.equal(calls[2].sector,10);assert.notEqual(calls[2].attempt,calls[0].attempt);assert.match(calls[2].attempt,/^[a-f0-9-]{36}$/);
  assert.equal(await browser.evaluate('document.querySelector(".dc-message").textContent'), 'Ставка принята');
  assert.equal(await browser.evaluate('[...document.querySelectorAll(".dc-stake-float")].some(el=>el.textContent.replace(/\\s/g,"")==="50000PF")'),true);
  await browser.evaluate('document.querySelector("#dc-amount").value="12345";document.querySelector(".dc-sound").click()');
  assert.equal(await browser.evaluate('localStorage.getItem("fbot-wheel-sound")'),'off');
  assert.equal(await browser.evaluate('document.querySelector(".dc-sound").getAttribute("aria-label")'),'Включить звук');
  await browser.evaluate('document.querySelector(".dc-sound").click()');
  assert.equal(await browser.evaluate('localStorage.getItem("fbot-wheel-sound")'),'on');
  await browser.evaluate('document.querySelector(".dc-sector").click()');
  await browser.waitFor('!sessionStorage.getItem("dream-pending")');
  assert.equal(await browser.evaluate('document.querySelector(".dc-message").textContent.includes("регистрацию")'),true);
  state.bets=[1,2,5,10,20,40].map(sector=>({sector,amount:'9223372036854775807'}));
  state.testOdds=true;
  state.multiplier='14';state.phase='MULTIPLIER';state.deadline=Date.now()+3500;
  await browser.waitFor('document.querySelector(".dc-sector").disabled&&document.querySelector("#dc-title").textContent.includes("Множитель")');
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true);
  assert.equal(await browser.evaluate('document.querySelector("#dc-subtitle").textContent.includes("Тестовые шансы")'),true);
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-cell").length'),54);
  assert.deepEqual(await browser.evaluate('Array.from(document.querySelectorAll(".dc-cell")).sort((a,b)=>a.dataset.index-b.dataset.index).map(c=>c.dataset.value)'),state.sectors.map(String));
  assert.equal(await browser.evaluate('(()=>{const c=[...document.querySelectorAll(".dc-cell")];return c.every((v,i)=>v.dataset.value!==c[(i+1)%54].dataset.value)})()'),true);
  state.balance='200000000';await browser.waitFor('document.querySelector("#dc-balance").textContent.replace(/\\s/g,"")==="200000000"');
  for(const size of [[320,568],[375,667],[390,740],[430,900]]){
    await browser.evaluate(`window.__size=${JSON.stringify(size)}`);
    // Set the actual emulated viewport, not a CSS approximation.
    await browser.setViewport({width:size[0],height:size[1],mobile:true});
    await browser.waitFor('document.querySelector(".dc-wheel").clientWidth > 100');
    assert.equal(await browser.evaluate('document.querySelector(".dc-inner").getBoundingClientRect().height<=document.querySelector("#dream").clientHeight+1'),true,'no vertical scrolling at '+size);
    assert.equal(await browser.evaluate('document.querySelector("#dream").scrollWidth<=window.innerWidth'),true);
    await browser.waitFor('(()=>{const h=document.querySelector(".dc-hub").getBoundingClientRect(),s=document.querySelector(".dc-stage").getBoundingClientRect();return h.top>=s.top&&h.bottom<=s.bottom})()');
    assert.equal(await browser.evaluate('(()=>{const head=document.querySelector(".dc-head").getBoundingClientRect();return [...document.querySelector(".dc-head").children].every(el=>{const r=el.getBoundingClientRect();return r.left>=head.left&&r.right<=head.right+.5})})()'),true,'large balance and sound fit header');
    assert.equal(await browser.evaluate('(()=>{const timer=document.querySelector(".dc-hub-timer").getBoundingClientRect(),hub=document.querySelector(".dc-hub").getBoundingClientRect(),c=document.querySelector(".dc-character"),r=c.getBoundingClientRect(),p=c.getContext("2d").getImageData(0,0,256,256).data;let foot=0;for(let y=0;y<256;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4;if(p[i]>200&&p[i+1]>200&&p[i+2]>200&&p[i+3]>128)foot=y;}return timer.bottom<hub.bottom-3&&timer.left>hub.left&&timer.right<hub.right&&r.top+(foot+1)/256*r.height<timer.top})()'),true,'timer clears F foot and inner rim');
    await browser.screenshot(path.resolve('temp/dream-mobile-'+size.join('x')+'.png'));
  }
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-sector.has-bet").length'),6);
  assert.equal(await browser.evaluate('document.querySelector("#dc-amount").value'),'12345','polling preserves manually entered amount');
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-bonus-label").length'),2);
  assert.equal(await browser.evaluate('[...document.querySelectorAll(".dc-bonus-label")].every(t=>t.textContent==="MULTIPLIER"&&t.getAttribute("textLength")==="224")'),true);
  assert.deepEqual(await browser.evaluate('[...document.querySelectorAll(".dc-cell")].map(c=>c.dataset.value)'),["m7","2","1","5","1","2","5","1","2","10","1","2","1","20","1","2","1","2","1","5","1","2","10","1","5","1","2","m2","1","5","1","40","2","1","2","1","10","2","1","5","1","2","1","5","2","1","20","1","2","1","10","1","2","1"]);
  assert.equal(await browser.evaluate('document.querySelector(".dc-cell[data-value=m7] .dc-bonus-band").getAttribute("fill")'), '#161323');
  state.bets=[1,2,5,10,20,40].map(sector=>({sector,amount:'200000000'}));
  await browser.setViewport({width:375,height:667,mobile:true});
  await browser.screenshot(path.resolve('temp/dream-stakes-375x667.png'));
  assert.deepEqual(await browser.evaluate('DreamCharacter.sample({phase:"BETTING",deadline:15000},0,0)'),{clip:'watch',time:0});
  assert.deepEqual(await browser.evaluate('DreamCharacter.sample({phase:"SPINNING"},0,0)'),{clip:'stow',time:0});
  state.phase='SPINNING';state.spinId='2';state.fromAngle=0;state.toAngle=1920;state.deadline=Date.now()+8000;
  await browser.waitFor('document.querySelector(".dc-disc").getAnimations().length===1');
  await browser.waitFor('document.querySelector(".dc-character").dataset.clip==="idle"');
  await browser.waitFor('Math.abs(parseFloat(document.querySelector(".dc-pointer").style.transform.slice(7)))>0.1',3000);
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-sector-wall").length'),54);
  assert.equal(await browser.evaluate('document.querySelectorAll(".dc-disc .dc-pins circle").length'),54);
  assert.equal(await browser.evaluate('[...document.querySelectorAll(".dc-rim circle")].filter(c=>c.getAttribute("r")==="7.5").length'),0);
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
  await browser.waitFor('document.querySelectorAll(".dc-bet-row").length===3');
  await browser.evaluate('document.querySelector(".dc-bets-panel").scrollIntoView()');
  assert.equal(await browser.evaluate('document.querySelector(".dc-bet-chip.lost .dc-bet-result").textContent.includes("−2")'),true);
  assert.equal(await browser.evaluate('document.querySelector(".dc-bet-chip.won .dc-bet-result").textContent.includes("+5")'),true);
  assert.match(await browser.evaluate('document.querySelector("#dc-fair-hash").textContent'),/^[a-f0-9]{64}$/);
  await browser.screenshot(path.resolve('temp/dream-bets-feed.png'));
  await browser.evaluate('document.querySelector("#dream").scrollTop=0');
  assert.equal(calls.length,4,'definitive rejection is not retried');
  await browser.evaluate("document.querySelector('.dc-help').click()");assert.equal(await browser.evaluate("document.querySelector('.dc-rules').hidden"),false);
  assert.equal(await browser.evaluate('/вероятност|шанс|формул|расчёт/i.test(document.querySelector(".dc-rules").textContent)'),false);
  await browser.evaluate('document.querySelector(".dc-rules-close").click()');assert.equal(await browser.evaluate('document.querySelector(".dc-rules").hidden'),true);
  state.lastResult={roundId:state.roundId,stake:'1000',payout:'0',finished:Date.now()};
  await browser.waitFor('document.querySelector(".dc-outcome.is-loss")');
  assert.equal(await browser.evaluate('document.querySelector(".dc-outcome.is-loss").textContent.replace(/\\s/g,"")'),'Проигрыш−1000PF');
  state.roundId='second-round';state.lastResult={roundId:state.roundId,stake:'1000',payout:'6000',finished:Date.now()};
  await browser.waitFor('document.querySelector(".dc-outcome.is-win")');
  assert.equal(await browser.evaluate('document.querySelector(".dc-outcome.is-win").textContent.replace(/\\s/g,"")'),'Выигрыш+5000PF');
  await browser.screenshot(path.resolve('temp/dream-outcome.png'));
 }catch(e){console.log(await browser.evaluate('document.body.innerText'));console.log(JSON.stringify(browser.events.filter(x=>x.method==="Runtime.exceptionThrown")));throw e;}finally{await browser.close();await new Promise(r=>server.close(r));}
});
