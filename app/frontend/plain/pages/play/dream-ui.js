(() => {
 'use strict';
 function stakeStep(balance){const n=BigInt(balance);return n<10n?1n:5n*10n**BigInt(Math.max(0,String(n).length-3));}
 function suggestedStake(balance){const n=BigInt(balance),step=stakeStep(n);let v=(n/20n)/step*step;if(v<100n)v=100n;if(v>500000n)v=500000n;return String(v);}
 function compactStake(value){
  const n=BigInt(value);if(n<1000n)return String(n);
  let unit=1000n,suffix='к';
  // Promote the unit before rounding could produce another "1000к".
  while(n+unit/2n>=unit*1000n){unit*=1000n;suffix+='к';}
  if(n>unit*9n)return String((n+unit/2n)/unit)+suffix;
  const hundredths=(n*100n+unit/2n)/unit;
  return String(hundredths/100n)+(hundredths%100n?'.'+String(hundredths%100n).padStart(2,'0').replace(/0+$/,''):'')+suffix;
 }
 function bonusTier(value){let n=BigInt(value),count=0;while(n>1n&&count<3){if(n%2n===0n)n/=2n;else if(n%7n===0n)n/=7n;else break;count++;}return count;}
 window.DreamUI={suggestedStake,stakeStep,compactStake,bonusTier};
})();
