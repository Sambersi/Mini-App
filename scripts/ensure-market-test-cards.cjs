'use strict';
const {createHash}=require('node:crypto');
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
    if(!candidates.length){
      const hash=createHash('sha256').update('market-cards-type:'+requestKey).digest('hex').slice(0,32);
      const operationKey=[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20)].join('-');
      const type=await api.saveSkinType(actorId,{operationKey,name:'Тестовая карта рынка',description:'Ограниченный тестовый выпуск для настройки объявлений игроком №1.',file_name:'card.jpg',rarity:'ORDINARY',currency_type:'PF',price:'0',issue_limit:String(2-slot),is_visible_in_shop:false,shop_enabled:false,market_enabled:true,drop_sources:'',other_sources:false});
      candidates.push({id:type.id});
    }
    const result=await api.addSkinToUser(player.id,candidates[0].id,{source:'admin',actorId,key:'market-ready:'+requestKey+':'+slot});
    if(!result.success)throw Error(result.code||'MINT_FAILED');
  }
  items=free(await api.getSkinInstances(player.id));
  if(items.length<2)throw Error('INVENTORY_NOT_READY');
  return {available:items.length,issued:items.length-initial};
}
module.exports={ensureMarketTestCards};
