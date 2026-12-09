(() => {
 'use strict';
 const defaults={custom:false,times:[0,1.2,3,5.5,8,9],speeds:[0,500,500,200,0,0]};
 function normalize(value=defaults){
  if(!Array.isArray(value.times)||!Array.isArray(value.speeds)||value.times.length!==6||value.speeds.length!==6)throw Error('Неверные фазы');
  const times=[...value.times],speeds=[...value.speeds];
  if(times[0]!==0||times.some((v,i)=>!Number.isFinite(v)||v<0||v>60||(i&&v-times[i-1]<.1))||speeds.some(v=>!Number.isFinite(v)||v<0||v>1200))throw Error('Недопустимые параметры фаз');
  const spring=value.spring??[420,420,420,420],damping=value.damping??[32,32,32,32];if(spring.length!==4||damping.length!==4||spring.some(v=>!Number.isFinite(v)||v<20||v>1500)||damping.some(v=>!Number.isFinite(v)||v<1||v>100))throw Error('Неверная упругость');return {custom:value.custom===true,times,speeds,spring:[...spring],damping:[...damping]};
 }
 function position(seconds,input){const p=normalize(input);let sum=0;for(let i=1;i<6;i++){const duration=p.times[i]-p.times[i-1],t=Math.max(0,Math.min(duration,seconds-p.times[i-1])),a=p.speeds[i-1],b=p.speeds[i];sum+=(a+b)*t/2+(a-b)*duration/(2*Math.PI)*Math.sin(Math.PI*t/duration);}return sum;}
 const api={defaults,normalize,position};
 if(typeof module==='object'&&module.exports)module.exports=api;else window.DreamLabProfile=api;
})();
