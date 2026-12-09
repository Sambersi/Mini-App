'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),express=require('express');
const {findChrome,openBrowser}=require('./helpers/chrome.cjs');
const {mountLibrary}=require('./helpers/dream-lab-library.cjs');
const sectors=require('../src/services/dreamCatcher').SECTORS;
const directory='app/frontend/plain/pages/play';

test('phase curves integrate smoothly and upper flapper grows independently of its contact end',()=>{
 const window={};for(const file of ['dream-lab-profile','dream-flapper'])vm.runInNewContext(fs.readFileSync(directory+'/'+file+'.js','utf8'),{window});
 const f=window.DreamFlapper,a=f.geometry({topScale:100}),b=f.geometry();
 assert.equal(a.tipY,b.tipY);assert.equal(a.pivot.y,b.pivot.y);assert.ok(Math.abs(Math.min(...b.outline.map(p=>p.y))/Math.min(...a.outline.map(p=>p.y))-1.1)<1e-10);
 const p=window.DreamLabProfile,profile=p.normalize();assert.equal(profile.spring.length,4);
 assert.throws(()=>p.normalize({...profile,times:[0,2,1,3,4,5]}));assert.throws(()=>p.normalize({...profile,spring:[-1,420,420,420]}));
 for(let t=.02;t<9;t+=.02){const v=(p.position(t+.001,profile)-p.position(t-.001,profile))/.002;assert.ok(v>=-.001&&v<=501);}
 assert.equal(p.position(9,profile),p.position(12,profile));
});

test('flapper uses a fixed rim pivot, a smaller proportional outline and lower-body contact',()=>{
 const window={};vm.runInNewContext(fs.readFileSync(directory+'/dream-flapper.js','utf8'),{window});
 vm.runInNewContext(fs.readFileSync(directory+'/dream-wheel-main.js','utf8'),{window});
 const f=window.DreamFlapper,g=f.geometry(),p=g.p;
 assert.equal(g.pivot.x,500);assert.equal(g.pivot.y,500-474);
 assert.equal(p.height,72);assert.ok(Math.abs(p.width/p.height-60/105)<1e-12);
 const contactY=500-p.pinOrbit;
 assert.ok((contactY-g.pivot.y)/(g.tipY-g.pivot.y)>.5,'pins hit lower half');
 assert.ok(g.tipY-contactY>2*p.pinRadius,'contact is deeper than the tip');
 assert.throws(()=>f.normalize({pinRadius:100}));assert.throws(()=>f.normalize({height:NaN}));
 const pointer={style:{}},wheel={querySelector:()=>pointer};let hits=0;
 const solver=f.createSolver(wheel,window.DreamWheel.layout(sectors),()=>hits++);
 let min=0,max=0;
 for(let frame=0;frame<1200;frame++){
  const state=solver.step(frame*.1,1/60);min=Math.min(min,state.angle);max=Math.max(max,state.angle);
  assert.equal(state.geometry.pivot.x,g.pivot.x);assert.equal(state.geometry.pivot.y,g.pivot.y);
  assert.ok(Number.isFinite(state.angle)&&Math.abs(state.angle)<=28);
 }
 assert.ok(hits>=15,'physical contacts occur across sector boundaries');assert.ok(min<-5&&max<8,'stable deflection with restrained rebound');
});

test('stopping on a pin releases the flapper and returns it exactly to its initial tilt',()=>{
 const window={};for(const file of ['dream-flapper','dream-wheel-main'])vm.runInNewContext(fs.readFileSync(directory+'/'+file+'.js','utf8'),{window});
 const pointer={style:{}},wheel={querySelector:()=>pointer},slots=window.DreamWheel.layout(sectors),solver=window.DreamFlapper.createSolver(wheel,slots);
 solver.step(-slots[0].start-2,1/60);const rotation=-slots[0].start;
 assert.ok(Math.abs(solver.step(rotation,1/60).angle)>5,'pin holds a deflection before stopping');
 for(let i=0;i<24;i++)solver.step(rotation,1/60,{spring:20,damping:100});
 assert.equal(pointer.style.transform,'rotate(0.000deg)','even extreme phase physics cannot leave it stuck');
});

test('Dream Lab is local, keeps its pivot fixed, supports precise controls and saved scenes',{skip:!findChrome(),timeout:60000},async()=>{
 const app=express();const cleanupLibrary=mountLibrary(app);let apiCalls=0;
 app.use('/api',(q,r)=>{apiCalls++;r.sendStatus(500);});
 app.get('/v2/pages/play/',(q,r)=>r.send(fs.readFileSync(directory+'/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,s=>/src="dream-(?:flapper|lab|lab-profile|lab-library)\.js/.test(s)?s:'')));
 app.use('/v2',express.static(path.resolve('app/frontend/plain')));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const b=await openBrowser({viewport:{width:320,height:568,mobile:true},initScript:'Object.defineProperty(crypto,"randomUUID",{value:undefined});window.labAudio={start:0,tick:0,reward:0};window.wheelSound={unlock(){},isEnabled(){return true},setEnabled(){},start(){labAudio.start++},tick(){labAudio.tick++},reward(){labAudio.reward++}};'});
 const url='http://127.0.0.1:'+server.address().port+'/v2/pages/play/';
 const scene='document.querySelector("#dream-lab iframe").contentWindow';
 try{
  await b.navigate(url);await b.waitFor('document.querySelector("#dream-lab")');
  assert.equal(await b.evaluate('document.querySelector("#dream-lab iframe").hasAttribute("src")'),false,'lazy scene');
  await b.evaluate('document.querySelector("#dream-lab-open").click()');
  await b.waitFor(scene+'.document.querySelector(".dc-mount-anchor")');
  await b.waitFor(scene+'.document.querySelector(".dl-debug polygon")');
  await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  await b.evaluate('window.readScenes=()=>fetch("/dream-lab-api/project",{headers:{Authorization:"Bearer "+localStorage.getItem("dream-lab-project-v1")}}).then(r=>r.json())');
  assert.equal(await b.evaluate('document.querySelectorAll(".dl-control").length'),12);
  await b.evaluate('{document.querySelector("[data-tab=size]").click();const h=document.querySelector("input[data-param=height]");h.value=80;h.dispatchEvent(new Event("input"));h.closest(".dl-control").querySelector(".dl-reset").click()}');
  assert.equal(await b.evaluate('Number(document.querySelector("input[data-param=height]").value)'),72);
  await b.evaluate('document.querySelector("[data-tab=phases]").click()');
  assert.equal(await b.evaluate('document.querySelector(".dl-timeline").hidden'),false);
  await b.evaluate('window.labTicks=0;addEventListener("message",e=>{if(e.data?.type==="dream-lab-tick")labTicks++});document.querySelector("[data-action=spin]").click()');
  await b.waitFor('labTicks>5');
  await b.evaluate('document.querySelector("[data-action=spin]").click()');
  await b.waitFor('document.querySelector("[data-action=spin]").textContent==="Полный прокрут"');
  const stoppedRotation=await b.evaluate(scene+'.document.querySelector(".dc-disc").style.transform');
  await b.evaluate('new Promise(r=>setTimeout(r,150))');
  assert.equal(await b.evaluate(scene+'.document.querySelector(".dc-disc").style.transform'),stoppedRotation);
  await b.evaluate('document.querySelector("[data-action=spin]").click()');
  await b.waitFor('document.querySelector("[data-action=spin]").textContent==="Остановить"');
  await b.waitFor('document.querySelector("[data-action=spin]").textContent==="Полный прокрут"',11000);
  await b.evaluate('{const n=document.querySelector("[data-kind=time]");n.value=2;n.dispatchEvent(new Event("change",{bubbles:true}))}');
  assert.equal(await b.evaluate('document.querySelector(".dl-custom").checked'),true);
  await b.evaluate('{const seek=document.querySelector(".dl-seek");seek.value=4;seek.dispatchEvent(new Event("input"))}');
  await b.waitFor('document.querySelector(".dl-timeline output").textContent.startsWith("4.00")');
  assert.equal(await b.evaluate('labAudio.start'),2);assert.ok(await b.evaluate('labAudio.tick>5&&labAudio.reward===1'));
  await b.evaluate('document.querySelector(".dl-profile-reset").click()');
  assert.equal(await b.evaluate('document.querySelector("#dream-lab").scrollWidth<=innerWidth'),true);
  assert.equal(await b.evaluate('document.querySelector("input[data-param=axisX]")'),null);
  await b.evaluate('document.querySelector("[data-tab=position]").click();document.querySelector("input[data-param=axisY]").closest(".dl-control").querySelector(".dl-control-top").lastElementChild.click()');
  await b.waitFor(`${scene}.document.querySelector('.dc-pointer circle').getAttribute('cy')==='0'`);
  await b.evaluate('document.querySelector(".dl-undo").click()');
  await b.waitFor(`${scene}.document.querySelector('.dc-pointer circle').getAttribute('cy')==='25'`);
  await b.evaluate('document.querySelector(".dl-redo").click()');
  await b.waitFor(`${scene}.document.querySelector('.dc-pointer circle').getAttribute('cy')==='0'`);
  await b.evaluate('document.querySelector(".dl-undo").click();document.querySelector("[data-tab=physics]").click();{const p=document.querySelector("[data-physics=spring]");p.value=900;p.dispatchEvent(new Event("change",{bubbles:true}))}');
  assert.equal(await b.evaluate('Number(document.querySelector("[data-physics=spring]").value)'),900);
  await b.evaluate('document.querySelector(".dl-undo").click()');
  assert.equal(await b.evaluate('Number(document.querySelector("[data-physics=spring]").value)'),420);
  // Compare SVG screen coordinates, including CSS transforms, not just stored settings.
  const pivot=()=>b.evaluate(`(()=>{const w=${scene},d=w.document,p=d.querySelector('.dc-pointer circle'),a=d.querySelector('.dc-mount-anchor'),pt=n=>new w.DOMPoint(+n.getAttribute('cx'),+n.getAttribute('cy')).matrixTransform(n.getScreenCTM()),x=pt(p),y=pt(a);return {distance:Math.hypot(x.x-y.x,x.y-y.y),x:x.x,y:x.y}})()`);
  const before=await pivot();assert.ok(before.distance<.05);
  await b.evaluate('document.querySelector("[data-action=play]").click()');
  await b.waitFor(`Math.abs(parseFloat(${scene}.document.querySelector('.dc-pointer').style.transform.slice(7)))>5`);
  const after=await pivot();assert.ok(after.distance<.05);assert.ok(Math.hypot(after.x-before.x,after.y-before.y)<.01,'no whole-flapper translation');
  await b.evaluate('document.querySelector("[data-action=pause]").click();const r=document.querySelector(".dl-rotation");r.value=120;r.dispatchEvent(new Event("input"))');
  await b.waitFor('document.querySelector(".dl-transport output").textContent.startsWith("120.0")');
  await b.evaluate('document.querySelector("[data-tab=size]").click();const p=document.querySelector(".dl-precision select");p.value="0.01";p.dispatchEvent(new Event("change",{bubbles:true}));const n=document.querySelector("input[type=number][data-param=height]");n.value="75.23";n.dispatchEvent(new Event("input"));');
  await b.waitFor(`parseFloat(${scene}.document.querySelector('.dc-pointer').style.height)===7.523`);
  assert.ok((await pivot()).distance<.05);
  assert.equal(await b.evaluate('Number(document.querySelector(".dl-rotation").value)'),120,'geometry does not reset wheel angle');
  for(const [name,value]of [['axisY',27],['offsetX',2],['offsetY',1],['pinRadius',8],['pinOrbit',440]]){
   await b.evaluate(`{const n=document.querySelector('input[type=number][data-param=${name}]');n.value=${value};n.dispatchEvent(new Event('input'))}`);
  }
  await b.waitFor(`${scene}.document.querySelector('.dc-pointer circle').getAttribute('cy')==='27'`);
  assert.ok((await pivot()).distance<.05,'custom axis stays on its mounting point');
  await b.evaluate('document.querySelector("[data-library=save]").click()');await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  const saved=await b.evaluate('readScenes().then(d=>d.scenes[0])');
  assert.equal(saved.geometry.height,75.23);assert.equal(saved.rotation,120);assert.equal(saved.version,1);
  await b.evaluate('document.querySelector("[data-library=copy]").click()');await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  await b.evaluate('document.querySelector(".dl-scene-name").value="Copy 02";document.querySelector("[data-library=save]").click()');await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  assert.equal(await b.evaluate('readScenes().then(d=>d.scenes[1].name)'),'Copy 02');
  // Elastic adjustment must stop on cancel and window blur, preserving its final value.
  await b.evaluate('{const e=document.querySelector("input[data-param=height]").closest(".dl-control").querySelector(".dl-elastic");e.value=50;e.dispatchEvent(new Event("input"))}');
  await b.waitFor('Number(document.querySelector("input[type=number][data-param=height]").value)>75.3');
  await b.evaluate('document.querySelector("input[data-param=height]").closest(".dl-control").querySelector(".dl-elastic").dispatchEvent(new Event("pointercancel"))');
  const stopped=await b.evaluate('document.querySelector("input[type=number][data-param=height]").value');
  await b.evaluate('new Promise(r=>setTimeout(r,150))');
  assert.equal(await b.evaluate('document.querySelector("input[type=number][data-param=height]").value'),stopped);
  assert.equal(await b.evaluate('document.querySelector("input[data-param=height]").closest(".dl-control").querySelector(".dl-elastic").value'),'0');
  await b.evaluate('{const e=document.querySelector("input[data-param=height]").closest(".dl-control").querySelector(".dl-elastic");e.value=-50;e.dispatchEvent(new Event("input"));dispatchEvent(new Event("blur"))}');
  assert.equal(await b.evaluate('document.querySelector("input[data-param=height]").closest(".dl-control").querySelector(".dl-elastic").value'),'0');
  // Preview remains pinned while the settings scroll on a small phone.
  await b.evaluate('document.querySelector("#dream-lab").scrollTop=900');
  assert.ok(Math.abs(await b.evaluate('document.querySelector(".dl-preview").getBoundingClientRect().top'))<1);
  await b.screenshot(path.resolve('temp/dream-lab-mobile.png'));
  await b.evaluate('document.querySelector("[data-library=save]").click()');await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  await b.evaluate('document.querySelector(".dl-back").click()');
  assert.equal(await b.evaluate('document.querySelector("#dream-lab").hidden'),true);
  await b.navigate(url);await b.waitFor('document.querySelector("#dream-lab")');
  await b.evaluate('document.querySelector("#dream-lab-open").click()');await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  await b.evaluate('window.readScenes=()=>fetch("/dream-lab-api/project",{headers:{Authorization:"Bearer "+localStorage.getItem("dream-lab-project-v1")}}).then(r=>r.json())');
  await b.evaluate(`[...document.querySelectorAll('[data-open]')].find(b=>b.dataset.open===${JSON.stringify(saved.id)}).click()`);
  await b.waitFor(scene+'.document.querySelector(".dc-mount-anchor")');
  assert.equal(await b.evaluate('Number(document.querySelector("input[type=number][data-param=height]").value)'),75.23);
  // Reject an out-of-range import without changing existing scenes.
  await b.evaluate(`(async()=>{const data=${JSON.stringify(saved)};data.geometry.pinRadius=999;const f=document.querySelector('.dl-library-file'),dt=new DataTransfer();dt.items.add(new File([JSON.stringify(data)],'bad.json',{type:'application/json'}));f.files=dt.files;f.dispatchEvent(new Event('change'));})()`);
  await b.waitFor('document.querySelector(".dl-library-message").textContent.includes("pinRadius")');
  assert.equal(await b.evaluate('readScenes().then(d=>d.scenes.length)'),2);
  await b.evaluate(`const data=${JSON.stringify(saved)},f=document.querySelector('.dl-library-file'),dt=new DataTransfer();dt.items.add(new File([JSON.stringify(data)],'good.json',{type:'application/json'}));f.files=dt.files;f.dispatchEvent(new Event('change'));`);
  await b.waitFor('readScenes().then(d=>d.scenes.length===3)');
  await b.evaluate('window.originalURL=URL.createObjectURL;URL.createObjectURL=blob=>{window.exportedBlob=blob;return originalURL(blob)};HTMLAnchorElement.prototype.click=function(){};document.querySelector("[data-library=export]").click()');
  const exported=await b.evaluate('exportedBlob.text().then(JSON.parse)');assert.deepEqual(exported.geometry,saved.geometry);
  await b.evaluate('document.querySelector("[data-library=delete]").click()');await b.evaluate('document.querySelector(".dl-library-decision button").click()');await b.waitFor('!document.querySelector("[data-library=save]").disabled');
  assert.equal(await b.evaluate('readScenes().then(d=>d.scenes.length)'),2);
  await b.evaluate('document.querySelector("[data-library=baseline]").click()');
  assert.equal(await b.evaluate('Number(document.querySelector("input[type=number][data-param=height]").value)'),72);
  assert.equal(await b.evaluate('document.querySelectorAll(".dl-library-items .is-active").length'),0);
  await b.setViewport({width:1280,height:800,mobile:false});
  await b.evaluate('document.querySelector("[data-tab=phases]").click()');
  await b.screenshot(path.resolve('temp/dream-lab-phases.png'));
  await b.screenshot(path.resolve('temp/dream-lab-desktop.png'));
  assert.equal(apiCalls,0,'no money, state or betting API traffic');
  assert.equal(b.events.filter(e=>e.method==='Runtime.exceptionThrown').length,0,'no browser exceptions');
 }finally{await b.close();server.closeAllConnections();await new Promise(r=>server.close(r));cleanupLibrary();}
});
