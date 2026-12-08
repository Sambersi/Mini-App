const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('bonus sound respects mute/background and reuses the short noise buffer',()=>{
 const counts={tones:0,air:0,buffers:0};
 const param=()=>({value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}});
 const node=()=>({connect(n){return n;},disconnect(){},gain:param(),frequency:param(),start(){},stop(){this.onended?.();}});
 class Audio{
  constructor(){this.state='running';this.sampleRate=8000;this.currentTime=0;this.destination=node();}
  createGain(){return node();}createOscillator(){counts.tones++;return node();}
  createBufferSource(){counts.air++;return node();}createBiquadFilter(){return node();}
  createBuffer(channels,length){counts.buffers++;return {getChannelData:()=>new Float32Array(length)};}
 }
 const context=vm.createContext({window:{AudioContext:Audio,addEventListener(){}},document:{hidden:false},localStorage:{getItem(){return 'on';},setItem(){}},performance:{now:()=>1000}});
 vm.runInContext(fs.readFileSync('app/frontend/plain/wheel-sound.js','utf8'),context);
 const sound=vm.runInContext('wheelSound',context);sound.unlock();sound.bonus(7);sound.whoosh();sound.whoosh();
 assert.ok(counts.tones>0);assert.equal(counts.air,2);assert.equal(counts.buffers,1);
 const before={...counts};sound.setEnabled(false);sound.bonus(2);sound.whoosh();assert.deepEqual(counts,before);
 sound.setEnabled(true);context.document.hidden=true;sound.bonus(7);sound.whoosh();assert.deepEqual(counts,before);
});
