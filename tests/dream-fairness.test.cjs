const test=require('node:test'),assert=require('node:assert/strict'),{commitment,dreamRandom}=require('../src/services/dreamFairness'),{pickDreamSector}=require('../src/services/dreamCatcher');
test('seeded draw is reproducible with bounded samples and a binding SHA256 commitment',()=>{
const seed='ab'.repeat(32),a=dreamRandom(seed,0),b=dreamRandom(seed,0);assert.match(commitment(seed),/^[a-f0-9]{64}$/);assert.notEqual(commitment(seed),commitment('cd'.repeat(32)));
for(let i=0;i<1000;i++){const x=a(54);assert.ok(x>=0&&x<54);assert.equal(x,b(54));}
assert.equal(pickDreamSector(null,dreamRandom(seed,2)),pickDreamSector(null,dreamRandom(seed,2)));
assert.notDeepEqual(Array.from({length:10},()=>a(54)),Array.from({length:10},()=>dreamRandom(seed,3)(54)));
});
