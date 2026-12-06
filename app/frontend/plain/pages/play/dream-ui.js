(() => {
 'use strict';
 function suggestedStake(balance){const n=BigInt(balance),step=n<10n?1n:5n*10n**BigInt(Math.max(0,String(n).length-3));let v=(n/20n)/step*step;if(v<100n)v=100n;if(v>500000n)v=500000n;return String(v);}
 window.DreamUI={suggestedStake};
})();
