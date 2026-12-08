const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
test('Dream synchronized requests queue before DB work, errors release capacity and identities stay separate',async()=>{
 let active=0,peak=0;const app=express();
 app.use((req,res,next)=>{req.auth={userId:req.query.id};next();});
 app.use('/dream',require('../app/backend/dreamRoutes')({async getDreamState(id){active++;peak=Math.max(peak,active);try{await new Promise(r=>setTimeout(r,5));if(id==='fail')throw Object.assign(new Error('missing'),{code:'PLAYER_MISSING'});return {id};}finally{active--;}}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{const base='http://127.0.0.1:'+server.address().port+'/dream/state?id=';
 const results=await Promise.all(Array.from({length:100},async(_,i)=>{const r=await fetch(base+i);assert.equal(r.status,200);return r.json();}));
 assert.deepEqual(results.map(x=>x.id),Array.from({length:100},(_,i)=>String(i)));assert.equal(peak,4);assert.equal(active,0);
 assert.equal((await fetch(base+'fail')).status,404);assert.equal((await fetch(base+'after')).status,200);assert.equal(active,0);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
