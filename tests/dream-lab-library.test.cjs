'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path'),fs=require('node:fs');
const {mountLibrary}=require('./helpers/dream-lab-library.cjs');
const {createDreamLabStore}=require('../src/services/dreamLabLibrary');
const {createPlainFrontendRouter}=require('../src/http/plainFrontend');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
const flapper=require('../app/frontend/plain/pages/play/dream-flapper');
const profile=require('../app/frontend/plain/pages/play/dream-lab-profile');
const scene=(id='first')=>({version:1,id,name:'Test scene',geometry:{...flapper.defaults},profile:profile.normalize(),rotation:120,speed:30,debug:true});
async function fixture(){const app=express(),cleanup=mountLibrary(app);app.use('/v2',createPlainFrontendRouter(path.resolve('app/frontend/plain')));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;return {base,cleanup,close:async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));cleanup();}};}
test('server library persists on disk, isolates project keys, validates data and rejects concurrent stale writes',async()=>{
 const f=await fixture();
 const req=(url,method='GET',token,body,extra={})=>fetch(f.base+'/dream-lab-api/'+url,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...extra},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)});
 try{
  assert.equal((await req('project')).status,401);
  const project=await req('projects','POST').then(r=>r.json()),other=await req('projects','POST').then(r=>r.json());
  assert.equal(project.revision,0);assert.equal((await req('project','GET','ab'.repeat(32))).status,404);
  assert.equal((await req('project','GET',project.token,undefined,{Origin:'https://outside.invalid'})).status,403);
  assert.equal((await req('project','PUT',project.token,'{')).status,400);
  assert.equal((await req('project','PUT',project.token,{revision:0,scenes:[{...scene(),geometry:{...flapper.defaults,pinRadius:999}}]})).status,400);
  assert.equal((await req('project','PUT',project.token,{revision:0,scenes:[scene(),scene()]})).status,400);
  assert.equal((await req('project','PUT',project.token,{revision:0,scenes:[scene()]})).status,200);
  const replies=await Promise.all(['One','Two'].map(name=>req('project','PUT',project.token,{revision:1,scenes:[{...scene(),name}]})));
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  const restored=await createDreamLabStore(f.cleanup.directory).read(project.token);assert.equal(restored.revision,2);assert.ok(['One','Two'].includes(restored.scenes[0].name));
  assert.equal((await req('project','GET',other.token).then(r=>r.json())).scenes.length,0);
  assert.equal(fs.readdirSync(f.cleanup.directory).length,2);assert.ok(fs.readdirSync(f.cleanup.directory).every(name=>!name.includes(project.token)));
  assert.equal((await req('project','PUT',project.token,{revision:0,scenes:[]})).status,409);
  assert.equal((await req('project','PUT',project.token,{revision:2,scenes:[]})).status,200);
  assert.equal((await createDreamLabStore(f.cleanup.directory).read(project.token)).scenes.length,0);
 }finally{await f.close();}
});
test('two browsers share saved variants, keep draft edits and recover a conflict as a separate copy',{skip:!findChrome(),timeout:45000},async()=>{
 const f=await fixture(),a=await openBrowser(),b=await openBrowser();
 const site=f.base+'/v2/pages/play/dream-lab.html';
 const ready=browser=>browser.waitFor('document.querySelector("[data-library=save]")&&!document.querySelector("[data-library=save]").disabled');
 const edit=(browser,name,height)=>browser.evaluate(`{document.querySelector('.dl-scene-name').value=${JSON.stringify(name)};document.querySelector('.dl-scene-name').dispatchEvent(new Event('input'));const h=document.querySelector('input[data-param=height]');h.value=${height};h.dispatchEvent(new Event('input'));}`);
 const save=async browser=>{await browser.evaluate('document.querySelector("[data-library=save]").click()');await ready(browser);};
 try{
  await a.navigate(site);await ready(a);await edit(a,'Original',80);await save(a);
  const shared=await a.evaluate('location.href');await b.navigate(shared);await ready(b);
  assert.equal(await b.evaluate('Number(document.querySelector("input[data-param=height]").value)'),80);
  assert.equal(await b.evaluate('document.querySelector("[data-scene=rename]")'),null);
  await edit(a,'From first browser',81);await save(a);
  await edit(b,'From friend',82);await save(b);
  await b.waitFor('!document.querySelector(".dl-library-decision").hidden');
  assert.equal(await b.evaluate('Number(document.querySelector("input[data-param=height]").value)'),82,'conflict preserves draft');
  await b.evaluate('document.querySelector(".dl-library-decision button").click()');await ready(b);
  await a.evaluate('document.querySelector("[data-library=refresh]").click()');await ready(a);
  assert.equal(await a.evaluate('document.querySelectorAll("[data-open]").length'),2);
  assert.equal(await a.evaluate('Number(document.querySelector("input[data-param=height]").value)'),81);
  await edit(b,'Draft name',83);
  await b.evaluate('document.querySelector("[data-open]").click()');await b.waitFor('!document.querySelector(".dl-library-decision").hidden');
  await b.evaluate('document.querySelectorAll(".dl-library-decision button")[2].click()');assert.equal(await b.evaluate('document.querySelector(".dl-scene-name").value'),'Draft name');
  await b.evaluate('document.querySelector("[data-open]").click()');await ready(b);
  await b.evaluate('document.querySelector(".dl-library-decision button").click()');await ready(b);
  assert.equal(await b.evaluate('document.querySelector(".dl-scene-name").value'),'From first browser');
  await a.navigate(shared);await ready(a);assert.equal(await a.evaluate('document.querySelectorAll("[data-open]").length'),2,'server variants survive a fresh page');
  await a.screenshot(path.resolve('temp/dream-lab-server-library.png'));
 }finally{await a.close();await b.close();await f.close();}
});
test('legacy local variants migrate explicitly to server and remain backed up locally',{skip:!findChrome()},async()=>{
 const f=await fixture(),legacy=scene('legacy'),b=await openBrowser({initScript:'localStorage.setItem("dream-lab-scenes-v1",'+JSON.stringify(JSON.stringify([legacy]))+');'});
 try{
  await b.navigate(f.base+'/v2/pages/play/dream-lab.html');await b.waitFor('document.querySelector("[data-library=legacy]")&&!document.querySelector("[data-library=legacy]").hidden');
  await b.evaluate('document.querySelector("[data-library=legacy]").click()');await b.waitFor('document.querySelectorAll("[data-open]").length===1');
  assert.equal(await b.evaluate('JSON.parse(localStorage.getItem("dream-lab-scenes-v1")).length'),1);
  assert.equal(await b.evaluate('document.querySelector("[data-library=legacy]").hidden'),true);
 }finally{await b.close();await f.close();}
});
