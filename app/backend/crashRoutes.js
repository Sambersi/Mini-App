'use strict';
module.exports=db=>{
 const r=require('express').Router();
 const loadAvatar=require('../../src/telegram/marketAvatar').createTelegramAvatar({token:process.env.BOT_TOKEN});let avatars=0;
 r.get('/bets/:id/avatar',async(req,res)=>{res.set('Cache-Control','no-store');if(avatars>=4)return res.sendStatus(204);avatars++;try{const player=await db.getCrashBetAvatarPlayer(req.auth.userId,req.params.id),bytes=player?await loadAvatar(player):null;if(!bytes)return res.sendStatus(204);res.type('image/jpeg').send(bytes);}catch{res.sendStatus(404);}finally{avatars--;}});
 let active=0;
 const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');if(active>=16)return res.status(503).json({error:'UNAVAILABLE'});active++;try{res.json(await fn(req));}catch(e){const code=e.code||'';const known=['CRASH_INVALID','CRASH_CLOSED','CRASH_NOT_FOUND','PLAYER_MISSING','PLAYER_BANNED','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'];res.status(code==='CRASH_INVALID'?400:code==='PLAYER_BANNED'?403:code==='PLAYER_MISSING'||code==='CRASH_NOT_FOUND'?404:known.includes(code)?409:503).json({error:known.includes(code)?code:'UNAVAILABLE'});}finally{active--;}};
 r.get('/state',wrap(q=>db.getCrashState(q.auth.userId)));
 r.get('/bets',wrap(q=>db.getCrashBets(q.auth.userId,{filter:q.query.filter,before:q.query.before||null})));
 r.get('/rounds/:id/proof',wrap(q=>db.getCrashProof(q.auth.userId,q.params.id)));
 r.post('/bets',wrap(q=>db.placeCrashBet(q.auth.userId,q.body||{})));
 r.post('/cancel',wrap(q=>db.cancelCrashBet(q.auth.userId,q.body||{})));
 r.post('/cashout',wrap(q=>db.cashoutCrashBet(q.auth.userId,q.body||{})));
 return r;
};
