(() => {
 'use strict';
 const wheel=document.querySelector('.dc-wheel'),stage=document.querySelector('.dc-stage'),debug=document.querySelector('.dl-debug');
 // Stable logical sector IDs shared with the live renderer, not a second wheel drawing.
 const counts=[23,15,7,4,2,1,1,1],initial=[...counts],values=[1,2,5,10,20,40,'m2','m7'],sectors=[];
 for(let n=0;n<54;n++){let best=0;for(let i=1;i<counts.length;i++)if(counts[i]/initial[i]>counts[best]/initial[best])best=i;sectors.push(values[best]);counts[best]--;}
 let params={...DreamFlapper.defaults},rotation=0,running=false,speed=30,last=0,showDebug=true,drag=null,enabled=false,raf=0,spin=null,spinId=0,profile=DreamLabProfile.normalize(),clip={elapsed:0,from:0,distance:1440,slowDegrees:180};
 function resize(){wheel.style.width=Math.min(stage.clientWidth,stage.clientHeight)*params.wheelScale/100+'px';}
 resize();DreamWheel.mount(wheel,sectors);let solver=DreamFlapper.createSolver(wheel,DreamWheel.layout(sectors),()=>{if(running)parent.postMessage({type:'dream-lab-tick'},location.origin);});
 let drawnGeometry=null,drawnRotation=null,drawnAngle=null,drawnDebug=null;
 function draw(state){
  if(drawnGeometry===state.geometry&&drawnRotation===rotation&&Math.abs(drawnAngle-state.angle)<.001&&drawnDebug===showDebug)return;
  drawnGeometry=state.geometry;drawnRotation=rotation;drawnAngle=state.angle;drawnDebug=showDebug;
  wheel.querySelector('.dc-disc').style.transform='rotate('+rotation+'deg)';if(!showDebug){debug.replaceChildren();return;}
  const g=state.geometry,p=g.p,axis=g.pivot,angle=state.angle+p.tilt,outline=g.outline.map(v=>(axis.x+v.x)+','+(axis.y+v.y)).join(' ');
  const boundaries=DreamWheel.layout(sectors).map(s=>{const a=(s.start+rotation)*Math.PI/180;return '<path d="M500 500L'+(500+Math.sin(a)*432)+' '+(500-Math.cos(a)*432)+'"/>';}).join('');
  debug.innerHTML='<circle cx="500" cy="500" r="'+p.pinOrbit+'" fill="none" stroke="#70c9ef" stroke-width="1.5" stroke-dasharray="8 7"/><g fill="none" stroke="#fff5" stroke-width=".8">'+boundaries+'</g><polygon points="'+outline+'" transform="rotate('+angle+' '+axis.x+' '+axis.y+')" fill="#6befc918" stroke="#6befc9" stroke-width="1.5"/><circle cx="'+axis.x+'" cy="'+axis.y+'" r="4" fill="#ff5376"/><path d="M'+(axis.x-18)+' '+axis.y+'h36M'+axis.x+' '+(axis.y-18)+'v36" stroke="#ff5376" stroke-width="1.5"/><circle cx="500" cy="'+(500-p.pinOrbit)+'" r="'+(p.pinRadius+p.contactDepth)+'" fill="#ffbd3833" stroke="#ffbd38" stroke-width="1"/>'+(state.contact?'<circle cx="'+state.contact.x+'" cy="'+state.contact.y+'" r="'+p.pinRadius+'" fill="#ff537688"/>':'');
 }
 let tickCount=0;
 function frame(time){if(!enabled)return;const dt=last?Math.min(.05,(time-last)/1000):1/60;last=time;if(running){if(spin){const duration=profile.custom?profile.times[5]:8;spin.elapsed=Math.min(duration,spin.elapsed+dt);rotation=spin.from+(profile.custom?DreamLabProfile.position(spin.elapsed,profile):DreamWheel.position(spin.elapsed,spin.distance,spin.slowDegrees));if(spin.elapsed===duration){running=false;spin=null;parent.postMessage({type:'dream-lab-done'},location.origin);}}else rotation+=speed*dt;}const elapsed=clip.elapsed,times=profile.custom?profile.times:[0,1.2,3,5.5,8,9],phase=elapsed<times[1]?0:elapsed<times[2]?1:elapsed<times[4]?2:3;const state=solver.step(rotation,dt,{spring:profile.spring[phase],damping:profile.damping[phase]});draw(state);if(++tickCount%12===0){parent.postMessage({type:'dream-lab-playback',running:!!spin&&running,constant:!spin&&running,elapsed:clip.elapsed,duration:profile.custom?profile.times[5]:8},location.origin);parent.postMessage({type:'dream-lab-state',rotation,angle:state.angle,contact:!!state.contact},location.origin);}raf=requestAnimationFrame(frame);}
 addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==parent)return;const m=event.data;if(m?.type!=='dream-lab-command')return;
  if(m.params){try{params=DreamFlapper.normalize(m.params);DreamFlapper.apply(wheel,params);solver.update();resize();}catch{return;}}
  if(m.profile){try{profile=DreamLabProfile.normalize(m.profile);}catch{return;}}
  if(m.toggleConstant){running=!(running&&!spin);spin=null;}
  if(m.toggleSpin&&spin&&running){running=false;spin=null;parent.postMessage({type:'dream-lab-playback',running:false},location.origin);return;}
  if(m.toggleSpin){const a=DreamWheel.angles({roundId:'lab',spinId:String(++spinId),fromAngle:0,toAngle:Math.floor(Math.random()*54)*360/54},sectors);spin={elapsed:0,from:rotation,distance:1080+((a.to-rotation)%360+360)%360,slowDegrees:a.slowDegrees};clip=spin;running=true;parent.postMessage({type:'dream-lab-playback',running:true,started:true},location.origin);}
  if(m.step)m.seek=clip.elapsed+1/60;
  if(Number.isFinite(m.seek)){running=false;clip.elapsed=Math.max(0,Math.min(profile.custom?profile.times[5]:8,m.seek));rotation=clip.from+(profile.custom?DreamLabProfile.position(clip.elapsed,profile):DreamWheel.position(clip.elapsed,clip.distance,clip.slowDegrees));spin=null;solver.reset();}
  if(Number.isFinite(m.rotation)){spin=null;if(Math.abs(m.rotation-rotation)>30)solver.reset();rotation=m.rotation;}
  if(typeof m.running==='boolean')running=m.running;
  if(Number.isFinite(m.speed))speed=m.speed;
  if(typeof m.debug==='boolean')showDebug=m.debug;
  if(m.reset){spin=null;clip={...clip,elapsed:0,from:0};rotation=0;solver.reset();}
  if(typeof m.active==='boolean'){enabled=m.active;cancelAnimationFrame(raf);if(enabled){last=0;raf=requestAnimationFrame(frame);}}
 });
 wheel.addEventListener('pointerdown',e=>{running=false;spin=null;wheel.setPointerCapture(e.pointerId);const r=wheel.getBoundingClientRect();drag={x:r.x+r.width/2,y:r.y+r.height/2,angle:Math.atan2(e.clientY-r.y-r.height/2,e.clientX-r.x-r.width/2),rotation};});
 wheel.addEventListener('pointermove',e=>{if(!drag)return;const next=Math.atan2(e.clientY-drag.y,e.clientX-drag.x),a=next-drag.angle;rotation+=Math.atan2(Math.sin(a),Math.cos(a))*180/Math.PI;drag.angle=next;});
 const end=()=>drag=null;wheel.addEventListener('pointerup',end);wheel.addEventListener('pointercancel',end);
 addEventListener('resize',resize);addEventListener('blur',()=>{running=false;drag=null;});
 parent.postMessage({type:'dream-lab-ready'},location.origin);
})();
