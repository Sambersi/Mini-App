'use strict';
module.exports=function(db){
 const router=require('express').Router();
 const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{res.json(await fn(req));}catch(e){const code=e.code||'';if(!['PLAYER_BANNED','PLAYER_MISSING','DREAM_INVALID','DREAM_CLOSED','DREAM_BETS_CHANGED','DREAM_NO_PREVIOUS_BETS','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code))console.error('[DREAM_API]',/^[A-Z0-9_]+$/.test(code)?code:'UNAVAILABLE');res.status(code==='PLAYER_BANNED'?403:code==='PLAYER_MISSING'?404:['DREAM_INVALID','LIMITS_INVALID'].includes(code)?400:['DREAM_CLOSED','DREAM_BETS_CHANGED','DREAM_NO_PREVIOUS_BETS','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code)?409:503).json({error:code.startsWith('DREAM_')||['PLAYER_MISSING','PLAYER_BANNED','INSUFFICIENT_FUNDS','OPERATION_KEY_CONFLICT'].includes(code)?code:'UNAVAILABLE'});}};
 router.get('/state',wrap(req=>db.getDreamState(req.auth.userId)));
 router.get('/bets',wrap(req=>db.getDreamBets(req.auth.userId,{filter:req.query.filter||'all',before:req.query.before||null})));
 router.post('/bets',wrap(req=>db.placeDreamBet(req.auth.userId,req.body||{})));
 return router;
};
