'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const sectors=require('../src/services/dreamCatcher').SECTORS;
function renderer(){const window={};vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/play/dream-wheel-main.js','utf8'),{window});return window.DreamWheel;}
test('Dream wheel keeps all numeric sectors equal and preserves bonus widths and server IDs',()=>{
 const wheel=renderer(),cells=wheel.layout(sectors),base=360/54;
 assert.equal(cells.length,54);assert.equal(new Set(cells.map(c=>c.index)).size,54);
 assert.ok(Math.abs(cells.reduce((n,c)=>n+c.width,0)-360)<1e-9);
 for(const [i,c]of cells.entries()){
  assert.equal(c.value,sectors[c.index]);
  const expected=typeof c.value==='string'?base*1.3:(360-2*base*1.3)/52;
  assert.ok(Math.abs(c.width-expected)<1e-9);
  if(i)assert.ok(Math.abs(c.start-cells[i-1].end)<1e-9);
  const state={roundId:'fixture',spinId:String(i),fromAngle:0,toAngle:(360-c.index*base)%360};
  const angle=wheel.angles(state,sectors).to;
  assert.ok(Math.abs(((c.angle+angle)%360+360)%360)<1e-7||Math.abs(((c.angle+angle)%360+360)%360-360)<1e-7,'correct server result under pointer');
 }
});
test('motion has continuous speed and a five-second slow finish',()=>{
 const wheel=renderer(),tails=new Set();
 for(let i=0;i<100;i++){
  const a=wheel.angles({roundId:'fixture',spinId:String(i),fromAngle:60,toAngle:280},sectors),distance=a.to-a.from;
  const pos=t=>wheel.position(t,distance,a.slowDegrees),velocity=t=>(pos(t+.0001)-pos(t-.0001))/.0002;
  assert.ok(Math.abs(pos(0))<1e-9);assert.ok(Math.abs(pos(8)-distance)<1e-8);
  assert.ok(velocity(0)<.1&&velocity(8)<.1);
  for(let t=.2;t<1;t+=.2)assert.ok(velocity(t)<velocity(t+.1));
  for(let t=1.4;t<7.8;t+=.2)assert.ok(velocity(t)>velocity(t+.1));
  assert.ok(Math.abs(pos(8)-pos(3)-a.slowDegrees)<1e-7);assert.ok(a.slowDegrees>=150&&a.slowDegrees<=210);
  for(const join of [1.2,3])assert.ok(Math.abs(velocity(join-.001)-velocity(join+.001))<.01);
  assert.ok(pos(8)-pos(7)<3,'last second travels less than half a sector');
  tails.add(a.slowDegrees);assert.deepEqual(a,wheel.angles({roundId:'fixture',spinId:String(i),fromAngle:60,toAngle:280},sectors));
 }
 assert.ok(tails.size>20,'slow tail varies across spins');
});
test('flapper stays bounded across frame rates and delayed frames and releases its animation loop',()=>{
 for(const fps of [30,60,120]){
  let nextFrame=null,cancelled=false,ticks=0;
  const window={},pin={style:{},animate(){}};
  const context={
   window,matchMedia:()=>({matches:false}),
   requestAnimationFrame:callback=>{nextFrame=callback;return 1;},
   cancelAnimationFrame:()=>{cancelled=true;},
  };
  vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/play/dream-flapper.js','utf8'),context);
  vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/play/dream-wheel-main.js','utf8'),context);
  const wheel={dataset:{sectors:JSON.stringify(sectors)},querySelector:()=>pin};
  window.DreamWheel.mount(wheel,sectors);
  const keyframes=window.DreamWheel.motion({roundId:'physics',spinId:'1',fromAngle:0,toAngle:280}).keyframes;
  const animation={playState:'running',currentTime:0,effect:{getKeyframes:()=>keyframes,getTiming:()=>({duration:8000})}};
  const stop=window.DreamWheel.animateFlapper(wheel,animation,()=>ticks++);
  let deflected=false;
  for(let time=0;time<7990;time+=1000/fps){
   animation.currentTime=time;nextFrame(time);
   const angle=Number(/rotate\(([-\d.]+)deg\)/.exec(pin.style.transform)[1]);
   assert.ok(Number.isFinite(angle)&&angle>=-32&&angle<=8);
   if(angle<-5)deflected=true;
   if(time>3000&&time<3000+1000/fps)time+=250;
  }
  assert.ok(deflected&&ticks>0);
  stop();assert.equal(cancelled,true);assert.equal(pin.style.transform,'');
 }
});
