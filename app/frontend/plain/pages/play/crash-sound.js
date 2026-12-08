/* One audio graph per session. Flight modulation never allocates audio nodes. */
window.CrashSound=(()=>{
 let ctx,master,engine,engineGain,noiseBuffer,unlocked=false,lastTick=-1,lastTier=0,lastUpdate=0;
 const enabled=()=>{try{return !document.hidden&&(typeof wheelSound==='undefined'?localStorage.getItem('fbot-wheel-sound')!=='off':wheelSound.isEnabled());}catch{return false;}};
 function unlock(){
  try{
   if(!ctx){ctx=new(window.AudioContext||window.webkitAudioContext)();master=ctx.createGain();master.gain.value=0;master.connect(ctx.destination);
    engine=ctx.createOscillator();engine.type='sine';engineGain=ctx.createGain();engineGain.gain.value=0;engine.connect(engineGain);engineGain.connect(master);engine.start();
    noiseBuffer=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);const data=noiseBuffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
   }
   unlocked=true;ctx.resume()?.catch(()=>{});master.gain.setTargetAtTime(enabled()?.55:0,ctx.currentTime,.03);
  }catch{}
 }
 function tone(from,to,duration,volume=.12,delay=0,type='sine'){
  if(!ctx||!unlocked||!enabled()||ctx.state!=='running')return;
  const o=ctx.createOscillator(),g=ctx.createGain(),at=ctx.currentTime+delay;o.type=type;o.frequency.setValueAtTime(from,at);o.frequency.exponentialRampToValueAtTime(Math.max(20,to),at+duration);
  g.gain.setValueAtTime(.001,at);g.gain.linearRampToValueAtTime(volume,at+.012);g.gain.exponentialRampToValueAtTime(.001,at+duration);o.connect(g);g.connect(master);o.start(at);o.stop(at+duration+.02);o.onended=()=>{o.disconnect();g.disconnect();};
 }
 function sweep(up){
  if(!ctx||!enabled()||ctx.state!=='running')return;
  const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain(),at=ctx.currentTime;s.buffer=noiseBuffer;f.type='bandpass';f.Q.value=1.3;f.frequency.setValueAtTime(up?250:2600,at);f.frequency.exponentialRampToValueAtTime(up?3600:100,at+.65);g.gain.setValueAtTime(.001,at);g.gain.linearRampToValueAtTime(.13,at+.06);g.gain.exponentialRampToValueAtTime(.001,at+.7);s.connect(f);f.connect(g);g.connect(master);s.start();s.stop(at+.72);s.onended=()=>{s.disconnect();f.disconnect();g.disconnect();};
 }
 function cue(name){if(name==='bet')tone(450,700,.12,.1);if(name==='cancel')tone(500,300,.13,.08);if(name==='launch'){lastTier=0;lastTick=-1;sweep(true);tone(90,240,.7,.18);}if(name==='cashout'){[660,880,1320].forEach((f,i)=>tone(f,f*1.03,.22,.11,i*.065));}if(name==='crash'){sweep(false);tone(140,32,.65,.2);}}
 function update(phase,cents,seconds,visible=true){
  if(!ctx||!unlocked)return;const at=ctx.currentTime;
  master.gain.setTargetAtTime(enabled()&&visible?.55:0,at,.04);
  if(at-lastUpdate<.08)return;lastUpdate=at;
  const flying=phase==='FLYING'&&visible&&enabled();engineGain.gain.setTargetAtTime(flying?.045:0,at,.12);engine.frequency.setTargetAtTime(70+Math.min(420,Math.log2(Math.max(1,cents/100))*48),at,.14);
  if(phase==='BETTING'&&seconds>0&&seconds<=5&&seconds!==lastTick&&visible){lastTick=seconds;tone(seconds===1?950:650,seconds===1?1200:700,.09,.07);}
  const tier=[200,500,1000,2500,10000].filter(n=>cents>=n).length;
  if(flying&&tier>lastTier){lastTier=tier;tone(700+tier*90,1100+tier*90,.25,.08);}
 }
 function stop(){if(ctx){master.gain.setTargetAtTime(0,ctx.currentTime,.025);engineGain.gain.setTargetAtTime(0,ctx.currentTime,.025);}lastTick=-1;lastTier=0;}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 return {unlock,cue,update,stop};
})();
