'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path');
const {createPlainFrontendRouter}=require('../src/http/plainFrontend');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
const {mountLibrary}=require('./helpers/dream-lab-library.cjs');

test('standalone Dream Lab opens anonymously, scales to desktop and exports a friend scene without game APIs',{skip:!findChrome(),timeout:30000},async()=>{
 const app=express();const cleanupLibrary=mountLibrary(app);let apiCalls=0;app.use('/api',(q,r)=>{apiCalls++;r.sendStatus(401);});
 app.use('/v2',createPlainFrontendRouter(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const url='http://127.0.0.1:'+server.address().port+'/v2/pages/play/dream-lab.html';
 const b=await openBrowser({viewport:{width:1440,height:900,mobile:false}});
 try{
  const response=await fetch(url);assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-cache/);
  await b.navigate(url);await b.waitFor('document.querySelector("#dream-lab")&&!document.querySelector("#dream-lab").hidden');
  await b.waitFor('document.querySelector("#dream-lab iframe").contentDocument.querySelectorAll(".dc-cell").length===54');
  assert.equal(await b.evaluate('typeof Telegram'),'undefined');
  assert.equal(await b.evaluate('document.querySelector("#dream-lab").scrollWidth<=innerWidth'),true);
  assert.ok(await b.evaluate('document.querySelector(".dl-panel").getBoundingClientRect().width>=480'));
  await b.evaluate('document.querySelector("[data-action=spin]").click()');
  await b.waitFor('document.querySelector("[data-action=spin]").textContent==="Остановить"');
  await b.evaluate('document.querySelector("[data-action=spin]").click()');
  await b.waitFor('document.querySelector("[data-action=spin]").textContent==="Полный прокрут"');
  await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  await b.evaluate('document.querySelector("[data-tab=size]").click();{const h=document.querySelector("input[data-param=height]");h.value=88;h.dispatchEvent(new Event("input"))}document.querySelector(".dl-scene-name").value="Friend scene";document.querySelector("[data-library=save]").click()');
  await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  await b.evaluate('URL.createObjectURL=blob=>{window.sceneBlob=blob;return "blob:preview"};HTMLAnchorElement.prototype.click=function(){};document.querySelector("[data-library=export]").click()');
  const exported=await b.evaluate('sceneBlob.text().then(JSON.parse)');assert.equal(exported.name,'Friend scene');assert.equal(exported.geometry.height,88);assert.equal(exported.profile.spring.length,4);
  await b.evaluate('document.querySelector("[data-tab=phases]").click()');
  await b.screenshot(path.resolve('temp/dream-lab-site-desktop.png'));
  await b.setViewport({width:390,height:844,mobile:true});
  assert.equal(await b.evaluate('document.querySelector("#dream-lab").scrollWidth<=innerWidth'),true);
  await b.evaluate('document.querySelector(".dl-back").click()');assert.equal(await b.evaluate('document.querySelector("#dream-lab").hidden'),true);
  await b.evaluate('document.querySelector("#dream-lab-open").click()');assert.equal(await b.evaluate('document.querySelector("#dream-lab").hidden'),false);
  assert.equal(apiCalls,0);assert.equal(b.events.filter(e=>e.method==='Runtime.exceptionThrown').length,0);
 }finally{await b.close();server.closeAllConnections();await new Promise(r=>server.close(r));cleanupLibrary();}
});
