'use strict';
const {createSkinMarket}=require('../services/skinMarket');
const {createSkinCatalog}=require('../services/skinCatalog');
const {createBroadcastDelivery}=require('../services/broadcastDelivery');
const {createBroadcastDrafts}=require('../services/broadcastDrafts');
const {createTechAccounts}=require('../services/techAccounts');
const {createAdminJournals}=require('../repositories/adminJournals');
const {createWebBonus}=require('../services/webBonus');
const {createTechPanelReads}=require('../repositories/techPanel');
const contract=require('./legacyContract.json');
const {createLegacyReads}=require('../repositories/legacyReads');
const {createPlayerSettings}=require('../repositories/playerSettings');
const {createPlayerStateWrites}=require('../repositories/playerStateWrites');
const {createCatalogs}=require('../repositories/catalogs');
const {createGameRecords}=require('../repositories/gameRecords');
const {createChatModes}=require('../repositories/chatModes');
const {createPlayerRegistration}=require('../services/playerRegistration');
const {withDeadlockRetry}=require('./transaction');
const {createProfileViews}=require('../repositories/profileViews');
const {createPaymentInbox}=require('../services/paymentInbox');
const {createSkinPurchase}=require('../services/skinPurchase');
const {createPlayerStatistics}=require('../repositories/playerStatistics');
const {createCardFinance}=require('../services/cardFinance');
const {createAccessControl}=require('../repositories/accessControl');
const {createOperationalState}=require('../repositories/operationalState');
const {createPlayerEquipment}=require('../repositories/playerEquipment');
const {createInventoryAdjustment}=require('../services/inventoryAdjustment');
const {createContainerPurchase}=require('../services/containerPurchase');
const {createContainerOpening}=require('../services/containerOpening');
const {createCandyPurchase}=require('../services/candyPurchase');
const {createPartnerPromos}=require('../repositories/partnerPromos');
const {createPromoRedemption}=require('../services/promoRedemption');
const {createPartnerDecision}=require('../services/partnerDecision');
const {createFinanceLogs}=require('../repositories/financeLogs');
const {createBossState}=require('../repositories/bossState');
const {createAttackUpgrade}=require('../services/attackUpgrade');
const {createWeaponPurchase}=require('../services/weaponPurchase');
const {createBossRewards}=require('../services/bossRewards');
const {createBossCombat}=require('../services/bossCombat');
const {createDoubleRounds}=require('../repositories/doubleRounds');
const {createDoubleLogViews}=require('../repositories/doubleLogViews');
const {createDoubleBet}=require('../services/doubleBet');
const {createDiceBet}=require('../services/diceBet');
const {createDiceSettlement}=require('../services/diceSettlement');
const {createLegacyBalances}=require('../services/legacyBalances');
const {createAccountDeletion}=require('../services/accountDeletion');
const {createAccountReset}=require('../services/accountReset');
const {createReports}=require('../repositories/reports');
const {createSessionsRepository}=require('../repositories/sessions');
const {createReferrerBank}=require('../services/referrerBank');
const {createDoubleStatistics}=require('../services/doubleStatistics');
const {createDoubleSettlement}=require('../services/doubleSettlement');
const {createBossRewardDistribution}=require('../telegram/bossRewards');
const {createCryptoTrading}=require('../services/cryptoTrading');
const {createPlayerBank}=require('../services/playerBank');
const {changeBankReserve}=require('../repositories/playerBank');
function createMysqlApi(runtime,{now=()=>Date.now(),random=Math.random,mainAdmin=process.env.MAIN_ADMIN||''}={}){
  const executor={execute:(sql,params)=>runtime.currentExecutor().execute(sql,params)};
  const runTransaction=work=>{
    const run=()=>runtime.transaction(()=>work(runtime.currentExecutor()));
    return runtime.inTransaction?.()?run():withDeadlockRetry(run);
  };
  const registration=createPlayerRegistration(executor,{now,runTransaction});
  const payments=createPaymentInbox(executor,{now,runTransaction,inTransaction:()=>Boolean(runtime.inTransaction?.()),referralPercent:require('../../config').REFERRAL_DONATION_PERCENT_DF});
  const reads=createLegacyReads(runtime);
  const catalogs=createCatalogs(runtime);
  const profileViews=createProfileViews(runtime,reads,{now});
  const inventory=createInventoryAdjustment(runtime,{reads,runTransaction});
  const equipment=createPlayerEquipment(runtime,reads,catalogs);
  const bossState=createBossState(runtime,{now});
  const statistics=createPlayerStatistics(runtime,reads);
  const bank=createReferrerBank(runtime,profileViews,{runTransaction,now});
  const doubleStatistics=createDoubleStatistics(runtime,statistics,{runTransaction,now});
  const playerState=createPlayerStateWrites(runtime);
  const balances=createLegacyBalances({reads,inventory,bank,playerState,runTransaction});
  const gameRecords=createGameRecords(runtime,{now});
  const diceOptions={records:gameRecords,runTransaction,now};
  const creditBankCommission=(roundId,amount)=>changeBankReserve(runtime,{
    key:'bank_dice:'+roundId,type:'bank_dice',cash:amount,now:now(),details:{roundId,amount:String(amount)},
  });
  const gameBank=createPlayerBank(runtime,{runTransaction,now,mainAdmin});
  const dice={...createDiceBet(runtime,diceOptions),...createDiceSettlement(runtime,{...diceOptions,random,creditBankCommission})};
  const skinMarket=createSkinMarket(runtime,{runTransaction,now});
  const broadcastDrafts=createBroadcastDrafts(runtime,{runTransaction,now});
  const broadcastDelivery=createBroadcastDelivery(runtime,{runTransaction,drafts:broadcastDrafts,now});
  const operational=createOperationalState(runtime,{now});
  const settleBossRewards=createBossRewards(runtime,inventory,{runTransaction,now});
  const promoRedemption=createPromoRedemption(runtime,inventory,{runTransaction,now,random});
  const financeLogs=createFinanceLogs(runtime,{now,cleanupOldMessageLogs:operational.cleanupOldMessageLogs});
  const api = {...require('../services/crash').createCrash(runtime,{runTransaction,now}),...require('../services/dreamCatcher').createDreamCatcher(runtime,{runTransaction,now,mainAdmin}),...reads,...skinMarket,...createSkinCatalog(runtime,{runTransaction}),...broadcastDrafts,...broadcastDelivery,...createTechAccounts(runtime,{inventory,runTransaction,now}),...createTechPanelReads(runtime),...createWebBonus(runtime,{runTransaction,logFinance:financeLogs.logFinance,now,random,mainAdmin}),...createAdminJournals(runtime),...createSessionsRepository(executor,{now}),...balances,...createReports(runtime,{balances,statistics,runTransaction,now}),...doubleStatistics,...bank,...createDoubleSettlement(runtime,{runTransaction,inventory,bank,views:profileViews,doubleStatistics,now,random}),...createDoubleRounds(runtime,{now}),...createDoubleLogViews(runtime),placeDoubleBet:createDoubleBet(runtime,{runTransaction,now}),...bossState,...createBossCombat(runtime,bossState,equipment,{runTransaction,settleBossRewards,now}),settleBossRewards,distributePrizesToTopPlayers:createBossRewardDistribution({settle:settleBossRewards}),purchaseWeapon:createWeaponPurchase(runtime,equipment,{runTransaction,now}),purchaseAttackUpgrade:createAttackUpgrade(runtime,bossState,{runTransaction,now}),...inventory,openContainersAtomic:createContainerOpening(runtime,{inventory,runTransaction}),...createPartnerPromos(runtime,{now}),...promoRedemption,...createAccessControl(runtime,reads,{now}),...operational,...financeLogs,...equipment,...profileViews,...statistics,...createPlayerSettings(runtime),...playerState,deleteUserAccount:createAccountDeletion(runtime,{runTransaction,now}),resetAccount:createAccountReset(runtime,{inventory,playerState,runTransaction}),...catalogs,...gameRecords,...dice,...gameBank,...createCryptoTrading(runtime,{runTransaction,now}),...createChatModes(runtime),...registration,...payments,decidePartnerRequest:createPartnerDecision(runtime,{runTransaction,now}),purchaseCandy:createCandyPurchase(runtime,{inventory,equipment,runTransaction}),purchaseContainers:createContainerPurchase(runtime,inventory,{runTransaction}),performCardFinance:createCardFinance(executor,{runTransaction,now,mainAdmin,checkBankDebt:async id=>Boolean(await runtime.one('SELECT id FROM bank_loans WHERE active_player=? AND due_ms<=? FOR UPDATE',[id,now()]))}),purchaseSkin:createSkinPurchase(executor,{runTransaction}),transaction:work=>runtime.transaction(work)};

  for (const name of ['saveSkinType','saveSkinRarity']) {
    const original=api[name];
    api[name]=async(...args)=>skinMarket.runSkinAdminOperation(args[0],{action:name,values:args.slice(1),operationKey:(name==='saveSkinType'?args[1]:args[2])?.operationKey},async()=>{
      const result=await original(...args);
      await skinMarket.cancelInvalidSkinMarketOffers(args[0]);
      return result ?? {success:true};
    });
  }
  for(const name of ['resetAccount','deleteUserAccount','performTechAccountAction']){
    const original=api[name];
    api[name]=async(...args)=>{
      if(name==='performTechAccountAction'&&args[0]?.action==='statistics')return original(...args);
      const id=name==='performTechAccountAction'?args[0].playerId:args[0];
      try{
        return await skinMarket.withSkinMarketLock(async()=>{
          const receipt=name==='performTechAccountAction'
            ? await runtime.one('SELECT result_json FROM tech_account_operations WHERE operation_key=?',[args[0].operationKey])
            : name==='resetAccount'&&args[1] ? await runtime.one('SELECT result_json FROM wallet_operations WHERE operation_key=?',['account_reset:'+args[1]]) : null;
          if(receipt?.result_json)return original(...args);
          await skinMarket.cancelPlayerSkinMarketOffers(id,args[0]?.actorId||id);
          const result=await original(...args);
          if(!result.success)throw Object.assign(new Error('Account action cancelled'),{accountResult:result});
          return result;
        });
      }catch(error){if(error.accountResult)return error.accountResult;throw error;}
    };
  }
  const takeSkin=api.takeSkinFromUser;
  api.openSkinSecretGift=require('../services/skinSecretGift').createSkinSecretGift(runtime,{inventory,runTransaction});
  api.takeSkinFromUser=async(identifier,skinId,instanceId)=>{
    try{return await skinMarket.withSkinMarketLock(async()=>{
      const player=await api.getUserByAnyId(identifier);
      const instance=instanceId&&player?await runtime.one("SELECT id FROM user_skins WHERE id=? AND user_id=? AND skin_id=? AND state<>'destroyed' FOR UPDATE",[String(instanceId),String(player.id),String(skinId)]):null;
      if(instance)await skinMarket.releaseSkinInstanceOffer(instanceId,identifier);
      const result=await takeSkin(identifier,skinId,instanceId);
      if(!result.success)throw Object.assign(new Error('Skin removal cancelled'),{accountResult:result});
      return result;
    });}catch(error){if(error.accountResult)return error.accountResult;throw error;}
  };
  return api;
}
function getApiCoverage(api){
  const missing=contract.functions.filter(key=>typeof api[key]!=='function');
  return {
    implemented:contract.functions.filter(key=>typeof api[key]==='function'),
    missing,
    sqliteOnly:missing.filter(key=>contract.sqliteOnly.includes(key)),
    missingRuntime:missing.filter(key=>!contract.sqliteOnly.includes(key))
      .concat(contract.mariaDbReplacements.filter(key=>typeof api[key]!=='function')),
    missingConstants:contract.constants.filter(key=>!Object.hasOwn(api,key)),
  };
}
function assertApiComplete(api,{deferOptionalFeatures=false}={}){
  const report=getApiCoverage(api);
  const optional=['awardPrizeToUser'];
  const missing=[
    ...report.missingRuntime.filter(key=>!deferOptionalFeatures||!optional.includes(key)),
    ...report.missingConstants,
  ];
  if(missing.length){
    throw Object.assign(new Error('MariaDB API migration is incomplete: '+missing.join(', ')),{code:'MYSQL_API_INCOMPLETE',missing});
  }
}
module.exports={createMysqlApi,getApiCoverage,assertApiComplete};
