'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const sectors=require('../src/services/dreamCatcher').SECTORS;
function renderer(){const window={};vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/play/dream-wheel-test.js','utf8'),{window});return window.DreamWheelTest;}
test('test wheel changes physical widths exactly while preserving all server sector IDs',()=>{
 const wheel=renderer(),cells=wheel.layout(sectors),base=360/54;
 assert.equal(cells.length,54);assert.equal(new Set(cells.map(c=>c.index)).size,54);
 assert.ok(Math.abs(cells.reduce((n,c)=>n+c.width,0)-360)<1e-9);
 for(const [i,c]of cells.entries()){
  assert.equal(c.value,sectors[c.index]);
  if(c.value===1)assert.ok(Math.abs(c.width-base*.8)<1e-9);
  if(typeof c.value==='number'&&c.value>=10)assert.ok(Math.abs(c.width-base*1.2)<1e-9);
  if(typeof c.value==='string')assert.ok(Math.abs(c.width-base*1.3)<1e-9);
  if(i)assert.ok(Math.abs(c.start-cells[i-1].end)<1e-9);
  const state={roundId:'fixture',spinId:String(i),fromAngle:0,toAngle:(360-c.index*base)%360};
  const angle=wheel.angles(state,sectors).to;
  assert.ok(Math.abs(((c.angle+angle)%360+360)%360)<1e-7||Math.abs(((c.angle+angle)%360+360)%360-360)<1e-7,'correct server result under pointer');
 }
});
test('test motion has equal acceleration/braking time and a reproducible slow tail over half a turn',()=>{
 const wheel=renderer(),tails=new Set();
 for(let i=0;i<100;i++){
  const a=wheel.angles({roundId:'fixture',spinId:String(i),fromAngle:60,toAngle:280},sectors),distance=a.to-a.from;
  const pos=t=>wheel.position(t,distance,a.slowDegrees),velocity=t=>(pos(t+.0001)-pos(t-.0001))/.0002;
  assert.ok(Math.abs(pos(0))<1e-9);assert.ok(Math.abs(pos(8)-distance)<1e-8);
  assert.ok(velocity(0)<.1&&velocity(8)<.1);
  for(let t=.2;t<3.8;t+=.2)assert.ok(velocity(t)<velocity(t+.1));
  for(let t=4.2;t<7.8;t+=.2)assert.ok(velocity(t)>velocity(t+.1));
  assert.ok(Math.abs(pos(8)-pos(5)-a.slowDegrees)<1e-7);assert.ok(a.slowDegrees>180);
  tails.add(a.slowDegrees);assert.deepEqual(a,wheel.angles({roundId:'fixture',spinId:String(i),fromAngle:60,toAngle:280},sectors));
 }
 assert.ok(tails.size>20,'slow tail varies across spins');
});
