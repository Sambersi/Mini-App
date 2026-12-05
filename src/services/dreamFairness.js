'use strict';
const {createHash,createHmac}=require('node:crypto');
const commitment=seed=>createHash('sha256').update(seed,'utf8').digest('hex');
function dreamRandom(seed,nonce){
 let counter=0;
 return max=>{if(!Number.isInteger(max)||max<1||max>10000)throw Error('INVALID_RANDOM_BOUND');const ceiling=Math.floor(4294967296/max)*max;for(;;){const value=createHmac('sha256',Buffer.from(seed,'hex')).update('DreamCatcher:v1:'+nonce+':'+counter++).digest().readUInt32BE(0);if(value<ceiling)return value%max;}};
}
module.exports={commitment,dreamRandom};
