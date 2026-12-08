const test=require('node:test'),assert=require('node:assert/strict'),a=require('../app/frontend/plain/pages/play/crash-amounts');
test('balance presets use nice descending amounts and clamp exact integers',()=>{
 assert.deepEqual(a.presets('3400302'),['3000000','1500000','750000','300000','150000','75000']);
 assert.equal(a.presets('22000000')[0],'20000000');
 for(const balance of ['0','1','3','6','1000','999999','3400302','22000000','900719925474099300']){const values=a.presets(balance).map(BigInt);assert.equal(values.length,6);values.forEach((v,i)=>{assert.ok(v<=BigInt(balance));if(i&&v)assert.ok(v<values[i-1]);});}
 assert.equal(a.clamp('999999999999999999','3400302'),'3400302');assert.equal(a.clamp('1000','600'),'600');assert.equal(a.clamp('','300'),'');
});
