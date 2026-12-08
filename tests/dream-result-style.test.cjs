const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('Dream result reference styling keeps toast centred, reduces it ten percent and blurs the backdrop',{skip:!findChrome()},async()=>{
 const app=express();app.get('/',(q,r)=>r.send('<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/play.css"><link rel="stylesheet" href="/dream-matte.css"><section id="dream" data-theme="matte"><div class="dc-stage" style="height:440px;width:100%"><div class="dc-wheel" style="width:380px"><div class="dc-disc"></div><svg class="dc-rim" viewBox="0 0 1000 1000"></svg><div class="dc-hub"></div><div class="dc-outcome is-win">Выигрыш +1 250 PF</div></div></div></section><script src="/dream-wheel-main.js"></script><script src="/dream-sector-result.js"></script>'));app.use(express.static(path.resolve('app/frontend/plain/pages/play')));
 const s=app.listen(0,'127.0.0.1');await new Promise(r=>s.once('listening',r));const b=await openBrowser();
 try{await b.navigate('http://127.0.0.1:'+s.address().port);await b.waitFor('window.DreamSectorResult');
 await b.evaluate('window.view=DreamSectorResult.create(document.querySelector(".dc-stage"),DreamWheel)');
 const sectors=require('../src/services/dreamCatcher').SECTORS;
 await b.evaluate(`DreamWheel.mount(document.querySelector('.dc-wheel'),${JSON.stringify(sectors)});view.show({sectors:${JSON.stringify(sectors)},sectorIndex:${sectors.indexOf(5)},key:'preview'})`);
 await b.waitFor('getComputedStyle(document.querySelector(".dc-sector-result")).opacity==="1"');
 assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-result-shade")).backdropFilter'),'blur(1.5px)');
 assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-outcome")).minHeight'),'63px');
 assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-outcome")).animationDuration'),'6s');
 assert.equal(await b.evaluate('(()=>{const a=document.querySelector(".dc-outcome").getBoundingClientRect(),w=document.querySelector(".dc-wheel").getBoundingClientRect();return Math.abs(a.x+a.width/2-w.x-w.width/2)<1&&Math.abs(a.y+a.height/2-w.y-w.height/2)<1&&Math.abs(a.width-w.width*.72)<1})()'),true);
 assert.match(await b.evaluate('getComputedStyle(document.querySelector("#dream")).backgroundImage'),/gradient/);
 await b.evaluate('document.querySelector(".dc-outcome").remove()');await b.screenshot(path.resolve('temp/dream-result-reference61.png'));
 }finally{await b.close();s.closeAllConnections();await new Promise(r=>s.close(r));}
});
