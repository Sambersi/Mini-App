(() => {
 'use strict';
 function parse(value){const s=String(value).trim();if(!/^\d{1,3}([.,]\d{1,2})?$/.test(s))return null;const n=Math.round(Number(s.replace(',','.'))*100);return n<=10000?n:null;}
 function recommend(weights,locked=null){
  if(weights.length!==8||weights.some(v=>!Number.isInteger(v)||v<0||v>10000))return null;
  const shares=[23,15,7,4,2,1,1,1],result=weights.slice(),sum=weights.reduce((a,b)=>a+b,0),direction=sum>10000?-1:1;let remaining=Math.abs(sum-10000);if(!remaining)return null;
  while(remaining>0){
   const room=i=>direction<0?result[i]:10000-result[i];
   const active=result.map((v,i)=>i!==locked&&room(i)>0?i:-1).filter(i=>i>=0),share=active.reduce((n,i)=>n+shares[i],0);if(!share)return null;
   const budget=remaining,remainders=[];
   for(const i of active){const numerator=budget*shares[i],change=Math.min(room(i),Math.floor(numerator/share));result[i]+=direction*change;remaining-=change;remainders.push({i,remainder:numerator%share});}
   remainders.sort((a,b)=>b.remainder-a.remainder||a.i-b.i);
   for(const {i}of remainders)if(remaining>0&&room(i)>0){result[i]+=direction;remaining--;}
  }
  return result;
 }
 window.DreamOddsUI={parse,recommend};
})();
