const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),fs=require('fs'),path=require('path');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
test('admin edits eight Dream percentages with confirmation in one panel',{skip:!findChrome()},async()=>{
const app=express();app.use(express.json());let saved=[];let settings={version:'1',enabled:false,weights:[4259,2778,1296,741,370,185,185,186]};
app.get('/api/admin/tech/overview',(q,r)=>r.json({canEditWheels:true}));
app.get('/api/admin/tech/dream-odds',(q,r)=>r.json(settings));
app.put('/api/admin/tech/dream-odds',(q,r)=>{saved.push(q.body);settings={...q.body,version:'2'};r.json(settings);});
app.get('/v2/pages/admin/',(q,r)=>r.send(fs.readFileSync('app/frontend/plain/pages/admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,t=>/src="/.test(t)&&!t.includes('boot-loader')?t:'')));
app.use('/api',(q,r)=>r.json({items:[],total:0}));
app.use('/v2',express.static(path.resolve('app/frontend/plain')));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const b=await openBrowser({blockedUrls:['*telegram.org/*'],initScript:'window.Telegram={WebApp:{initData:"fixture"}};sessionStorage.setItem("fbot-tech-session","fixture");'});
try{
await b.navigate('http://127.0.0.1:'+server.address().port+'/v2/pages/admin/');
await b.waitFor('document.getElementById("tech-layout")&&!document.getElementById("tech-layout").classList.contains("hidden")');
await b.evaluate('document.querySelector("[data-tech=manage]").click()');
await b.waitFor('[...document.querySelectorAll("button")].some(b=>b.textContent==="Dream Catcher — шансы")');
await b.evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Dream Catcher — шансы").click()');
await b.waitFor('document.querySelectorAll("#tech-detail-body input[name^=chance]").length===8');
for(const [width,height] of [[320,568],[430,900]]){
 await b.setViewport({width,height,mobile:true});
 await b.waitFor('document.querySelector("#tech-workspace").getBoundingClientRect().height>innerHeight*.6');
 assert.ok(await b.evaluate('document.querySelector("#tech-detail-body").getBoundingClientRect().height')>height*.4);
 assert.equal(await b.evaluate('document.querySelector("#tech-detail-body").scrollWidth<=document.querySelector("#tech-detail-body").clientWidth+1'),true);
 await b.screenshot(path.resolve(`temp/dream-odds-panel-${width}x${height}.png`));
}
await b.evaluate('(()=>{const e=document.querySelector("input[name=chance0]");e.value="52,59";e.dispatchEvent(new Event("input",{bubbles:true}));})()');
assert.equal(await b.evaluate('document.querySelector(".dream-odds-total").textContent.includes("110.00%")'),true);
await b.evaluate('document.querySelector("#tech-detail-body form").requestSubmit()');
assert.equal(saved.length,0);assert.equal(await b.evaluate('document.querySelector("#tech-detail-body .tech-inline-error").textContent.includes("100%")'),true);
await b.setViewport({width:320,height:568,mobile:true});
assert.equal(await b.evaluate('document.querySelector("#tech-detail-body").scrollWidth<=document.querySelector("#tech-detail-body").clientWidth+1'),true);
await b.setViewport({width:430,height:900,mobile:true});
assert.equal(await b.evaluate('document.querySelector("input[name=chance0]").parentElement.querySelector(".dream-odds-accept").hidden'),true);
assert.equal(await b.evaluate('document.querySelector("input[name=chance1]").parentElement.querySelector(".dream-odds-ghost").textContent.includes("22.94%")'),true);
await b.evaluate('document.querySelector("input[name=chance1]").parentElement.querySelector(".dream-odds-accept").click()');
assert.equal(await b.evaluate('document.querySelector("input[name=chance0]").value'),'52,59');
await b.evaluate('[...document.querySelectorAll("#tech-detail-body button")].find(b=>b.textContent==="Выровнять остальные до 100%").click()');
assert.equal(await b.evaluate('document.querySelector(".dream-odds-total").textContent.includes("100.00% ✓")'),true);
await b.evaluate('(()=>{const e=document.querySelector("input[name=chance0]");e.value="42,59";e.dispatchEvent(new Event("input",{bubbles:true}));})()');
assert.equal(await b.evaluate('document.querySelector(".dream-odds-total").textContent.includes("90.00%")'),true);
await b.screenshot(path.resolve('temp/dream-odds-recommendations.png'));
await b.evaluate('[...document.querySelectorAll("#tech-detail-body button")].find(b=>b.textContent==="Выровнять остальные до 100%").click()');
assert.equal(saved.length,0,'recommendations do not save automatically');
await b.evaluate('document.querySelector("#tech-detail-body input[type=checkbox]").checked=true;document.querySelectorAll("#tech-detail-body input[name^=chance]").forEach((e,i)=>e.value=i===0?"100,00":"0,00");document.querySelector("#tech-detail-body form").requestSubmit()');
await b.waitFor('[...document.querySelectorAll("#tech-detail-footer button")].some(b=>b.textContent==="Подтвердить")');
await b.evaluate('[...document.querySelectorAll("#tech-detail-footer button")].find(b=>b.textContent==="Подтвердить").click()');
await b.waitFor('document.querySelectorAll("#tech-detail-body input[name^=chance]").length===8');
assert.equal(saved.length,1);assert.deepEqual(saved[0],{version:'1',enabled:true,weights:[10000,0,0,0,0,0,0,0]});
assert.equal(await b.evaluate('document.querySelector("#tech-detail-body input[name=chance0]").value'),'100.00');
assert.equal(await b.evaluate('document.querySelector(".dream-odds-notice").textContent.includes("сохранены")'),true);
await b.evaluate('document.querySelector("#tech-detail-close").click();[...document.querySelectorAll("button")].find(b=>b.textContent==="Dream Catcher — шансы").click()');
await b.waitFor('document.querySelector("#tech-detail-body input[name=chance0]")?.value==="100.00"');
await b.screenshot(path.resolve('temp/dream-odds-admin.png'));
}catch(e){console.log(JSON.stringify(b.events.filter(x=>x.method==='Runtime.exceptionThrown')));throw e;}finally{await b.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
