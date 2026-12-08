'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
const sectors=require('../src/services/dreamCatcher').SECTORS;

test('Dream result SVG preserves real neighbours, fixed geometry, four-second lifetime and cleanup',{skip:!findChrome()},async()=>{
 const app=express();
 app.get('/',(req,res)=>res.send(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/v2/pages/play/play.css">
 <section id="dream"><div class="dc-inner"><div class="dc-stage" style="flex:none;height:360px">
 <div class="dc-wheel" style="width:380px"><div class="dc-disc"></div><svg class="dc-rim"></svg><div class="dc-hub"></div></div>
 </div><div class="dc-status">Ожидание игроков</div></div></section>
 <script src="/v2/pages/play/dream-wheel-main.js"></script><script src="/v2/pages/play/dream-sector-result.js"></script>
 <script>window.sectors=${JSON.stringify(sectors)};window.effects=[];DreamWheel.mount(document.querySelector('.dc-wheel'),sectors);window.result=DreamSectorResult.create(document.querySelector('.dc-stage'),DreamWheel,{onBonusEnter:v=>effects.push('enter:'+v),onBonusExit:v=>effects.push('exit:'+v)});</script>`));
 app.use('/v2',express.static(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const browser=await openBrowser();
 try{
  await browser.navigate('http://127.0.0.1:'+server.address().port+'/');
  await browser.waitFor('window.result');
  for(const [width,height]of [[320,568],[375,667],[430,900]]){
   await browser.setViewport({width,height,mobile:true});
   const rows=await browser.evaluate(`(()=>{
    const status=document.querySelector('.dc-status').getBoundingClientRect();
    const slots=DreamWheel.layout(sectors);
    return slots.map((slot,index)=>{
     result.show({sectors,sectorIndex:slot.index,key:'${width}:'+index});
     const svg=document.querySelector('.dc-sector-result'),box=svg.getBoundingClientRect();
     const wheel=document.querySelector('.dc-wheel').getBoundingClientRect();
     const groups=['left','center','right'].map(position=>svg.querySelector('[data-position="'+position+'"]'));
     const bounds=groups.map(group=>{const b=group.querySelector('path').getBBox();return {width:b.width,height:b.height,bottom:b.y+b.height};});
     return {
      actual:groups.map(group=>Number(group.dataset.index)),
      expected:[slots[(index+53)%54].index,slot.index,slots[(index+1)%54].index],
      label:groups[1].querySelector('text').textContent,
      value:slot.value,banner:!document.querySelector('.dc-bonus-banner').hidden,width:box.width,height:box.height,bounds,
      centerDelta:box.x+box.width/2-wheel.x-wheel.width/2,
      statusDelta:document.querySelector('.dc-status').getBoundingClientRect().top-status.top,
      aboveStatus:box.bottom<=status.top,
     };
    });
   })()`);
   for(const row of rows){
    assert.deepEqual(row.actual,row.expected);
    assert.equal(row.label,String(row.value).replace('m','')+'x');
    if(typeof row.value==='string'){assert.equal(row.banner,true);assert.equal(row.width,0);continue;}
    assert.equal(row.banner,false);
    const numeric=rows.find(r=>typeof r.value!=='string');
    assert.equal(row.width,numeric.width);assert.equal(row.height,numeric.height);
    assert.ok(Math.abs(row.bounds[0].bottom-row.bounds[1].bottom)<.001);assert.ok(Math.abs(row.bounds[1].bottom-row.bounds[2].bottom)<.001);
    assert.ok(Math.abs(row.bounds[0].width-row.bounds[2].width)<.001);assert.ok(Math.abs(row.bounds[0].height-row.bounds[2].height)<.001);
    assert.ok(row.bounds[1].height>row.bounds[0].height);
    assert.ok(Math.abs(row.centerDelta)<.5);assert.equal(row.statusDelta,0);assert.ok(row.aboveStatus);
   }
  }
  await browser.evaluate('effects=[];result.show({sectors,sectorIndex:sectors.indexOf("m2"),key:"silver",duration:600})');
  assert.equal(await browser.evaluate('result.show({sectors,sectorIndex:sectors.indexOf("m2"),key:"silver"})'),false);
  await browser.waitFor('document.querySelector(".dc-bonus-banner").hidden');
  assert.deepEqual(await browser.evaluate('effects'),['enter:2','exit:2']);
  await browser.evaluate('effects=[];result.show({sectors,sectorIndex:sectors.indexOf("m7"),key:"cancel",duration:600});result.clear()');
  await new Promise(resolve=>setTimeout(resolve,650));
  assert.deepEqual(await browser.evaluate('effects'),['enter:7'],'clear cancels the delayed whoosh');
  await browser.evaluate('effects=[];result.show({sectors,sectorIndex:sectors.indexOf("m7"),key:"silent",duration:600,silent:true})');
  await browser.waitFor('document.querySelector(".dc-bonus-banner").hidden');
  assert.deepEqual(await browser.evaluate('effects'),[],'restoring an already active bonus has no sound callbacks');
  await browser.evaluate('result.show({sectors,sectorIndex:2,key:"hold"});window.started=performance.now()');
  await browser.waitFor('getComputedStyle(document.querySelector(".dc-sector-result")).opacity==="1"');
  assert.equal(await browser.evaluate('result.show({sectors,sectorIndex:2,key:"hold"})'),false);
  await browser.waitFor('!document.querySelector(".dc-sector-result").classList.contains("is-visible")',5000);
  const elapsed=await browser.evaluate('performance.now()-started');
  assert.ok(elapsed>=3900&&elapsed<4800,'fade begins after four seconds');
  await browser.waitFor('document.querySelector(".dc-sector-result").hasAttribute("hidden")');
  await browser.evaluate('result.show({sectors,sectorIndex:7,key:"exit"});result.clear()');
  assert.equal(await browser.evaluate('document.querySelector(".dc-result-shade").hidden'),true);
  assert.equal(await browser.evaluate('document.querySelector(".dc-sector-result").hasAttribute("hidden")'),true);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
