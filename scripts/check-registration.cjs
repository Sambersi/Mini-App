'use strict';
const assert=require('node:assert/strict');
const {testConfig}=require('./check-wallets.cjs');
const {applyFoundation,applyAccountArchiveMigration}=require('../src/db/migrate');
const {createPlayerRegistration,RESERVED_NUMERIC_IDS}=require('../src/services/playerRegistration');
const {createSessionsRepository}=require('../src/repositories/sessions');
const {createDatabaseRuntime}=require('../src/db/runtime');
const {createLegacyReads}=require('../src/repositories/legacyReads');
const {createMysqlApi}=require('../src/db/api');
const {groups}=require('../src/db/playerFields');
const {assertInactiveProjection}=require('../src/migration/importGuard');
async function runRegistrationChecks(env=process.env){
  const pool=require('mysql2/promise').createPool(testConfig(env));
  const timestamp=1000000000000,referrer='900000031';let checks=0,seeded=false;
  const runtime=createDatabaseRuntime(pool);
  const service=createMysqlApi(runtime,{now:()=>timestamp});
  const sessions=createSessionsRepository(pool,{now:()=>timestamp});
  const reads=createLegacyReads(createDatabaseRuntime(pool));
  const one=async(sql,params=[])=>{const [[row]]=await pool.execute(sql,params);return row;};
  const profile=id=>reads.getUserById(id);
  const create=(id,ref=null)=>service.createUserOrUpdate({id,first_name:'Fixture',referrer_id:ref});
  const proof=(ref=null,extra={})=>({registrationInProgress:true,captchaPending:false,captchaVerifiedAt:timestamp-1,policyAccepted:true,startedAt:timestamp,referralCode:ref,...extra});
  const prepare=async(id,ref=null,extra={})=>{await create(id,ref);await sessions.saveRegistrationSession(id,proof(ref,extra));};
  try{
    const connection=await pool.getConnection();try{await applyFoundation(connection);}finally{connection.release();}
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM players')).n),0,'Checks database must have no players');
    const upgrade=await pool.getConnection();
    try{
      await upgrade.query('DELETE FROM schema_migrations WHERE version=30');
      await upgrade.query('ALTER TABLE players DROP COLUMN archived_at_ms');
      await assert.rejects(applyAccountArchiveMigration(upgrade),{code:'RUNTIME_NOT_ACTIVE'});
      await upgrade.query('UPDATE runtime_control SET runtime_active=1 WHERE id=1');
      try{
        await assert.rejects(applyFoundation(upgrade),{code:'MIGRATION_RUNTIME_ACTIVE'});
        await assert.rejects(runtime.initialize(),{code:'RUNTIME_SCHEMA_VERSION'});
        assert.deepEqual(await applyAccountArchiveMigration(upgrade),{version:30,alreadyApplied:false});
        await runtime.initialize();
        await upgrade.query('DELETE FROM schema_migrations WHERE version=30');
        assert.deepEqual(await applyAccountArchiveMigration(upgrade),{version:30,alreadyApplied:false});
        assert.deepEqual(await applyAccountArchiveMigration(upgrade),{version:30,alreadyApplied:true});
      }finally{await upgrade.query('UPDATE runtime_control SET runtime_active=0 WHERE id=1');}
    }finally{upgrade.release();}
    checks++;
    seeded=true;
    await create(referrer);
    await pool.execute('UPDATE runtime_control SET projection_run_id=? WHERE id=1',['fixture_projection']);
    const guardConnection=await pool.getConnection();
    try{await assert.rejects(assertInactiveProjection(guardConnection,'fixture_projection'),{code:'MIGRATION_RUNTIME_WRITES_EXIST'});checks++;}finally{guardConnection.release();}
    const first=await profile(referrer);assert.equal(first.numeric_id,12);assert.equal(first.balance,0);assert.equal(first.active_weapon,'1');assert.equal(first.energy,0);assert.equal(first.notifications_enabled,1);assert.equal(first.card_level,null);assert.equal(first.referral_bonus_amount,10000);checks++;
    await pool.execute('UPDATE wallets SET balance=777 WHERE player_id=? AND asset=? AND bucket=?',[referrer,'PF','main']);
    await service.createUserOrUpdate({id:referrer,first_name:'<Fixture>@',balance:999999,referral_bonus_amount:999});
    const updated=await profile(referrer);assert.equal(updated.balance,777);assert.equal(updated.numeric_id,12);assert.equal(updated.username,'Fixture');assert.equal(updated.referral_bonus_amount,10000);checks++;
    const ids=Array.from({length:20},(_,i)=>String(900000100+i));
    await Promise.all(ids.map(id=>create(id)));
    const numericIds=(await pool.execute('SELECT numeric_id FROM players'))[0].map(row=>Number(row.numeric_id));
    assert.equal(new Set(numericIds).size,21);assert.ok(numericIds.every(id=>!RESERVED_NUMERIC_IDS.includes(id)));checks++;
    await prepare('900000032',referrer);
    const completed=await Promise.all(Array.from({length:20},()=>service.completePlayerRegistration('900000032')));
    assert.equal(completed.filter(r=>!r.alreadyRegistered).length,1);assert.ok(completed.every(r=>r.newUserPf==='5000'));
    let player=await profile('900000032'),inviter=await profile(referrer);
    assert.equal(player.balance,5000);assert.equal(player.fortune_tickets,1);assert.equal(inviter.balance,10777);assert.equal(inviter.fortune_tickets,1);assert.equal(inviter.candy,25);
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM inventory_entries')).n),3);assert.deepEqual(await sessions.getRegistrationSession('900000032'),{});checks++;
    await pool.execute('INSERT INTO role_catalog(id,name,priority) VALUES (999992,?,0)',['Partner']);
    await pool.execute('INSERT INTO player_roles(player_id,role_id) VALUES (?,999992)',[referrer]);
    await prepare('900000033',referrer);
    const partner=await service.completePlayerRegistration('900000033');
    assert.equal(partner.partner,true);assert.equal(partner.referrerPf,'20000');assert.equal(partner.referrerTickets,'2');assert.equal(partner.candy,'25');checks++;
    await prepare('900000034','missing_referrer');
    assert.equal((await profile('900000034')).referrer_id,'missing_referrer');
    const invalid=await service.completePlayerRegistration('900000034');assert.equal(invalid.referrerId,null);assert.equal((await profile('900000034')).balance,0);assert.equal((await profile('900000034')).referrer_id,'missing_referrer');checks++;
    await prepare('900000035','900000035');assert.equal((await service.completePlayerRegistration('900000035')).referrerId,null);checks++;
    await prepare('900000036',referrer,{captchaPending:true});
    await assert.rejects(service.completePlayerRegistration('900000036'),{code:'REGISTRATION_PROOF_REQUIRED'});assert.equal((await profile('900000036')).is_registered,0);checks++;
    await sessions.saveRegistrationSession('900000036',proof(referrer,{startedAt:timestamp-86400001}));
    await assert.rejects(service.completePlayerRegistration('900000036'),{code:'REGISTRATION_EXPIRED'});checks++;
    await sessions.saveRegistrationSession('900000036',proof(referrer,{captchaLockedUntil:timestamp+1}));
    await assert.rejects(service.completePlayerRegistration('900000036'),{code:'REGISTRATION_CAPTCHA_LOCKED'});checks++;
    await sessions.saveRegistrationSession('900000036',proof(referrer));
    const beforeFailure=await profile(referrer);
    await pool.execute('INSERT INTO inventory_entries(operation_key,player_id,item_code,amount,entry_type) VALUES (?,?,?,?,?)',['registration:900000036:900000036:ticket','900000036','fortune_tickets',0,'fixture']);
    await assert.rejects(service.completePlayerRegistration('900000036'),{code:'ER_DUP_ENTRY'});
    player=await profile('900000036');inviter=await profile(referrer);
    assert.equal(player.is_registered,0);assert.equal(player.balance,0);assert.equal(player.fortune_tickets,0);assert.equal(inviter.balance,beforeFailure.balance);assert.equal(inviter.candy,beforeFailure.candy);assert.ok((await sessions.getRegistrationSession('900000036')).registrationInProgress);
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM registration_completions WHERE player_id=?',['900000036'])).n),0);checks++;
    await pool.execute('DELETE FROM inventory_entries WHERE operation_key=?',['registration:900000036:900000036:ticket']);
    assert.equal((await service.completePlayerRegistration('900000036')).newUserPf,'5000');checks++;
    await pool.execute('UPDATE wallets SET balance=140000001 WHERE player_id=? AND asset=? AND bucket=?',[referrer,'PF','main']);
    await prepare('900000037',referrer);const capped=await service.completePlayerRegistration('900000037');
    assert.equal(capped.referrerPf,'0');assert.equal((await profile(referrer)).balance,140000001);checks++;
    await create('900000038');await pool.execute('UPDATE players SET registered=1 WHERE telegram_id=?',['900000038']);
    assert.equal((await service.completePlayerRegistration('900000038')).alreadyRegistered,true);assert.equal((await profile('900000038')).balance,0);checks++;
    // New completions with the same inviter serialize all inventory increments.
    inviter=await profile(referrer);
    for(const id of ids)await sessions.saveRegistrationSession(id,proof(referrer));
    const concurrent=await Promise.all(ids.map(id=>service.completePlayerRegistration(id)));
    assert.ok(concurrent.every(result=>!result.alreadyRegistered));
    const after=await profile(referrer);assert.equal(after.fortune_tickets,inviter.fortune_tickets+40);assert.equal(after.candy,inviter.candy+500);assert.equal(after.balance,140000001);checks++;
    // A real SQL error after wallet creation must remove the whole new profile.
    const brokenPool={getConnection:async()=>{
      const c=await pool.getConnection();return new Proxy(c,{get(target,key){if(key==='execute')return(sql,args)=>sql.startsWith('INSERT INTO player_statistics')?target.execute('SELECT missing_registration_fixture_column'):target.execute(sql,args);const value=target[key];return typeof value==='function'?value.bind(target):value;}});
    }};
    await assert.rejects(createPlayerRegistration(brokenPool,{now:()=>timestamp}).createUserOrUpdate({id:'900000039',first_name:'Fixture'}),{code:'ER_BAD_FIELD_ERROR'});
    assert.equal(await profile('900000039'),null);assert.equal(Number((await one('SELECT COUNT(*) AS n FROM wallets WHERE player_id=?',['900000039'])).n),0);checks++;
    // Even an administrative reset cannot grant an existing receipt twice.
    await pool.execute('UPDATE players SET registered=0 WHERE telegram_id=?',['900000032']);
    await assert.rejects(service.completePlayerRegistration('900000032'),{code:'REGISTRATION_PROOF_REQUIRED'});checks++;
    await sessions.saveRegistrationSession('900000032',proof(referrer));
    assert.equal((await service.completePlayerRegistration('900000032')).alreadyRegistered,true);assert.equal((await profile('900000032')).balance,5000);checks++;
    const invoice={playerId:'900000032',currency:'XTR',chargeId:'fixture_inbox',stars:10,invoicePayload:'10_stars'};
    const paid=await service.processTelegramPayment(invoice);assert.equal(paid.reward,'100');assert.equal(paid.replayed,false);checks++;
    const duplicates=await Promise.all(Array.from({length:20},()=>service.processTelegramPayment(invoice)));
    assert.ok(duplicates.every(result=>result.replayed));assert.equal((await profile('900000032')).df_balance,100);checks++;
    await assert.rejects(service.processTelegramPayment({...invoice,stars:11,invoicePayload:'11_stars'}),{code:'PAYMENT_CHARGE_CONFLICT'});checks++;
    const failed={...invoice,chargeId:'fixture_inbox_sql'};
    const hash=require('node:crypto').createHash('sha256').update(failed.chargeId).digest('hex');
    await pool.execute('INSERT INTO wallet_entries(operation_key,player_id,asset,bucket,amount,entry_type,source_run_id) VALUES (?,?,?,?,0,?,NULL)',['payment:'+hash+':payer',invoice.playerId,'DF','main','fixture']);
    await assert.rejects(service.processTelegramPayment(failed),{code:'ER_DUP_ENTRY'});
    assert.equal((await profile(invoice.playerId)).df_balance,100);
    assert.equal((await one('SELECT state FROM payment_inbox WHERE charge_hash=?',[hash])).state,'pending');checks++;
    await pool.execute('DELETE FROM wallet_entries WHERE operation_key=?',['payment:'+hash+':payer']);
    assert.deepEqual(await service.recoverTelegramPayments(),{processed:1,failed:0});
    const recoveredProfile=await profile(invoice.playerId);
    assert.equal(recoveredProfile.df_balance,200);assert.equal(recoveredProfile.total_donated_stars,20);assert.equal(JSON.parse(recoveredProfile.donations_history).length,2);assert.equal((await profile(referrer)).df_balance,30);
    assert.deepEqual(await service.recoverTelegramPayments(),{processed:0,failed:0});checks++;
    // A payment whose profile disappeared remains durable until restoration.
    await assert.rejects(service.processTelegramPayment({...invoice,playerId:'900000040',chargeId:'fixture_missing_player'}));
    await create('900000040');assert.deepEqual(await service.recoverTelegramPayments(),{processed:1,failed:0});assert.equal((await profile('900000040')).df_balance,100);checks++;
    await assert.rejects(runtime.transaction(()=>service.processTelegramPayment({...invoice,chargeId:'fixture_outer_transaction'})),{code:'PAYMENT_RECEIVE_REQUIRES_OUTER_COMMIT'});checks++;
    await service.updateWinStreak(referrer,true);await service.updateWinStreak(referrer,true);
    let stats=await one('SELECT current_win_streak,best_win_streak FROM player_statistics WHERE player_id=?',[referrer]);
    assert.equal(Number(stats.current_win_streak),2);assert.equal(Number(stats.best_win_streak),2);checks++;
    await service.updateWinStreak(referrer,false);stats=await one('SELECT current_win_streak,best_win_streak FROM player_statistics WHERE player_id=?',[referrer]);assert.equal(Number(stats.current_win_streak),0);assert.equal(Number(stats.best_win_streak),2);checks++;
    await Promise.all(Array.from({length:20},()=>service.incrementMultiplierCount(referrer,'x2')));assert.equal((await service.getMultiplierStats(referrer)).x2,20);checks++;
    await service.updateMaxWinIfGreater(referrer,10);await service.updateMaxWinIfGreater(referrer,5);assert.equal(Number((await one('SELECT max_win_amount FROM player_statistics WHERE player_id=?',[referrer])).max_win_amount),10);checks++;
    await service.addToBlacklist('900099999','fixture',null);assert.equal(await service.isUserBanned('900099999'),true);await service.removeFromBlacklist('900099999');assert.equal(await service.isUserBanned('900099999'),false);checks++;
    await service.addToBlacklist(referrer,'expired',timestamp/1000-1);assert.equal(await service.isUserBanned(referrer),false);await service.removeFromBlacklist(referrer);checks++;
    await service.addMute(referrer,'-900000001','fixture',timestamp/1000+1);assert.ok(await service.isUserMuted(referrer,'-900000001'));await service.removeMute(referrer,'-900000001');checks++;
    await service.addMute(referrer,'-900000001','expired',timestamp/1000-1);assert.equal(await service.isUserMuted(referrer,'-900000001'),false);assert.equal((await service.getUserMutesPm(referrer)).length,0);checks++;
    assert.equal((await service.createStatus('FixtureRole',5)).success,true);assert.equal((await service.createStatus('FixtureRole',5)).success,false);checks++;
    const fixtureRole=await service.getStatusByName('FixtureRole');
    await Promise.all(Array.from({length:20},()=>service.updateUserStatus(referrer,fixtureRole.id)));assert.equal((await service.getUserStatusIds(referrer)).filter(id=>String(id)===String(fixtureRole.id)).length,1);checks++;
    assert.equal((await service.getUsersByStatuses(['FixtureRole'])).length,1);assert.equal((await service.getUsersByStatus('FixtureRole')).length,1);checks++;
    assert.equal((await service.removeUserStatus(referrer,fixtureRole.id)).success,true);assert.equal((await service.removeUserStatus(referrer,fixtureRole.id)).success,false);checks++;
    await service.recordAdminAction(referrer,'fixture','900000032');assert.equal(await service.getLastAdminActionTime(referrer),timestamp/1000);assert.equal((await service.getAdminActionsInRange(referrer)).length,1);checks++;
    await service.recordAdminKickAction(referrer,'900000032');assert.equal(await service.getLastAdminKickActionTime(referrer),timestamp/1000);assert.equal((await service.getAdminKickActionsInRange(referrer)).length,1);checks++;
    await service.logMessage(referrer,'private',referrer,null,'x'.repeat(1100),true);const messages=await service.getUserMessageLog(referrer);assert.equal(messages.length,1);assert.equal(messages[0].message_text.length,1024);assert.equal(messages[0].is_command,1);checks++;
    await service.saveAttackState(referrer,JSON.stringify({answer:2}),1);await service.updateAttackMessageId(referrer,2);const attack=await service.getAttackState(referrer);assert.equal(attack.message_id,2);assert.equal(JSON.parse(attack.correct_button_index).answer,2);await service.deleteAttackState(referrer);assert.equal(await service.getAttackState(referrer),undefined);checks++;
    const auction={prize:'Fixture',minBet:10,minStep:1,highestBid:20,highestBidder:{userId:referrer},participants:[referrer],bids:[{userId:referrer,telegramId:referrer,amount:20}],isFinished:false};
    await service.saveAuctionState(auction);let savedAuction=await service.getAuctionState();assert.equal(savedAuction.isFinished,false);assert.equal(savedAuction.highestBid,20);assert.deepEqual(savedAuction.bids,auction.bids);await service.saveAuctionState({...auction,isFinished:true});assert.equal((await service.getAuctionState()).isFinished,true);checks++;
    assert.equal(await service.hasUnansweredReports(referrer),false);checks++;
    assert.equal((await service.cleanupExpiredAdminActions()).deletedCount,0);assert.equal((await service.cleanupExpiredAdminKickActions()).deletedCount,0);assert.equal((await service.cleanupOldMessageLogs()).deletedCount,0);checks++;
    await pool.execute('INSERT INTO prefixes(id,prefix) VALUES (900001,?)',['Fixture']);
    const grants=await Promise.all(Array.from({length:20},()=>service.addPrefixToUser(referrer,900001)));assert.equal(grants.filter(Boolean).length,1);assert.deepEqual(await service.listUserPrefixes(referrer),[{id:900001,name:'Fixture'}]);checks++;
    assert.equal((await service.getUserPrefixesDetailedPm(referrer)).regular[0].name,'Fixture');assert.equal(await service.removePrefixFromUser(referrer,900001),true);assert.equal(await service.removePrefixFromUser(referrer,900001),false);checks++;
    await pool.execute('INSERT INTO special_prefixes(id,prefix,created_by) VALUES (900001,?,?)',['Fixture',referrer]);const numeric=(await profile(referrer)).numeric_id;
    assert.equal((await service.assignSpecialPrefixToUser(numeric,900001)).success,true);assert.equal((await service.assignSpecialPrefixToUser(numeric,900001)).success,false);assert.equal((await service.removeSpecialPrefixFromUser(numeric,900001)).success,true);checks++;
    await pool.execute('INSERT INTO weapons(id,name,image_file,base_damage,price,price_type,width,height,x_position,y_position,durability) VALUES (900001,?,?,1,1,?,1,1,0,0,2)',['Fixture','fixture.png','PF']);
    await Promise.all(Array.from({length:20},()=>service.addWeaponToUser(referrer,900001)));assert.deepEqual(await service.getOwnedWeapons(referrer),[900001]);await service.setActiveWeapon(referrer,900001);assert.equal((await service.getActiveWeapon(referrer)).id,900001);checks++;
    assert.equal(await service.reduceWeaponDurability(referrer,900001),false);assert.equal(await service.getCurrentWeaponDurability(referrer,900001),2);assert.equal(await service.reduceWeaponDurability(referrer,900001),false);assert.equal(await service.reduceWeaponDurability(referrer,900001),true);checks++;
    await service.removeBrokenWeapon(referrer,900001);assert.deepEqual(await service.getOwnedWeapons(referrer),[]);checks++;
    const inventory={playerId:referrer,item:'secret_gifts',delta:5,operationKey:'fixture_inventory_start'};
    assert.equal((await service.adjustInventory(inventory)).quantity,'5');checks++;
    const inventoryOnce={...inventory,delta:1,operationKey:'fixture_inventory_once'};const inventoryDuplicates=await Promise.all(Array.from({length:20},()=>service.adjustInventory(inventoryOnce)));assert.ok(inventoryDuplicates.every(row=>row.quantity==='6'));assert.equal(await service.getSecretGifts(referrer),6);checks++;
    await assert.rejects(service.adjustInventory({...inventoryOnce,delta:2}),{code:'OPERATION_KEY_CONFLICT'});checks++;
    const inventoryRace=await Promise.allSettled(Array.from({length:20},(_,i)=>service.adjustInventory({...inventory,delta:-1,operationKey:'fixture_inventory_race_'+i})));assert.equal(inventoryRace.filter(r=>r.status==='fulfilled').length,6);assert.ok(inventoryRace.filter(r=>r.status==='rejected').every(r=>r.reason.code==='INVENTORY_INSUFFICIENT'));assert.equal(await service.getSecretGifts(referrer),0);checks++;
    await pool.execute('INSERT INTO inventory_entries(operation_key,player_id,item_code,amount,entry_type) VALUES (?,?,?,?,?)',['inventory:fixture_inventory_rollback',referrer,'secret_gifts',0,'fixture']);
    await assert.rejects(service.adjustInventory({...inventory,operationKey:'fixture_inventory_rollback'}),{code:'ER_DUP_ENTRY'});assert.equal(await service.getSecretGifts(referrer),0);checks++;
    assert.equal((await service.updateContainerCount(referrer,1,150)).success,true);assert.equal((await service.updateContainerCount(referrer,1,1)).success,false);assert.equal((await service.decreaseContainerCount(referrer,1,1)).newCount,149);checks++;
    assert.equal((await service.giveTicketsAdmin(numeric,3)).newBalance,3);assert.equal((await service.takeTicketsAdmin(numeric,2)).newBalance,1);assert.equal((await service.takeTickets(referrer,2)).success,false);checks++;
    const containerPurchase={playerId:referrer,type:1,quantity:'1',operationKey:'fixture_container_purchase'};
    const beforePurchase=BigInt((await profile(referrer)).balance);const bought=await service.purchaseContainers(containerPurchase);assert.equal(bought.price,'10000');assert.equal(BigInt((await profile(referrer)).balance),beforePurchase-10000n);checks++;
    await Promise.all(Array.from({length:20},()=>service.purchaseContainers(containerPurchase)));assert.equal(BigInt((await profile(referrer)).balance),beforePurchase-10000n);assert.equal((await profile(referrer)).container_type_1,150);checks++;
    await assert.rejects(service.purchaseContainers({...containerPurchase,operationKey:'fixture_container_limit'}),{code:'INVENTORY_LIMIT'});assert.equal(BigInt((await profile(referrer)).balance),beforePurchase-10000n);checks++;
    await pool.execute("UPDATE wallets SET balance=1000 WHERE player_id=? AND asset='DF' AND bucket='main'",[referrer]);
    assert.equal((await service.purchaseContainers({...containerPurchase,type:3,quantity:'2',operationKey:'fixture_gold_container'})).price,'400');assert.equal((await profile(referrer)).container_type_3,2);assert.equal((await profile(referrer)).df_balance,600);checks++;
    const brokenContainerPool={getConnection:async()=>{const c=await pool.getConnection();return new Proxy(c,{get(target,key){if(key==='execute')return(sql,args)=>sql.startsWith('UPDATE inventory_balances')?target.execute('SELECT missing_container_fixture_column'):target.execute(sql,args);const value=target[key];return typeof value==='function'?value.bind(target):value;}});}};
    const brokenContainerService=createMysqlApi(createDatabaseRuntime(brokenContainerPool));
    await assert.rejects(brokenContainerService.purchaseContainers({...containerPurchase,type:2,operationKey:'fixture_container_sql_failure'}),{code:'ER_BAD_FIELD_ERROR'});assert.equal(BigInt((await profile(referrer)).balance),beforePurchase-10000n);assert.equal((await profile(referrer)).container_type_2,0);checks++;
    await service.adjustInventory({playerId:referrer,item:'candy',delta:10000,operationKey:'fixture_candy_seed'});
    const candyPurchase={playerId:referrer,sku:'fortuneTicket',operationKey:'fixture_candy_ticket'};
    const candyBefore=await profile(referrer);await service.purchaseCandy(candyPurchase);assert.equal((await profile(referrer)).fortune_tickets,candyBefore.fortune_tickets+1);assert.equal((await profile(referrer)).candy,candyBefore.candy-250);checks++;
    await Promise.all(Array.from({length:20},()=>service.purchaseCandy(candyPurchase)));assert.equal((await profile(referrer)).fortune_tickets,candyBefore.fortune_tickets+1);assert.equal((await profile(referrer)).candy,candyBefore.candy-250);checks++;
    const beforeCap=await profile(referrer);await assert.rejects(service.purchaseCandy({...candyPurchase,sku:'pf',operationKey:'fixture_candy_cap'}),{code:'DESTINATION_LIMIT'});assert.equal((await profile(referrer)).candy,beforeCap.candy);checks++;
    await pool.execute("UPDATE wallets SET balance=0 WHERE player_id=? AND asset='PF' AND bucket='main'",[referrer]);await service.purchaseCandy({...candyPurchase,sku:'pf',operationKey:'fixture_candy_pf'});assert.equal((await profile(referrer)).balance,1000000);checks++;
    const goldBefore=(await profile(referrer)).container_type_3;await service.purchaseCandy({...candyPurchase,sku:'containers',operationKey:'fixture_candy_gold'});assert.equal((await profile(referrer)).container_type_3,goldBefore+2);checks++;
    await pool.execute('UPDATE prefixes SET prefix=? WHERE id=900001',['🎄 SNOWMAN 🎄']);await service.purchaseCandy({...candyPurchase,sku:'prefix',operationKey:'fixture_candy_prefix'});const afterPrefix=await profile(referrer);await pool.execute('UPDATE player_prefix_ownership SET value_json=? WHERE player_id=? AND regular_prefix_id=900001',['\"900001\"',referrer]);await assert.rejects(service.purchaseCandy({...candyPurchase,sku:'prefix',operationKey:'fixture_candy_prefix_twice'}),{code:'ALREADY_OWNED'});assert.equal((await profile(referrer)).candy,afterPrefix.candy);checks++;
    await assert.rejects(service.purchaseCandy({...candyPurchase,sku:'card',operationKey:'fixture_candy_missing_card'}),{code:'PRODUCT_UNAVAILABLE'});assert.equal((await profile(referrer)).candy,afterPrefix.candy);checks++;
    await pool.execute('INSERT INTO skins(id,name,file_name,price,currency_type,rarity,stock,total_serials) VALUES (1001,?,?,0,?,?,1,0)',['Fixture','fixture.png','PF','fixture']);await service.purchaseCandy({...candyPurchase,sku:'card',operationKey:'fixture_candy_card'});assert.equal((await profile(referrer)).selected_skin_id,1001);assert.equal((await service.getUserAvailableSkins(referrer)).includes(1001),true);checks++;
    const partnerRequest=await service.createPartnerRequest(referrer,'FixtureRequest','balance',25,'all','normal');const currencyRequest=await service.createPartnerCurrencyRequest(referrer,'FixtureCurrency','df_balance',2);
    assert.equal((await service.getPartnerRequestById(partnerRequest)).status,'pending');await service.updatePartnerRequestAdminMessageId(partnerRequest,123);assert.equal((await service.getPartnerRequestById(partnerRequest)).admin_message_id,123);assert.equal((await service.getPartnerRequestByPartnerAndName(referrer,'FixtureRequest','pending')).id,partnerRequest);checks++;
    await service.updatePartnerRequestStatus(partnerRequest,'approved');assert.deepEqual(await service.getPartnerRequestsStats(referrer),{total:2,approved:1,pending:1,rejected:0,sum_pf:25,sum_df:0});assert.equal((await service.getPendingPartnerRequests())[0].id,currencyRequest);assert.equal((await service.getFinishedPartnerRequests())[0].id,partnerRequest);assert.equal((await service.getPartnerRequestsByPartner(referrer)).length,2);checks++;
    assert.equal((await service.createPromo('FixturePromo',2,'balance',100,referrer,0)).success,true);assert.equal((await service.createPromo('FixturePromo',2,'balance',100,referrer,0)).success,false);const promo=await service.getPromoByName('FixturePromo');assert.equal((await service.getPromoById(promo.id)).activations_left,2);checks++;
    await Promise.all(Array.from({length:20},()=>service.recordPromoActivation(promo.id,referrer)));assert.equal(await service.hasUserActivatedPromo(promo.id,referrer),true);assert.equal(Number((await one('SELECT COUNT(*) AS n FROM promo_activations WHERE promo_id=?',[promo.id])).n),1);checks++;
    await service.savePromoAlias('FIXTURE','FixturePromo');assert.equal(await service.getPromoNameByAlias('fixture'),'FixturePromo');await service.savePromoAlias('FIXTURE','FixtureReplacement');assert.equal(await service.getPromoNameByAlias('fixture'),'FixtureReplacement');await service.deletePromoAlias('FixtureReplacement');assert.equal(await service.getPromoNameByAlias('fixture'),null);checks++;
    assert.equal((await service.createPartnerPromo('FixturePartnerPromo',-1,'df_balance',7,referrer,0,timestamp/1000-1,referrer,'referrals','normal')).success,true);assert.equal((await service.getExpiredPromos()).length,1);assert.equal(await service.cleanupExpiredPromos(),1);assert.equal((await service.getAllPromos()).length,1);checks++;
    const brokenPromoPool={getConnection:async()=>{const c=await pool.getConnection();return new Proxy(c,{get(target,key){if(key==='execute')return(sql,args)=>sql.startsWith('DELETE FROM promos WHERE')?target.execute('SELECT missing_promo_fixture_column'):target.execute(sql,args);const value=target[key];return typeof value==='function'?value.bind(target):value;}});}};
    await assert.rejects(createMysqlApi(createDatabaseRuntime(brokenPromoPool)).deletePromoById(promo.id),{code:'ER_BAD_FIELD_ERROR'});assert.equal(await service.hasUserActivatedPromo(promo.id,referrer),true);assert.ok(await service.getPromoById(promo.id));checks++;
    assert.equal((await service.deletePromoById(promo.id)).success,true);assert.equal(await service.hasUserActivatedPromo(promo.id,referrer),false);assert.equal((await service.deletePromoById(promo.id)).success,false);checks++;
    const promoService=createMysqlApi(runtime,{now:()=>timestamp,random:()=>0});
    await service.createPromo('FixtureRedeemOnce',1,'balance',100,referrer,0);const beforeRedeem=await profile(referrer);
    const redeemOnce={playerId:referrer,name:'FixtureRedeemOnce',operationKey:'fixture_redeem_once'};const redeemed=await promoService.redeemPromo(redeemOnce);assert.equal(redeemed.candyBonus,2);assert.equal((await profile(referrer)).balance,beforeRedeem.balance+100);assert.equal((await profile(referrer)).candy,beforeRedeem.candy+2);assert.equal(await service.getPromoByName('FixtureRedeemOnce'),undefined);checks++;
    const redeems=await Promise.all(Array.from({length:20},()=>promoService.redeemPromo(redeemOnce)));assert.ok(redeems.every(result=>result.replayed));assert.equal((await profile(referrer)).balance,beforeRedeem.balance+100);assert.equal((await profile(referrer)).candy,beforeRedeem.candy+2);checks++;
    const promoLog=await one("SELECT COUNT(*) AS n,MAX(currency) AS currency,MAX(action) AS action FROM finance_log WHERE type='promo' AND ref='FixtureRedeemOnce' AND success=1");assert.equal(Number(promoLog.n),1);assert.equal(promoLog.currency,'PF');assert.ok(promoLog.action.includes('активировал'));checks++;
    await service.createPromo('FixtureRedeemOnce',1,'balance',200,referrer,0);assert.equal((await promoService.redeemPromo(redeemOnce)).promoId,redeemed.promoId);assert.equal((await service.getPromoByName('FixtureRedeemOnce')).activations_left,1);checks++;
    await service.createPromo('FixtureUnlimited',-1,'tickets',3,referrer,0,timestamp/1000+100);const ticketsBefore=await service.getTickets(referrer);await promoService.redeemPromo({...redeemOnce,name:'FixtureUnlimited',operationKey:'fixture_unlimited_first'});await assert.rejects(promoService.redeemPromo({...redeemOnce,name:'FixtureUnlimited',operationKey:'fixture_unlimited_second'}),{code:'PROMO_ALREADY_ACTIVATED'});assert.equal(await service.getTickets(referrer),ticketsBefore+3);checks++;
    await service.createPromo('FixtureRolePromo',1,'df_balance',5,referrer,6);await assert.rejects(promoService.redeemPromo({...redeemOnce,name:'FixtureRolePromo',operationKey:'fixture_role_denied'}),{code:'PROMO_ROLE_DENIED'});await service.createStatus('GOLD',3);const goldRole=await service.getStatusByName('GOLD');assert.notEqual(goldRole.id,6);await service.updateUserStatus(referrer,goldRole.id);await promoService.redeemPromo({...redeemOnce,name:'FixtureRolePromo',operationKey:'fixture_role_allowed'});checks++;
    await service.createPartnerPromo('FixtureAudience',-1,'balance',10,referrer,0,null,referrer,'referrals','normal');await assert.rejects(promoService.redeemPromo({...redeemOnce,name:'FixtureAudience',operationKey:'fixture_audience_denied'}),{code:'PROMO_AUDIENCE_DENIED'});await promoService.redeemPromo({playerId:'900000032',name:'FixtureAudience',operationKey:'fixture_audience_allowed'});checks++;
    await service.createPromo('FixtureExpiredRedeem',-1,'balance',10,referrer,0,timestamp/1000-1);await assert.rejects(promoService.redeemPromo({...redeemOnce,name:'FixtureExpiredRedeem',operationKey:'fixture_expired_redeem'}),{code:'PROMO_EXPIRED'});checks++;
    await service.createPromo('FixtureZeroExpiry',-1,'tickets',1,referrer,0,0);assert.equal((await promoService.redeemPromo({...redeemOnce,name:'FixtureZeroExpiry',operationKey:'fixture_zero_expiry'})).success,true);checks++;
    await service.createPromo('FixtureRedeemRollback',1,'balance',10,referrer,0);const beforePromoFailure=await profile(referrer);
    const brokenRedeemPool={getConnection:async()=>{const c=await pool.getConnection();return new Proxy(c,{get(target,key){if(key==='execute')return(sql,args)=>sql.startsWith('INSERT INTO promo_redemptions')?target.execute('SELECT missing_redemption_fixture_column'):target.execute(sql,args);const value=target[key];return typeof value==='function'?value.bind(target):value;}});}};
    const redeemRollback={...redeemOnce,name:'FixtureRedeemRollback',operationKey:'fixture_redeem_sql_failure'};await assert.rejects(createMysqlApi(createDatabaseRuntime(brokenRedeemPool),{now:()=>timestamp,random:()=>0}).redeemPromo(redeemRollback),{code:'ER_BAD_FIELD_ERROR'});assert.equal((await profile(referrer)).balance,beforePromoFailure.balance);assert.equal((await profile(referrer)).candy,beforePromoFailure.candy);assert.equal((await service.getPromoByName('FixtureRedeemRollback')).activations_left,1);await promoService.redeemPromo(redeemRollback);checks++;
    await service.createPromo('FixtureLastActivation',1,'tickets',1,referrer,0);const racePlayers=['900000032','900000033'];const totalTickets=(await service.getTickets(racePlayers[0]))+(await service.getTickets(racePlayers[1]));const lastActivation=await Promise.allSettled(racePlayers.map((playerId,i)=>promoService.redeemPromo({playerId,name:'FixtureLastActivation',operationKey:'fixture_last_activation_'+i})));assert.equal(lastActivation.filter(r=>r.status==='fulfilled').length,1);assert.equal((await service.getTickets(racePlayers[0]))+(await service.getTickets(racePlayers[1])),totalTickets+1);checks++;
    const decisionAdmin='900000041';await create(decisionAdmin);await pool.execute('INSERT INTO role_catalog(id,name,priority) VALUES (2,?,1)',['FixturePartnerAdmin']);await pool.execute('INSERT INTO player_roles(player_id,role_id,role_order,original_value_json) VALUES (?,2,0,?)',[decisionAdmin,'2']);
    const currencyDecisionRequest=await service.createPartnerCurrencyRequest(referrer,'FixtureDecisionPF','balance',500);const decide={requestId:currencyDecisionRequest,adminId:decisionAdmin,decision:'approve'};
    await assert.rejects(service.decidePartnerRequest({...decide,adminId:referrer}),{code:'PARTNER_ADMIN_DENIED'});assert.equal((await service.getPartnerRequestById(currencyDecisionRequest)).status,'pending');checks++;
    const pfBeforeDecision=(await profile(referrer)).balance;const decisions=await Promise.all(Array.from({length:20},()=>service.decidePartnerRequest(decide)));assert.equal(decisions.filter(result=>!result.replayed).length,1);assert.equal((await profile(referrer)).balance,pfBeforeDecision+500);assert.equal((await service.getPartnerRequestById(currencyDecisionRequest)).status,'approved');checks++;
    await assert.rejects(service.decidePartnerRequest({...decide,decision:'reject'}),{code:'PARTNER_REQUEST_PROCESSED'});checks++;
    const dfDecisionRequest=await service.createPartnerCurrencyRequest(referrer,'FixtureDecisionDF','df_balance',10);const dfBeforeDecision=(await profile(referrer)).df_balance;await service.decidePartnerRequest({requestId:dfDecisionRequest,adminId:decisionAdmin,decision:'approve',overrides:{prize_amount:20,partner_id:'900099999'}});assert.equal((await profile(referrer)).df_balance,dfBeforeDecision+20);assert.equal((await service.getPartnerRequestById(dfDecisionRequest)).prize_amount,20);checks++;
    const promoDecisionRequest=await service.createPartnerRequest(referrer,'FixtureDecisionPromo','tickets',3,'referrals','normal');await service.decidePartnerRequest({requestId:promoDecisionRequest,adminId:decisionAdmin,decision:'approve'});assert.equal((await service.getPromoByName('FixtureDecisionPromo')).creator_id,referrer);const duplicateDecision=await service.createPartnerRequest(referrer,'FixtureDecisionPromo','tickets',3,'all','normal');await assert.rejects(service.decidePartnerRequest({requestId:duplicateDecision,adminId:decisionAdmin,decision:'approve'}),{code:'PROMO_NAME_TAKEN'});assert.equal((await service.getPartnerRequestById(duplicateDecision)).status,'pending');checks++;
    const beforeLimitDecision=(await profile(referrer)).balance;await pool.execute("UPDATE wallets SET balance=140000001 WHERE player_id=? AND asset='PF' AND bucket='main'",[referrer]);const limitDecision=await service.createPartnerCurrencyRequest(referrer,'FixtureDecisionLimit','balance',1);await assert.rejects(service.decidePartnerRequest({requestId:limitDecision,adminId:decisionAdmin,decision:'approve'}),{code:'DESTINATION_LIMIT'});assert.equal((await profile(referrer)).balance,140000001);assert.equal((await service.getPartnerRequestById(limitDecision)).status,'pending');await pool.execute("UPDATE wallets SET balance=? WHERE player_id=? AND asset='PF' AND bucket='main'",[beforeLimitDecision,referrer]);checks++;
    const rollbackDecision=await service.createPartnerCurrencyRequest(referrer,'FixtureDecisionRollback','df_balance',7);const beforeDecisionFailure=(await profile(referrer)).df_balance;
    const brokenDecisionPool={getConnection:async()=>{const c=await pool.getConnection();return new Proxy(c,{get(target,key){if(key==='execute')return(sql,args)=>sql.startsWith('INSERT INTO partner_request_decisions')?target.execute('SELECT missing_decision_fixture_column'):target.execute(sql,args);const value=target[key];return typeof value==='function'?value.bind(target):value;}});}};
    await assert.rejects(createMysqlApi(createDatabaseRuntime(brokenDecisionPool)).decidePartnerRequest({requestId:rollbackDecision,adminId:decisionAdmin,decision:'approve'}),{code:'ER_BAD_FIELD_ERROR'});assert.equal((await profile(referrer)).df_balance,beforeDecisionFailure);assert.equal((await service.getPartnerRequestById(rollbackDecision)).status,'pending');checks++;
    const raceDecision=await service.createPartnerCurrencyRequest(referrer,'FixtureDecisionRace','df_balance',3);const raceBalance=(await profile(referrer)).df_balance;const decisionRace=await Promise.allSettled(['approve','reject'].map(decision=>service.decidePartnerRequest({requestId:raceDecision,adminId:decisionAdmin,decision})));assert.equal(decisionRace.filter(row=>row.status==='fulfilled').length,1);const raceStatus=(await service.getPartnerRequestById(raceDecision)).status;assert.equal((await profile(referrer)).df_balance,raceBalance+(raceStatus==='approved'?3:0));checks++;
    checks+=await require('./check-finance-logs.cjs').runFinanceLogChecks({pool,runtime,service,playerId:referrer,now:timestamp});
    checks+=await require('./check-boss-state.cjs').runBossStateChecks({pool,runtime,service,playerId:'900000100',now:timestamp});
    checks+=await require('./check-attack-upgrade.cjs').runAttackUpgradeChecks({pool,service,playerId:'900000100',now:timestamp});
    checks+=await require('./check-weapon-purchase.cjs').runWeaponPurchaseChecks({pool,service,playerId:'900000100',now:timestamp});
    checks+=await require('./check-boss-rewards.cjs').runBossRewardChecks({pool,service,playerId:'900000100',now:timestamp});
    checks+=await require('./check-boss-combat.cjs').runBossCombatChecks({pool,runtime,now:timestamp});
    checks+=await require('./check-double-bets.cjs').runDoubleBetChecks({pool,runtime,now:timestamp});
    checks+=await require('./check-referrer-bank.cjs').runReferrerBankChecks({pool,runtime,now:timestamp});
    checks+=await require('./check-double-statistics.cjs').runDoubleStatisticsChecks({pool,runtime,now:timestamp});
    checks+=await require('./check-double-settlement.cjs').runDoubleSettlementChecks({pool,runtime,now:timestamp});
    const diceRound='fixture_runtime_dice',diceChat='-9305';
    try{
      await Promise.all(Array.from({length:20},()=>service.logDiceRound(diceRound,diceChat,timestamp,100)));
      const betIds=[];
      for(const amount of [100,200,300,400,500,600,600,99,4000001]){
        betIds.push(await service.logDiceBet(diceRound,diceChat,ids[0],'Fixture',amount));
      }
      assert.deepEqual(await service.getLastDiceBetsInChat(diceChat),[600,500,400,300,200]);
      assert.deepEqual(await service.getLastDiceBetsInChat('-9306'),[]);
      checks++;
      await service.updateDiceBetResult(betIds[0],6,5,11,true,1000);
      await service.finishDiceRoundLog(diceRound,ids[0],1000,9);
      await service.logDiceRound(diceRound,diceChat,timestamp+1,200);
      const closed=await one('SELECT status,round_amount,total_bank,participants_count,winner_id FROM dice_rounds_log WHERE round_id=?',[diceRound]);
      assert.deepEqual({...closed,round_amount:Number(closed.round_amount),total_bank:Number(closed.total_bank)},
        {status:'finished',round_amount:100,total_bank:1000,participants_count:'9',winner_id:ids[0]});
      const bet=await one('SELECT dice1,dice2,total_points,is_winner,win_amount FROM dice_bets_log WHERE id=?',[betIds[0]]);
      assert.deepEqual({...bet,win_amount:Number(bet.win_amount)},{dice1:'6',dice2:'5',total_points:'11',is_winner:'1',win_amount:1000});
      checks++;
    }finally{
      await pool.execute('DELETE FROM dice_bets_log WHERE round_id=?',[diceRound]);
      await pool.execute('DELETE FROM dice_rounds_log WHERE round_id=?',[diceRound]);
    }
    const fundedDiceChat='-9307',fundedRound='fixture_funded_dice';
    const refundDiceRound='fixture_refund_dice',botDiceRound='fixture_bot_dice';
    const historicalDiceRound='fixture_historical_dice';
    const dicePlayers=ids.slice(12,18);
    const diceBalance=async id=>BigInt((await one("SELECT balance FROM wallets WHERE player_id=? AND asset='PF' AND bucket='main'",[id])).balance);
    const placeDice=(playerId,options={})=>service.placeDiceBet({
      roundId:fundedRound,chatId:fundedDiceChat,playerId,amount:100,operationKey:'fixture_dice_'+playerId,...options,
    });
    try{
      await service.activateDiceMode(fundedDiceChat);
      for(const id of dicePlayers)await pool.execute("UPDATE wallets SET balance=1000 WHERE player_id=? AND asset='PF' AND bucket='main'",[id]);
      const opens=await Promise.all(Array.from({length:20},()=>service.openDiceRound({roundId:fundedRound,chatId:fundedDiceChat,amount:100})));
      assert.equal(opens.filter(round=>!round.replayed).length,1);
      assert.ok(opens.every(round=>round.endTime===timestamp+30000));
      await assert.rejects(service.openDiceRound({roundId:'fixture_dice_same_amount',chatId:fundedDiceChat,amount:100}),{code:'DICE_ROUND_AMOUNT_EXISTS'});
      checks++;

      await assert.rejects(placeDice(dicePlayers[0],{amount:200}),{code:'DICE_AMOUNT_MISMATCH'});
      await pool.execute("UPDATE wallets SET balance=0 WHERE player_id=? AND asset='PF' AND bucket='main'",[dicePlayers[2]]);
      await assert.rejects(placeDice(dicePlayers[2]),{code:'INSUFFICIENT_FUNDS'});
      assert.equal(await diceBalance(dicePlayers[2]),0n);
      await pool.execute("UPDATE wallets SET balance=1000 WHERE player_id=? AND asset='PF' AND bucket='main'",[dicePlayers[2]]);
      await service.addToBlacklist(dicePlayers[3],'Fixture');
      await assert.rejects(placeDice(dicePlayers[3]),{code:'PLAYER_BANNED'});
      assert.equal(await diceBalance(dicePlayers[3]),1000n);
      await service.removeFromBlacklist(dicePlayers[3]);
      const repeats=await Promise.all(Array.from({length:20},()=>placeDice(dicePlayers[0])));
      assert.equal(repeats.filter(result=>!result.replayed).length,1);
      assert.ok(repeats.every(result=>result.betId===repeats[0].betId&&result.logId===repeats[0].logId));
      assert.equal(await diceBalance(dicePlayers[0]),900n);
      assert.equal((await service.resetAccount(dicePlayers[0],'fixture_pending_reset')).success,false);
      assert.match((await service.deleteUserAccount(dicePlayers[0])).message,/незавершённые ставки/);
      await assert.rejects(placeDice(dicePlayers[0],{operationKey:'fixture_dice_duplicate'}),{code:'DICE_ALREADY_JOINED'});
      await assert.rejects(placeDice(dicePlayers[0],{extend:true}),{code:'OPERATION_KEY_CONFLICT'});
      checks++;

      const brokenDicePool={getConnection:async()=>{
        const connection=await pool.getConnection();
        return new Proxy(connection,{get(target,key){
          if(key==='execute')return(sql,args)=>{
            if(sql.startsWith('UPDATE wallet_operations SET result_json'))return target.execute('SELECT missing_dice_fixture_column');
            return target.execute(sql,args);
          };
          const value=target[key];
          return typeof value==='function'?value.bind(target):value;
        }});
      }};
      const brokenDice=createMysqlApi(createDatabaseRuntime(brokenDicePool),{now:()=>timestamp});
      const retry={roundId:fundedRound,chatId:fundedDiceChat,playerId:dicePlayers[1],amount:100,operationKey:'fixture_dice_retry',extend:true};
      await assert.rejects(brokenDice.placeDiceBet(retry),{code:'ER_BAD_FIELD_ERROR'});
      assert.equal(await diceBalance(retry.playerId),1000n);
      assert.equal(Number((await one('SELECT end_time FROM dice_rounds WHERE round_id=?',[fundedRound])).end_time),timestamp+30000);
      for(const table of ['dice_bets','dice_bets_log','dice_bet_operations']){
        assert.equal(Number((await one('SELECT COUNT(*) AS n FROM '+table+' WHERE round_id=?',[fundedRound])).n),1);
      }
      assert.equal(Number((await one("SELECT COUNT(*) AS n FROM finance_log WHERE type='dice_bet' AND entity_id=?",[fundedRound])).n),1);
      assert.equal((await service.placeDiceBet(retry)).endTime,timestamp+40000);
      checks++;

      const slots=await Promise.allSettled(dicePlayers.slice(2).map(id=>placeDice(id,{extend:true})));
      assert.equal(slots.filter(result=>result.status==='fulfilled').length,3);
      assert.equal(slots.find(result=>result.status==='rejected').reason.code,'DICE_ROUND_FULL');
      assert.equal(Number((await one('SELECT end_time FROM dice_rounds WHERE round_id=?',[fundedRound])).end_time),timestamp+70000);
      for(const [index,id] of dicePlayers.slice(2).entries())assert.equal(await diceBalance(id),slots[index].status==='fulfilled'?900n:1000n);
      const late=createMysqlApi(runtime,{now:()=>timestamp+70000});
      await assert.rejects(late.placeDiceBet({...retry,operationKey:'fixture_dice_late'}),{code:'DICE_BETS_CLOSED'});
      checks++;

      const rolls=[0,0,0.99,0.99,0.5,0.5,0.1,0.25,0.9,0.6];
      let rollIndex=0;
      const settlement=createMysqlApi(runtime,{now:()=>timestamp+70000,random:()=>rolls[rollIndex++%rolls.length]});
      await settlement.cleanupDiceLogs(0);
      assert.equal(Number((await one('SELECT COUNT(*) AS n FROM dice_bets_log WHERE round_id=?',[fundedRound])).n),5);
      const lateFailurePool={getConnection:async()=>{
        const connection=await pool.getConnection();
        return new Proxy(connection,{get(target,key){
          if(key==='execute')return(sql,args)=>sql.startsWith('UPDATE dice_runtime_rounds SET result_json')
            ?target.execute('SELECT missing_dice_settlement_fixture_column'):target.execute(sql,args);
          const value=target[key];
          return typeof value==='function'?value.bind(target):value;
        }});
      }};
      const failure=createMysqlApi(createDatabaseRuntime(lateFailurePool),{now:()=>timestamp+70000,random:()=>rolls[rollIndex++%rolls.length]});
      await assert.rejects(failure.resolveDiceRound(fundedRound),{code:'ER_BAD_FIELD_ERROR'});
      const savedPlan=JSON.parse((await one('SELECT plan_json FROM dice_runtime_rounds WHERE round_id=?',[fundedRound])).plan_json);
      assert.equal(await diceBalance(savedPlan.winner),900n);
      assert.equal(Number((await one("SELECT COUNT(*) AS n FROM finance_log WHERE type='dice_payout' AND entity_id=?",[fundedRound])).n),0);
      const outcomes=await Promise.all(Array.from({length:20},()=>settlement.resolveDiceRound(fundedRound)));
      const [payout]=outcomes.filter(result=>!result.replayed);
      assert.equal(outcomes.filter(result=>!result.replayed).length,1);
      assert.equal(payout.prize,475);
      assert.deepEqual(payout.results,savedPlan.results);
      assert.equal(await diceBalance(payout.winner),1375n);
      assert.ok(outcomes.every(result=>result.winner===payout.winner));
      const winnerStats=await service.getDiceStatisticsRows(payout.winner);
      assert.deepEqual(winnerStats.map(row=>[row.round_id,Number(row.won),Number(row.amount),Number(row.payout)]),
        [[fundedRound,1,100,475]]);
      assert.ok((await service.listPendingDiceRounds()).some(round=>round.round_id===fundedRound));
      await service.markDiceResultDelivered(fundedRound);
      assert.ok(!(await service.listPendingDiceRounds()).some(round=>round.round_id===fundedRound));
      await settlement.cleanupDiceLogs(0);
      assert.equal(Number((await one('SELECT COUNT(*) AS n FROM dice_bets_log WHERE round_id=?',[fundedRound])).n),0);
      assert.deepEqual(await service.getDiceStatisticsRows(payout.winner),winnerStats);
      checks++;

      await service.openDiceRound({roundId:refundDiceRound,chatId:fundedDiceChat,amount:100});
      const candidate=dicePlayers[0],beforeRefund=await diceBalance(candidate);
      await placeDice(candidate,{roundId:refundDiceRound,operationKey:'fixture_dice_refund'});
      const refund=createMysqlApi(runtime,{now:()=>timestamp+30000,random:()=>0.9});
      const lostAck=Object.assign(new Error('Fixture commit acknowledgement lost'),{code:'FIXTURE_DICE_COMMIT_ACK'});
      const lostAckPool={getConnection:async()=>{
        const connection=await pool.getConnection();
        let creditWritten=false;
        return new Proxy(connection,{get(target,key){
          if(key==='execute')return(sql,args)=>{
            if(sql.startsWith('UPDATE dice_runtime_rounds SET result_json'))creditWritten=true;
            return target.execute(sql,args);
          };
          if(key==='commit')return async()=>{
            await target.commit();
            if(creditWritten)throw lostAck;
          };
          const value=target[key];
          return typeof value==='function'?value.bind(target):value;
        }});
      }};
      const interruptedRefund=createMysqlApi(createDatabaseRuntime(lostAckPool),{now:()=>timestamp+30000,random:()=>0.9});
      await assert.rejects(interruptedRefund.resolveDiceRound(refundDiceRound),{code:lostAck.code});
      const recoveredRefund=await refund.resolveDiceRound(refundDiceRound);
      assert.equal(recoveredRefund.state,'refunded');
      assert.equal(recoveredRefund.replayed,true);
      assert.equal(await diceBalance(candidate),beforeRefund);
      assert.equal(Number((await one("SELECT COUNT(*) AS n FROM finance_log WHERE type='dice_refund' AND entity_id=?",[refundDiceRound])).n),1);
      checks++;

      await service.openDiceRound({roundId:botDiceRound,chatId:fundedDiceChat,amount:100});
      await placeDice(candidate,{roundId:botDiceRound,operationKey:'fixture_dice_bot'});
      const offer=createMysqlApi(runtime,{now:()=>timestamp+30000,random:()=>0.1});
      assert.equal((await offer.resolveDiceRound(botDiceRound)).state,'waiting_bot');
      assert.equal(await offer.acceptDiceBotChallenge({roundId:botDiceRound,chatId:fundedDiceChat,playerId:dicePlayers[1]}),null);
      assert.equal((await offer.acceptDiceBotChallenge({roundId:botDiceRound,chatId:fundedDiceChat,playerId:candidate})).endTime,timestamp+40000);
      const botOutcome=await createMysqlApi(runtime,{now:()=>timestamp+40000,random:()=>0.1}).resolveDiceRound(botDiceRound);
      assert.equal(botOutcome.winner,'F_BOT');
      assert.equal(await diceBalance(candidate),beforeRefund-100n);
      assert.deepEqual((await service.getDiceStatisticsRows(candidate)).map(row=>[row.round_id,Number(row.won),Number(row.payout)]),
        [[botDiceRound,0,0],[fundedRound,0,0]]);
      await service.logDiceRound(historicalDiceRound,fundedDiceChat,timestamp,100);
      const historicalBet=await service.logDiceBet(historicalDiceRound,fundedDiceChat,candidate,'Fixture',100);
      await service.updateDiceBetResult(historicalBet,6,6,12,true,190);
      await service.finishDiceRoundLog(historicalDiceRound,candidate,200,2);
      assert.deepEqual((await service.getDiceStatisticsRows(candidate)).map(row=>[row.round_id,Number(row.won),Number(row.payout)]),
        [[historicalDiceRound,1,190],[botDiceRound,0,0],[fundedRound,0,0]]);
      checks++;
    }finally{
      for(const roundId of [fundedRound,refundDiceRound,botDiceRound,historicalDiceRound]){
        for(const table of ['dice_bet_operations','dice_runtime_rounds','dice_bets','dice_bets_log','dice_rounds_log','dice_rounds']){
          await pool.execute('DELETE FROM '+table+' WHERE round_id=?',[roundId]);
        }
      }
      await pool.execute('DELETE FROM chats WHERE chat_id=?',[fundedDiceChat]);
    }
    const settingsId='900000119';
    const settingsNumeric=(await profile(settingsId)).numeric_id;
    await service.blockTransfersByNumericId(settingsNumeric);
    assert.equal(await service.areTransfersBlockedByNumericId(settingsNumeric),true);
    await service.unblockTransfersByNumericId(settingsNumeric);
    assert.equal(await service.areTransfersBlockedByNumericId(settingsNumeric),false);
    assert.equal((await service.setAccountLevelByNumericId(settingsNumeric,10)).success,true);
    assert.equal((await profile(settingsId)).account_level,10);
    assert.equal((await service.updateNumericId(settingsNumeric,666)).success,true);
    assert.ok(!(await service.getFreeReservedNumericIds()).includes(666));
    assert.equal((await service.getPlayerByAnyIdPm('666')).id,settingsId);
    assert.equal((await service.updateReferralBonusAmount(666)).success,true);
    assert.equal((await service.setReferralBonusForAllUsers()).success,true);
    assert.equal((await service.resetAllBonusTimes()).success,true);
    checks++;
    await Promise.all(Array.from({length:20},(_,index)=>service.saveFormIdToDatabase(settingsId,'form_'+index)));
    const [firstForm,...remaining]=JSON.parse((await profile(settingsId)).form_ids);
    assert.equal(new Set([firstForm,...remaining]).size,20);
    await service.deleteFormIdFromDatabase(settingsId);
    assert.deepEqual(JSON.parse((await profile(settingsId)).form_ids),remaining);
    await pool.execute('DELETE FROM player_forms WHERE player_id=?',[settingsId]);
    checks++;
    const aliases=await Promise.all(['Фикстура', 'FIKSTURA'].map(name=>service.generatePromoAlias(name)));
    assert.equal(new Set(aliases).size,2);
    assert.equal(await service.getPromoNameByAlias(aliases[0]),'Фикстура');
    assert.equal(await service.getPromoNameByAlias(aliases[1]),'FIKSTURA');
    assert.equal(await service.generatePromoAlias('Фикстура'),aliases[0]);
    checks++;
    const special='FixtureRuntimeSpecial';
    const prefixed=await Promise.all(Array.from({length:20},()=>service.createSpecialPrefix(special,settingsId)));
    assert.equal(prefixed.filter(result=>result.success).length,1);
    const prefix=await one('SELECT id FROM special_prefixes WHERE prefix=?',[special]);
    assert.equal((await service.assignSpecialPrefixToUser(666,Number(prefix.id))).success,true);
    assert.equal((await service.deleteSpecialPrefix(prefix.id)).success,true);
    assert.deepEqual(JSON.parse((await profile(settingsId)).special_prefix_ids),[Number(prefix.id)]);
    checks++;
    assert.equal((await service.setPlayerBalanceByNumericId(666,1000,'fixture_abs')).success,true);
    await Promise.all(Array.from({length:20},()=>service.updateUserBalanceByNumericId(666,-100,'PF','fixture_retry')));
    assert.equal((await profile(settingsId)).balance,900);
    assert.equal((await service.setPlayerBalanceByNumericId(666,1000,'fixture_abs')).success,true);
    assert.equal((await profile(settingsId)).balance,900);
    const withdrawals=await Promise.all(Array.from({length:12},(_,index)=>service.takeItemFromUser(settingsId,'balance',100,'fixture_many_'+index)));
    assert.equal(withdrawals.filter(result=>result.success).length,9);
    assert.equal((await profile(settingsId)).balance,0);
    assert.equal((await service.updateUserDFBalance(settingsId,5,'df_balance','fixture_df')).newBalance,5);
    checks++;
    const skins=await Promise.all(Array.from({length:20},()=>service.giveSkinToUser(666,1001)));
    assert.equal(skins.filter(result=>result.success).length,1);
    assert.equal((await service.getUserSkinsByNumericId(666))[0].serial_number,skins.find(result=>result.success).serial);
    assert.equal((await service.getAllSkinsWithOwnershipPm(settingsId)).find(row=>row.id===1001).owned,true);
    assert.equal((await service.takeSkinFromUser(666,1001)).success,true);
    await service.addDonationToHistory(settingsId,5);
    assert.equal((await service.getDonationHistory(settingsId)).at(-1).amount,5);
    checks++;
    const backfillName='FixtureRuntimeBackfill';
    assert.equal((await service.createPromo(backfillName,2,'balance',100,referrer,0)).success,true);
    const backfillPromo=await service.getPromoByName(backfillName);
    await service.recordPromoActivation(backfillPromo.id,settingsId);
    const backfills=await Promise.all(Array.from({length:20},()=>service.backfillPromoActivationLogs()));
    assert.ok(backfills.every(result=>result.success));
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM finance_log WHERE type='promo' AND actor_user_id=? AND ref=?",[settingsId,backfillName])).n),1);
    checks++;
    assert.ok(service.PM_EDITABLE_FIELDS.includes('balance'));
    assert.equal((await service.setUserFieldPm(settingsId,'ticket_formula','bad')).success,false);
    assert.equal((await service.setUserFieldPm(settingsId,'balance',50,'fixture_pm_balance')).success,true);
    assert.equal((await service.setUserFieldPm(settingsId,'referrer_bank','12.75','fixture_pm_bank')).success,true);
    assert.equal(await service.getReferrerBank(settingsId),12.75);
    assert.equal((await service.setUserFieldPm(settingsId,'container_type_1',2,'fixture_pm_containers')).success,true);
    const opening={playerId:settingsId,type:1,quantity:1,operationKey:'fixture_atomic_open'};
    const openingFailure=()=>{throw Object.assign(new Error('Fixture prize failure'),{code:'FIXTURE_OPEN_FAILED'});};
    await assert.rejects(service.openContainersAtomic(opening,openingFailure),{code:'FIXTURE_OPEN_FAILED'});
    assert.equal((await profile(settingsId)).container_type_1,2);
    let draws=0;
    const prizes=await Promise.all(Array.from({length:20},()=>service.openContainersAtomic(opening,async remaining=>{
      draws++;
      await service.updateUserBalance(settingsId,25);
      return 'remaining:'+remaining;
    })));
    assert.equal(draws,1);
    assert.ok(prizes.every(result=>result==='remaining:1'));
    assert.equal((await profile(settingsId)).balance,75);
    assert.equal((await profile(settingsId)).container_type_1,1);
    checks++;
    const resets=await Promise.all(Array.from({length:20},()=>service.resetAccount(settingsId,'fixture_player_reset')));
    assert.ok(resets.every(result=>result.success));
    const reset=await profile(settingsId);
    assert.equal(reset.numeric_id,666);
    assert.equal(reset.balance,0);
    assert.equal(reset.df_balance,0);
    assert.equal(reset.container_type_1,0);
    assert.equal(reset.is_registered,0);
    assert.equal(JSON.parse(reset.donations_history).at(-1).amount,5);
    checks++;
    const reportId=await service.createReportRecord(settingsId,'Fixture','Fixture runtime report');
    assert.ok((await service.getUnansweredReportRecords()).some(report=>report.id===reportId));
    const answers=await Promise.all(Array.from({length:20},()=>service.answerReportRecord(reportId,'Fixture answer',referrer,'Fixture')));
    assert.equal(answers.filter(Boolean).length,1);
    assert.equal((await service.rateReportRecord(reportId,dicePlayers[0],'like')).accepted,false);
    const adminBefore=await profile(referrer);
    const ratings=await Promise.all(Array.from({length:20},()=>service.rateReportRecord(reportId,settingsId,'like')));
    assert.equal(ratings.filter(result=>result.accepted).length,1);
    const adminAfter=await profile(referrer);
    assert.equal(adminAfter.df_balance,adminBefore.df_balance+1);
    assert.equal(adminAfter.likes_received,adminBefore.likes_received+1);
    assert.equal((await service.getReportRecord(reportId)).user_feedback,'like');
    await service.setReportBlocked(settingsId,true);
    assert.equal((await profile(settingsId)).report_blocked,1);
    await service.setReportBlocked(settingsId,false);
    await service.deleteReportRecord(reportId);
    await service.saveRegistrationSession(settingsId,{step:'fixture'});
    assert.deepEqual(await service.getRegistrationSession(settingsId),{step:'fixture'});
    await service.destroyRegistrationSession(settingsId);
    await service.saveSkinShopSession(settingsId,{view:'fixture'});
    assert.deepEqual(await service.getSkinShopSession(settingsId),{view:'fixture'});
    await service.destroySkinShopSession(settingsId);
    const physicsPlayer=(await service.getPhysicsPlayers()).find(player=>player.id===settingsId);
    assert.equal(physicsPlayer.numeric_id,666);
    assert.equal(physicsPlayer.balance,0);
    checks++;
    const archiveId=settingsId;
    const archiveNickname='Fixture Archive';
    await service.updateUsername(archiveId,archiveNickname);
    assert.deepEqual((await service.getPlayerIdsByNickname(archiveNickname)).map(Number),[666]);
    const currencyRows=()=>one("SELECT balance FROM wallets WHERE player_id=? AND asset='PF' AND bucket='main'",[archiveId]);
    const archivedSkin=await service.addSkinToUser(archiveId,1001);
    assert.equal(archivedSkin.success,true);
    assert.equal((await service.setPlayerBalanceByNumericId(666,'51','fixture_archive_balance')).success,true);
    await service.saveRegistrationSession(archiveId,{step:'fixture archive'});
    await assert.rejects(service.transaction(async()=>{
      assert.equal((await service.deleteUserAccount(archiveId)).success,true);
      throw new Error('Fixture archive rollback');
    }),/Fixture archive rollback/);
    assert.equal(await service.isAccountArchived(archiveId),false);
    assert.deepEqual(await service.getRegistrationSession(archiveId),{step:'fixture archive'});
    checks++;
    const [credit,...archives]=await Promise.all([
      service.updateMainBalance(archiveId,5,'fixture_archive_concurrent_credit'),
      ...Array.from({length:20},()=>service.deleteUserAccount(archiveId)),
    ]);
    assert.ok(archives.every(result=>result.success));
    assert.equal(archives.filter(result=>!result.alreadyArchived).length,1);
    assert.equal(BigInt((await currencyRows()).balance),credit?56n:51n);
    assert.equal(await service.isAccountArchived(archiveId),true);
    assert.equal(await service.getUserById(archiveId),null);
    assert.equal(await service.getUserByNumericId(666),null);
    assert.deepEqual(await service.getPlayerIdsByNickname(archiveNickname),[]);
    assert.ok(!(await service.getPhysicsPlayers()).some(row=>row.id===archiveId));
    assert.equal((await service.getUserStatuses(archiveId)).length,0);
    assert.deepEqual(await service.getRegistrationSession(archiveId),{});
    assert.equal((await service.resetAccount(archiveId,'fixture_after_archive_reset')).success,false);
    assert.equal((await service.updateNumericId(666,1234,archiveId)).success,false);
    assert.equal((await service.takeSkinFromUser(archiveId,1001)).success,false);
    assert.equal((await one('SELECT serial_number FROM user_skins WHERE user_id=? AND skin_id=1001',[archiveId])).serial_number,archivedSkin.serial);
    assert.equal(await service.updateMainBalance(archiveId,1,'fixture_after_archive_credit'),false);
    await assert.rejects(service.adjustInventory({playerId:archiveId,item:'candy',delta:1,operationKey:'fixture_archived_candy'}),{code:'PLAYER_MISSING'});
    await assert.rejects(service.createUserOrUpdate({id:archiveId,first_name:'Fixture'}),{code:'PLAYER_ARCHIVED'});
    assert.equal(BigInt((await currencyRows()).balance),credit?56n:51n);
    checks++;
    const archivedDonation={playerId:archiveId,chargeId:'fixture_charge_after_archive',stars:1,currency:'XTR',invoicePayload:'fixture'};
    assert.equal((await service.processTelegramPayment(archivedDonation)).reward,'10');
    assert.equal((await service.processTelegramPayment(archivedDonation)).replayed,true);
    assert.equal(Number((await one("SELECT balance FROM wallets WHERE player_id=? AND asset='DF' AND bucket='main'",[archiveId])).balance),10);
    checks++;
    return {checks,concurrentRequests:20,isolatedDatabase:true};
  }finally{
    try{if(seeded){
      await pool.execute('DELETE FROM user_skins WHERE skin_id=1001');await pool.execute('DELETE FROM skins WHERE id=1001');
      for(const table of ['partner_request_decisions','promo_redemptions','wallet_operations','inventory_operations','player_prefix_ownership','player_weapon_ownership','user_weapon_durability','payment_inbox','telegram_payments','player_donation_events','finance_log','registration_completions','inventory_entries','wallet_entries','player_referral_intents','player_referrals','player_roles',...Object.keys(groups),'inventory_balances','wallets','player_cards'])await pool.query('DELETE FROM '+table);
      await pool.execute('DELETE FROM prefixes WHERE id=900001');await pool.execute('DELETE FROM special_prefixes WHERE id=900001');await pool.execute('DELETE FROM weapons WHERE id=900001');
      await pool.execute('DELETE FROM role_catalog WHERE id=999992');
      await pool.execute('DELETE FROM role_catalog WHERE id=2');
      await pool.execute('DELETE FROM role_catalog WHERE name=?',['FixtureRole']);
      await pool.execute('DELETE FROM role_catalog WHERE name=?',['GOLD']);
      await pool.query('DELETE FROM player_bans');await pool.query('DELETE FROM mutes');
      for(const table of ['promo_activations','promos','promo_link_aliases','partner_requests'])await pool.query('DELETE FROM '+table);
      for(const table of ['auction','user_attack_states','message_log','daily_admin_actions','daily_admin_kick_actions'])await pool.query('DELETE FROM '+table);
      await pool.query('DELETE FROM registration_sessions');await pool.query('DELETE FROM players');
      await pool.query('UPDATE runtime_control SET projection_run_id=NULL WHERE id=1');
    }}finally{await pool.end();}
  }
}
module.exports={runRegistrationChecks};
if(require.main===module){require('dotenv').config();runRegistrationChecks().then(result=>console.log('[REGISTRATION CHECKS] VERIFIED '+JSON.stringify(result))).catch(error=>{console.log('[REGISTRATION CHECKS] FAILED '+JSON.stringify(require('../src/db/mysql').safeMysqlError(error)));process.exitCode=1;});}
