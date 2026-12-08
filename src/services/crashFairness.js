'use strict';
const {createHash}=require('node:crypto');
const commitment=seed=>createHash('sha256').update(seed,'utf8').digest('hex');
// First 52 bits, interpreted big endian. Integer arithmetic defines the wire algorithm.
function result(seed){const n=BigInt('0x'+commitment('crash-v1:'+seed).slice(0,13));const scale=1n<<52n,raw=97n*scale/(scale-n);return Number(raw<100n?100n:raw>100000n?100000n:raw);}
const multiplier=elapsed=>Math.min(100000,Math.max(100,Math.floor(100*2**(Math.max(0,elapsed)/8000))));
module.exports={commitment,result,multiplier};
