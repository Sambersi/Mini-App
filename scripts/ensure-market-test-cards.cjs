'use strict';
const {isTechAdmin}=require('../src/services/techAccounts');
async function ensureMarketTestCards(api,{actorId,requestKey}){
  if(!isTechAdmin(actorId)||!/^[a-zA-Z0-9:_-]{1,70}$/.test(requestKey||''))throw Error('FORBIDDEN');
  const player=await api.getUserByNumericId(1);
  if(!player||!isTechAdmin(player.id))throw Error('TARGET_NOT_TECH_ADMIN');
  const free=items=>items.filter(item=>item.state==='owned'&&Number(item.market_enabled)&&!Number(item.market_frozen));
  let items=free(await api.getSkinInstances(player.id));
  const initial=items.length;
  for(let slot=initial;slot<2;slot++){
    const catalog=await api.getSkinCatalog({admin:true,actor:actorId});
    const candidates=catalog.skins.filter(skin=>Number(skin.market_enabled)&&BigInt(skin.issue_limit)>BigInt(skin.issued_count)).sort((a,b)=>BigInt(a.price)<BigInt(b.price)?-1:BigInt(a.price)>BigInt(b.price)?1:Number(a.id)-Number(b.id));
    if(!candidates.length)throw Error('NO_MARKET_STOCK');
    const result=await api.addSkinToUser(player.id,candidates[0].id,{source:'admin',actorId,key:'market-ready:'+requestKey+':'+slot});
    if(!result.success)throw Error(result.code||'MINT_FAILED');
  }
  items=free(await api.getSkinInstances(player.id));
  if(items.length<2)throw Error('INVENTORY_NOT_READY');
  return {available:items.length,issued:items.length-initial};
}
module.exports={ensureMarketTestCards};
