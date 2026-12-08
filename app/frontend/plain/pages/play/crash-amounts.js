(function(root){
 'use strict';
 const steps=[10n,15n,20n,25n,30n,40n,50n,60n,75n];
 function nice(value){
  value=BigInt(value);if(value<1n)return 0n;
  let power=1n;while(power*10n<=value)power*=10n;
  let best=power;
  for(const step of steps){const candidate=step*power/10n;if(candidate<=value&&candidate>best)best=candidate;}
  return best;
 }
 function presets(balance){
  const top=nice(balance);let previous=top+1n;
  return [1000n,500n,250n,100n,50n,25n].map(ratio=>{let amount=nice(top*ratio/1000n);if(amount>=previous)amount=previous>0n?previous-1n:0n;previous=amount;return String(amount);});
 }
 function clamp(text,balance){const digits=String(text).replace(/\D/g,'').replace(/^0+(?=\d)/,'');if(!digits)return '';const value=BigInt(digits),max=BigInt(balance);return String(value>max?max:value);}
 const api={nice,presets,clamp};if(typeof module!=='undefined')module.exports=api;else root.CrashAmounts=api;
})(globalThis);
