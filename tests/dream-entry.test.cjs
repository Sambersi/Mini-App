const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),path=require('node:path'),fs=require('node:fs');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('Dream entry waits for data and decoded character on mobile and desktop, and recovers from failures',{skip:!findChrome(),timeout:90000},async()=>{
 const app=express();let failState=false;
 app.get('/v2/pages/play/',(q,r)=>r.send(fs.readFileSync('app/frontend/plain/pages/play/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,t=>/src="(?:[^" ]*\/)?(?:auth-fetch|wheel-sound|dream-ui|dream-history-details|dream-entry|dream-live-bets|dream-flapper|dream-wheel-main|dream-sector-result|dream-character|play)\.js/.test(t)?t:'')));
 app.get('/v2/media/dream/:name',(q,r)=>setTimeout(()=>r.sendFile(path.resolve('app/frontend/plain/media/dream/'+q.params.name)),1200));
 app.get('/api/v2/dream/state',(q,r)=>setTimeout(()=>failState?r.status(503).json({error:'UNAVAILABLE'}):r.json({serverNow:Date.now(),roundId:'fixture',phase:'WAITING',deadline:0,multiplier:'1',spinId:'0',sectorIndex:0,fromAngle:0,toAngle:0,balance:'100000',bets:[],lastBets:[],sectors:require('../src/services/dreamCatcher').SECTORS,history:[]}),600));
 app.get('/api/v2/dream/bets',(q,r)=>r.json({items:[],next:null}));app.use('/v2',express.static(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url='http://127.0.0.1:'+server.address().port+'/v2/pages/play/';
 try{
  for(const [width,height,mobile]of [[320,568,true],[375,667,true],[430,900,true],[1280,800,false]]){
   const b=await openBrowser({viewport:{width,height,mobile}});
   try{
    await b.navigate(url);await b.waitFor('document.querySelector("#dream")');
    await b.evaluate('document.querySelector("#dream-open").click()');
    assert.equal(await b.evaluate('document.querySelector(".dc-entry-loader").hidden'),false);
    assert.equal(await b.evaluate('document.querySelector(".dc-entry-loader video").poster.endsWith("/media/loader-poster.jpg")'),true);
    assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-entry-loader")).backgroundColor'),'rgb(23, 23, 23)');
    assert.match(await b.evaluate('getComputedStyle(document.querySelector(".dc-entry-loader video")).maskImage'),/radial-gradient/);
    assert.match(await b.evaluate('getComputedStyle(document.querySelector(".dc-hub")).backgroundImage'),/gradient/);
    assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-hub img")).visibility'),'hidden');
    assert.equal(await b.evaluate('document.querySelector(".dc-hub img").src.includes("dream-logo.png")'),false);
    assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-inner")).visibility'),'hidden');
    await b.waitFor('document.querySelector(".dc-entry-loader").hidden');
    assert.equal(await b.evaluate('document.querySelector(".dc-character").classList.contains("is-ready")'),true);
    assert.equal(await b.evaluate('document.querySelector("#dream").scrollWidth<=innerWidth'),true);
    await b.evaluate('document.querySelector(".dc-back").click();document.querySelector("#dream-open").click()');
    await b.waitFor('document.querySelector(".dc-entry-loader").hidden');
    assert.equal(await b.evaluate('document.querySelector(".dc-character").dataset.clip'),'idle');
   }finally{await b.close();}
  }
  failState=true;const b=await openBrowser({blockedUrls:['*pocket-loop.png','*loader-loop.mp4']});
  try{
   await b.navigate(url);await b.waitFor('document.querySelector("#dream")');await b.evaluate('document.querySelector("#dream-open").click()');
   await b.waitFor('!document.querySelector(".dc-entry-error").hidden');
   await b.evaluate('document.querySelector(".dc-entry-back").click()');assert.equal(await b.evaluate('document.querySelector("#dream").hidden'),true);
   await b.evaluate('document.querySelector("#dream-open").click()');await b.waitFor('!document.querySelector(".dc-entry-error").hidden');
   failState=false;await b.evaluate('document.querySelector(".dc-entry-retry").click()');
   await b.waitFor('document.querySelector(".dc-entry-loader").hidden');
   assert.equal(await b.evaluate('document.querySelector(".dc-hub").classList.contains("dc-hub--fallback")'),true);
   assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".dc-hub img")).visibility'),'visible');
   assert.equal(await b.evaluate('document.querySelector(".dc-hub img").src.includes("/dream-fallback.png?v=")'),true);
  }finally{await b.close();}
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
