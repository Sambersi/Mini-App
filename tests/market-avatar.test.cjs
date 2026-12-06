'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createMarketAvatar}=require('../src/telegram/marketAvatar');
test('seller avatar stays behind signed API and caches Telegram bytes without exposing token',async()=>{
  let calls=0;
  const db={getSkinMarketOffer:async()=>({owner:{id:7}}),getUserByNumericId:async()=>({id:'fixture'})};
  const avatar=createMarketAvatar({db,token:'fixture-secret',fetcher:async(url)=>{calls++;if(url.includes('getUserProfilePhotos'))return Response.json({ok:true,result:{photos:[[{file_id:'photo'}]]}});if(url.includes('getFile'))return Response.json({ok:true,result:{file_path:'photos/a.jpg'}});return new Response(Buffer.from([255,216,255,217]));}});
  assert.deepEqual(await avatar('actor','1'),Buffer.from([255,216,255,217]));await avatar('actor','1');assert.equal(calls,3);
  const missing=createMarketAvatar({db,token:'fixture',fetcher:async()=>{throw Error('offline');}});assert.equal(await missing('actor','1'),null);
});
