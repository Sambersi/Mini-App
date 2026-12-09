'use strict';
const express=require('express');
const {createDreamLabStore}=require('../services/dreamLabLibrary');
function createDreamLabLibraryRouter({directory,store=createDreamLabStore(directory)}={}){
 const router=express.Router(),buckets=new Map();
 router.use(express.json({limit:'512kb'}));
 router.use((req,res,next)=>{
  res.set('Cache-Control','no-store');
  const origin=req.get('origin');if(origin){try{if(new URL(origin).host!==req.get('host'))return res.status(403).json({error:'ORIGIN_DENIED'});}catch{return res.status(403).json({error:'ORIGIN_DENIED'});}}
  // No Telegram identity or game data is used. A random project link grants access.
  const key=req.socket.remoteAddress||'unknown',now=Date.now();let bucket=buckets.get(key);
  if(!bucket||now-bucket.started>60000){bucket={started:now,requests:0,creates:0};buckets.set(key,bucket);}
  if(buckets.size>2000)for(const [k,v]of buckets)if(now-v.started>60000)buckets.delete(k);
  if(++bucket.requests>180||(req.method==='POST'&&++bucket.creates>8))return res.status(429).json({error:'RATE_LIMIT'});
  next();
 });
 const token=req=>(req.get('authorization')||'').replace(/^Bearer /,'');
 const route=fn=>async(req,res,next)=>{try{res.json(await fn(req));}catch(e){if(e.status)return res.status(e.status).json({error:e.code});next(e);}};
 router.post('/projects',route(()=>store.create()));
 router.get('/project',route(req=>store.read(token(req))));
 router.put('/project',route(req=>store.write(token(req),req.body)));
 router.use((err,req,res,next)=>{if(err.type==='entity.too.large')return res.status(413).json({error:'FILE_TOO_LARGE'});if(err.type==='entity.parse.failed')return res.status(400).json({error:'INVALID_JSON'});res.status(503).json({error:'LIBRARY_UNAVAILABLE'});});
 return router;
}
module.exports={createDreamLabLibraryRouter};
