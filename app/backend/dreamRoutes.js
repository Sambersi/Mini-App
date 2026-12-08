'use strict';
module.exports=function(db){
 const router=require('express').Router();
 const loadAvatar=require('../../src/telegram/marketAvatar').createTelegramAvatar({token:process.env.BOT_TOKEN});
 let avatarActive=0;
 router.get('/bets/:id/avatar',async(req,res)=>{res.set('Cache-Control','no-store');if(avatarActive>=4)return res.sendStatus(204);avatarActive++;try{const player=await db.getDreamBetAvatarPlayer(req.auth.userId,req.params.id),bytes=await loadAvatar(player);if(!bytes)return res.sendStatus(204);res.type('image/jpeg').send(bytes);}catch{res.set('Cache-Control','no-store').sendStatus(404);}finally{avatarActive--;}});
 // Absorb short synchronized polling/bet bursts before they exhaust the shared DB pool.
 let active=0;const waiting=[];
 async function admit(){
  if(active<4){active++;return;}
  if(waiting.length>=512)throw Object.assign(new Error('Dream busy'),{code:'DREAM_BUSY'});
  await new Promise((resolve,reject)=>{
   const entry={resolve:()=>{clearTimeout(entry.timer);resolve();}};
   entry.timer=setTimeout(()=>{const i=waiting.indexOf(entry);if(i>=0)waiting.splice(i,1);reject(Object.assign(new Error('Dream busy'),{code:'DREAM_BUSY'}));},5000);
   waiting.push(entry);
  });
 }
 function release(){const next=waiting.shift();if(next)next.resolve();else active--;}
 const execute=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{res.json(await fn(req));}catch(e){const code=e.code||'';if(!['PLAYER_BANNED','PLAYER_MISSING','DREAM_NOT_FOUND','DREAM_INVALID','DREAM_CLOSED','DREAM_BETS_CHANGED','DREAM_NO_PREVIOUS_BETS','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code))console.error('[DREAM_API]',/^[A-Z0-9_]+$/.test(code)?code:'UNAVAILABLE');res.status(code==='PLAYER_BANNED'?403:['PLAYER_MISSING','DREAM_NOT_FOUND'].includes(code)?404:['DREAM_INVALID','LIMITS_INVALID'].includes(code)?400:['DREAM_CLOSED','DREAM_BETS_CHANGED','DREAM_NO_PREVIOUS_BETS','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code)?409:503).json({error:code.startsWith('DREAM_')||['PLAYER_MISSING','PLAYER_BANNED','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code)?code:'UNAVAILABLE'});}};
 const wrap=fn=>async(req,res)=>{try{await admit();}catch{return res.status(503).set('Cache-Control','no-store').json({error:'UNAVAILABLE'});}try{await execute(fn)(req,res);}finally{release();}};
 router.get('/state',wrap(req=>db.getDreamState(req.auth.userId)));
 router.get('/spins/:id/proof',wrap(req=>db.getDreamSpinProof(req.auth.userId,req.params.id)));
 router.get('/bets',wrap(req=>db.getDreamBets(req.auth.userId,{filter:req.query.filter||'all',before:req.query.before||null})));
 router.post('/bets',wrap(req=>db.placeDreamBet(req.auth.userId,req.body||{})));
 return router;
};
