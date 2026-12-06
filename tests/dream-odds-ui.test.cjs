const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const window={};vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/admin/dream-odds-ui.js','utf8'),{window});const {parse,recommend}=window.DreamOddsUI;
test('odds parser accepts comma and dot and rejects incomplete or excessive precision',()=>{
 for(const [text,value]of [['42,59',4259],['42.59',4259],['0',0],['100.00',10000],['',null],['1.001',null],['100.01',null],['-1',null],['NaN',null]])assert.equal(parse(text),value);
});
test('odds recommendation preserves last edited field and distributes by sector counts',()=>{
 const weights=[5259,2778,1296,741,370,185,185,186],p=Array.from(recommend(weights,0));
 assert.equal(p[0],5259);assert.equal(p.reduce((a,b)=>a+b),10000);assert.equal(weights[1]-p[1],484);assert.equal(weights[2]-p[2],226);
 const lower=p.slice();lower[0]-=1000;const restored=Array.from(recommend(lower,0));assert.equal(restored[0],4259);assert.equal(restored.reduce((a,b)=>a+b),10000);
 assert.deepEqual(weights,[5259,2778,1296,741,370,185,185,186]);
});
test('odds recommendation respects zero and 100 percent caps',()=>{
 for(let locked=0;locked<8;locked++)for(const weights of [[9999,10000,0,0,0,0,0,1],[0,0,0,0,0,0,0,0],[10000,10000,10000,10000,10000,10000,10000,10000]]){
  const p=recommend(weights,locked);assert.equal(p[locked],weights[locked]);assert.equal(p.reduce((a,b)=>a+b),10000);assert.ok(p.every(v=>Number.isInteger(v)&&v>=0&&v<=10000));
 }
 assert.equal(recommend([10000,0,0,0,0,0,0,0],0),null);
});
