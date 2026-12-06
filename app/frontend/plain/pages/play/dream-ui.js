(() => {
 'use strict';
 function stakeStep(balance){const n=BigInt(balance);return n<10n?1n:5n*10n**BigInt(Math.max(0,String(n).length-3));}
 function suggestedStake(balance){const n=BigInt(balance),step=stakeStep(n);let v=(n/20n)/step*step;if(v<100n)v=100n;if(v>500000n)v=500000n;return String(v);}
 function compactStake(value){const n=BigInt(value);if(n<1000n)return String(n);if(n>9000n)return String((n+500n)/1000n)+'к';return (Number(n)/1000).toFixed(2).replace(/0+$/,'').replace(/\.$/,'')+'к';}
 window.DreamUI={suggestedStake,stakeStep,compactStake};
})();
