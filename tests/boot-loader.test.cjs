'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const express=require('express');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
const {createPlainFrontendRouter}=require('../src/http/plainFrontend');

async function fixture(t){
  const state={reads:0,images:0,posts:0,broken:false};
  const app=express();
  app.get('/api/fixture',(req,res)=>{state.reads++;setTimeout(()=>res.status(state.reads===1?503:200).json({ready:true}),250);});
  app.post('/api/fixture',(req,res)=>{state.posts++;res.sendStatus(503);});
  app.get('/picture.png',(req,res)=>{state.images++;setTimeout(()=>{if(state.broken||state.images<3)res.sendStatus(503);else res.sendFile(path.resolve('images/promo_fat.png'));},150);});
  app.get('/fixture',(req,res)=>res.type('html').send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/v2/boot-loader.js"></script></head><body><main class="mobile-screen"><h1>Fixture</h1><div id="content"></div></main><script>document.addEventListener('DOMContentLoaded',async()=>{await(await fetch('/api/fixture')).json();const img=new Image();img.src='/picture.png';img.alt='Fixture image';document.getElementById('content').append(img);});</script></body></html>`));
  app.use('/v2',createPlainFrontendRouter(path.resolve('app/frontend/plain')));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  return {state,url:'http://127.0.0.1:'+server.address().port};
}

test('loader holds the complete screen until delayed data and retried image decode; POST never retries',{skip:!findChrome()},async t=>{
  const {state,url}=await fixture(t),browser=await openBrowser();t.after(()=>browser.close());
  await browser.navigate(url+'/fixture');
  await browser.waitFor('!!document.getElementById("fbot-loader")');
  assert.equal(await browser.evaluate('document.querySelector("#fbot-loader video").poster.endsWith("/media/loader-poster.jpg")'),true);
  assert.equal(await browser.evaluate('getComputedStyle(document.querySelector("#fbot-loader")).backgroundColor'),'rgb(23, 23, 23)');
  assert.match(await browser.evaluate('getComputedStyle(document.querySelector("#fbot-loader video")).maskImage'),/radial-gradient/);
  assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".mobile-screen")).visibility'),'hidden');
  await browser.evaluate('fetch("/api/fixture",{method:"POST"}).then(()=>true)');assert.equal(state.posts,1);
  await browser.waitFor('document.getElementById("fbot-loader").hidden',15000);
  assert.equal(state.reads,2);assert.equal(state.images,3);
  assert.equal(await browser.evaluate('document.querySelector("#content img").naturalWidth>0'),true);
  assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".mobile-screen")).visibility'),'visible');
});

test('failed images keep a silent progress screen and recover automatically; videos support range delivery',{skip:!findChrome()},async t=>{
  const {state,url}=await fixture(t);state.broken=true;
  const browser=await openBrowser();t.after(()=>browser.close());
  await browser.navigate(url+'/fixture');
  await browser.waitFor('document.querySelector("#fbot-loader [role=progressbar]")');
  await new Promise(resolve=>setTimeout(resolve,5500));
  assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".mobile-screen")).visibility'),'hidden');
  assert.equal(await browser.evaluate('document.querySelectorAll("#fbot-loader button,#fbot-loader p").length'),0);
  assert.ok(Number(await browser.evaluate('document.querySelector("#fbot-loader [role=progressbar]").getAttribute("aria-valuenow")'))<100);
  await browser.screenshot(path.resolve('temp/boot-loader-preview.png'));
  state.broken=false;await browser.evaluate('window.dispatchEvent(new Event("online"))');
  await browser.waitFor('!!document.getElementById("fbot-loader") && document.getElementById("fbot-loader").hidden',15000);
  const media=await fetch(url+'/v2/media/loader-loop.mp4',{headers:{Range:'bytes=0-1023'}});
  assert.equal(media.status,206);assert.match(media.headers.get('content-type'),/video\/mp4/);
  assert.match(media.headers.get('cache-control'),/max-age=86400/);assert.equal((await media.arrayBuffer()).byteLength,1024);
});
