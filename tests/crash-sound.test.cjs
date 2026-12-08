const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
test('Crash audio reuses the flight graph and silences mute, background and exit',()=>{
 let contexts=0,oscillators=0,ctx;const gains=[],store=new Map(),document={hidden:false,addEventListener(){}};
 const param=()=>({value:0,setValueAtTime(v){this.value=v;},setTargetAtTime(v){this.value=v;},linearRampToValueAtTime(v){this.value=v;},exponentialRampToValueAtTime(v){this.value=v;}});
 const node=()=>({connect(){},disconnect(){},start(){},stop(){}});
 class AudioContext{constructor(){contexts++;ctx=this;this.currentTime=1;this.state='running';this.sampleRate=1000;this.destination={};}resume(){return Promise.resolve();}createGain(){const g={...node(),gain:param()};gains.push(g);return g;}createOscillator(){oscillators++;return {...node(),frequency:param()};}createBuffer(){return {getChannelData:()=>new Float32Array(1000)};}createBufferSource(){return node();}createBiquadFilter(){return {...node(),Q:param(),frequency:param()};}}
 const window={AudioContext};vm.runInNewContext(fs.readFileSync('app/frontend/plain/pages/play/crash-sound.js','utf8'),{window,document,localStorage:{getItem:k=>store.get(k)},Math});
 const sound=window.CrashSound;sound.unlock();sound.unlock();assert.equal(contexts,1);assert.equal(oscillators,1);
 for(let i=0;i<20;i++){ctx.currentTime+=.1;sound.update('FLYING',150,0);}assert.equal(oscillators,1);assert.ok(gains[1].gain.value>0);
 store.set('fbot-wheel-sound','off');ctx.currentTime+=1;sound.update('FLYING',150,0);sound.cue('cashout');assert.equal(gains[0].gain.value,0);assert.equal(gains[1].gain.value,0);assert.equal(oscillators,1);
 store.set('fbot-wheel-sound','on');sound.cue('cashout');assert.equal(oscillators,4);document.hidden=true;sound.cue('launch');assert.equal(oscillators,4);sound.stop();assert.equal(gains[0].gain.value,0);
});
