'use strict';
module.exports=function(db){
 const router=require('express').Router();
 const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{res.json(await fn(req));}catch(e){const code=e.code||'';res.status(code==='PLAYER_BANNED'?403:code==='PLAYER_MISSING'?404:['DREAM_INVALID','LIMITS_INVALID'].includes(code)?400:['DREAM_CLOSED','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code)?409:503).json({error:code.startsWith('DREAM_')||['PLAYER_BANNED','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code)?code:'UNAVAILABLE'});}};
 router.get('/state',wrap(req=>db.getDreamState(req.auth.userId)));
 router.post('/bets',wrap(req=>db.placeDreamBet(req.auth.userId,req.body||{})));
 return router;
};
