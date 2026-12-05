'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {pickDreamSector,SECTORS,ODDS_VALUES}=require('../src/services/dreamCatcher');
test('weighted draw covers each exact probability bucket without changing sector IDs',()=>{
 const weights=[4259,2778,1296,741,370,185,185,186],counts=weights.map(()=>0);
 for(let ticket=0;ticket<10000;ticket++){let first=true;const index=pickDreamSector(weights,limit=>{if(first){first=false;assert.equal(limit,10000);return ticket;}return limit-1;});counts[ODDS_VALUES.indexOf(SECTORS[index])]++;}
 assert.deepEqual(counts,weights);
});
test('zero chance buckets are skipped and default mode uses all 54 equally',()=>{
 assert.equal(SECTORS[pickDreamSector([0,10000,0,0,0,0,0,0],()=>0)],2);
 for(let i=0;i<54;i++)assert.equal(pickDreamSector(null,n=>{assert.equal(n,54);return i;}),i);
});
