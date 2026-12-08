'use strict';
function createTelegramAvatar({token,fetcher=fetch}) {
  const cache=new Map();
  return async function avatar(playerId){
    if(!playerId||!token)return null;
    const key=String(playerId),existing=cache.get(key);
    if(existing&&existing.expires>Date.now())return existing.promise;
    const entry={expires:Date.now()+30000,promise:null};
    entry.promise=(async()=>{
      try{
        const call=async(method,query)=>{const r=await fetcher('https://api.telegram.org/bot'+token+'/'+method+'?'+new URLSearchParams(query),{signal:AbortSignal.timeout(5000)});if(!r.ok)return null;const data=await r.json();return data.ok?data.result:null;};
        const photos=await call('getUserProfilePhotos',{user_id:key,limit:'1'}),photo=photos?.photos?.[0];
        if(!photo?.length)return null;
        const file=await call('getFile',{file_id:photo[Math.min(1,photo.length-1)].file_id});
        if(!file?.file_path||!/^[\w./-]+$/.test(file.file_path))return null;
        const r=await fetcher('https://api.telegram.org/file/bot'+token+'/'+file.file_path,{signal:AbortSignal.timeout(5000)});
        if(!r.ok||Number(r.headers.get('content-length'))>1048576)return null;
        const bytes=Buffer.from(await r.arrayBuffer());
        if(bytes.length>1048576||bytes[0]!==255||bytes[1]!==216)return null;
        entry.expires=Date.now()+600000;return bytes;
      }catch{return null;}
    })();
    if(cache.size>=300)cache.delete(cache.keys().next().value);
    cache.set(key,entry);return entry.promise;
  };
}
function createMarketAvatar({db,token,fetcher=fetch}){
 const load=createTelegramAvatar({token,fetcher});
 return async(actor,offerId)=>{const offer=await db.getSkinMarketOffer(actor,offerId);const player=await db.getUserByNumericId(offer.owner.id);return load(player?.id);};
}
module.exports={createMarketAvatar,createTelegramAvatar};
