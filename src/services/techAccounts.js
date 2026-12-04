'use strict';

const {createHash} = require('node:crypto');
const {hasPendingBets} = require('./accountReset');
const {hasBankObligations} = require('../repositories/playerBank');
const {retirePlayerSkins}=require('./skinLedger');
const {groups} = require('../db/playerFields');

const RESET_GROUPS = Object.freeze({
  profile: 'Имя и настройки профиля',
  statuses: 'Статусы',
  prefixes: 'Префиксы',
  forms: 'Формы',
  skins: 'Скины',
  equipment: 'Оружие и боевой прогресс',
  progress: 'Уровень, бонусы и прогресс империи',
  currencies: 'Валюты, акции и контейнеры',
  items: 'Билеты, конфеты и подарки',
  referrals: 'Реферальные данные',
  statistics: 'Игровая статистика',
});

function isTechAdmin(id) {
  return String(process.env.ADMIN_IDS || '').split(',').map(value => value.trim()).filter(Boolean).includes(String(id));
}

function createTechAccounts(runtime, {inventory, runTransaction, now = Date.now}) {
  async function resetStatistics(id) {
    const fields = Object.keys(groups.player_statistics).filter(field => !['likes_received', 'dislikes_received'].includes(field));
    await runtime.execute('UPDATE player_statistics SET ' + fields.map(field => field + '=?').join(',') + ',history_after_ms=? WHERE player_id=?',
      [...fields.map(field => field === 'multiplier_stats' ? '{}' : 0), now(), id]);
  }

  async function clearOwnedProgress(id) {
    await runtime.execute('DELETE FROM empire_licenses WHERE owner_id=?', [id]);
    await runtime.execute('DELETE FROM empire_businesses WHERE owner_id=?', [id]);
    await runtime.execute('DELETE FROM empire_clan_members WHERE user_id=?', [id]);
    await runtime.execute('DELETE FROM empire_clans WHERE leader_id=?', [id]);
  }

  async function resetCurrencies(id, key) {
    const wallets = await runtime.many('SELECT asset,bucket,balance FROM wallets WHERE player_id=? ORDER BY asset,bucket FOR UPDATE', [id]);
    for (const wallet of wallets) {
      // The ledger stores integer minor units, including crypto units of 10^-8.
      await runtime.execute('INSERT INTO wallet_entries(operation_key,player_id,asset,bucket,amount,entry_type,source_run_id) VALUES (?,?,?,?,?,?,NULL)',
        [key + ':' + wallet.asset + ':' + wallet.bucket, id, wallet.asset, wallet.bucket, '-' + String(wallet.balance), 'tech_reset']);
    }
    await runtime.execute('UPDATE wallets SET balance=0 WHERE player_id=?', [id]);
    for (const item of ['npf_shares', 'container_type_1', 'container_type_2', 'container_type_3']) {
      await inventory.adjustInventory({playerId: id, item, quantity: 0, operationKey: key + ':' + item});
    }
  }

  async function resetDomain(id, table, defaults = {}, excluded = []) {
    const fields = Object.keys(groups[table]).filter(field => !excluded.includes(field));
    await runtime.execute('UPDATE ' + table + ' SET ' + fields.map(field => field + '=?').join(',') + ' WHERE player_id=?',
      [...fields.map(field => Object.hasOwn(defaults, field) ? defaults[field] : 0), id]);
  }

  async function resetProfile(id, keep, key) {
    const preserve = new Set(keep);
    if (!preserve.has('currencies')) await resetCurrencies(id, key);
    if (!preserve.has('statistics')) await resetStatistics(id);
    if (!preserve.has('profile')) {
      await runtime.execute("UPDATE players SET display_name='Press Эфыч' WHERE telegram_id=?", [id]);
      await runtime.execute('UPDATE player_statistics SET likes_received=0,dislikes_received=0 WHERE player_id=?', [id]);
      await resetDomain(id, 'player_preferences', {notifications_enabled: 1}, ['report_blocked', 'selected_skin_id', 'active_prefix_id']);
      await resetDomain(id, 'player_activity');
    }
    for (const [group, table] of [['statuses', 'player_roles'], ['prefixes', 'player_prefix_ownership'], ['forms', 'player_forms']]) {
      if (!preserve.has(group)) await runtime.execute('DELETE FROM ' + table + ' WHERE player_id=?', [id]);
    }
    if (!preserve.has('prefixes')) await runtime.execute('UPDATE player_preferences SET active_prefix_id=NULL WHERE player_id=?', [id]);
    if (!preserve.has('skins')) {
      await retirePlayerSkins(runtime.currentExecutor(),id,id,key);
      await runtime.execute('UPDATE player_preferences SET selected_skin_id=NULL WHERE player_id=?', [id]);
    }
    if (!preserve.has('equipment')) {
      await resetDomain(id, 'player_boss_state', {attack_power: 1, active_weapon: '1'});
      await runtime.execute('DELETE FROM player_weapon_ownership WHERE player_id=?', [id]);
      await runtime.execute('DELETE FROM user_weapon_durability WHERE user_id=?', [id]);
    }
    if (!preserve.has('progress')) {
      await clearOwnedProgress(id);
      await resetDomain(id, 'player_bonus_state');
      await resetDomain(id, 'player_empire_state', {empire_clan_id: null});
      await runtime.execute('UPDATE player_cards SET account_level=1 WHERE player_id=?', [id]);
    }
    if (!preserve.has('items')) {
      for (const item of ['tickets', 'fortune_tickets', 'candy', 'secret_gifts']) {
        await inventory.adjustInventory({playerId: id, item, quantity: 0, operationKey: key + ':' + item});
      }
    }
    if (!preserve.has('referrals')) {
      await resetDomain(id, 'player_referral_state', {referral_join_date: null});
      await runtime.execute('DELETE FROM player_referrals WHERE player_id=?', [id]);
      await runtime.execute('DELETE FROM player_referral_intents WHERE player_id=?', [id]);
    }
    const listGroups = {status_ids: 'statuses', prefix_ids: 'prefixes', special_prefix_ids: 'prefixes', form_ids: 'forms', owned_weapons: 'equipment'};
    for (const [field, group] of Object.entries(listGroups)) {
      if (!preserve.has(group)) await runtime.execute('DELETE FROM player_invalid_lists WHERE player_id=? AND field_name=?', [id, field]);
    }
  }

  async function removeProfile(id, actor, player, key) {
    await runtime.execute('UPDATE players SET archived_at_ms=NULL WHERE telegram_id=?',[id]);
    await resetCurrencies(id, key);
    await runtime.execute('INSERT INTO removed_player_accounts(telegram_id,numeric_id,removed_ms,actor_id) VALUES (?,?,?,?)', [id, player.numeric_id, now(), actor]);
    await clearOwnedProgress(id);
    // Keep journals and payment receipts. Delete only profile state and active possessions.
    await runtime.execute('DELETE FROM player_referrals WHERE player_id=? OR referrer_id=?', [id, id]);
    const tables = ['player_cards', 'player_bans', 'player_roles', ...Object.keys(groups), 'wallets', 'inventory_balances',
      'player_referral_intents', 'player_prefix_ownership', 'player_weapon_ownership', 'player_donation_events',
      'player_forms', 'player_invalid_lists', 'double_bet_cooldowns', 'bank_credit_progress'];
    for (const table of tables) await runtime.execute('DELETE FROM ' + table + ' WHERE player_id=?', [id]);
    await retirePlayerSkins(runtime.currentExecutor(),id,actor,key);
    for (const table of ['user_weapon_durability', 'registration_sessions', 'mutes', 'skin_shop_sessions', 'user_attack_states', 'boss_damage']) {
      await runtime.execute('DELETE FROM ' + table + ' WHERE user_id=?', [id]);
    }
    await runtime.execute('DELETE FROM players WHERE telegram_id=?', [id]);
  }

  return {
    async performTechAccountAction({actorId, playerId, action, keep = [], operationKey}) {
      if (!isTechAdmin(actorId)) return {success: false, message: 'Нет доступа.'};
      if (!['reset', 'currencies', 'statistics', 'delete'].includes(action) || !Array.isArray(keep) || keep.some(group => !Object.hasOwn(RESET_GROUPS, group)) ||
          typeof operationKey !== 'string' || !/^[A-Za-z0-9:_-]{1,100}$/.test(operationKey)) return {success: false, message: 'Некорректная операция.'};
      const id = String(playerId), actor = String(actorId);
      const hash = createHash('sha256').update(JSON.stringify({id, actor, action, keep: [...new Set(keep)].sort()})).digest('hex');
      try {
        return await runTransaction(async () => {
          if (action === 'delete') await runtime.one('SELECT id FROM player_id_allocator WHERE id=1 FOR UPDATE');
          await runtime.execute('INSERT INTO tech_account_operations(operation_key,request_hash,actor_id,player_id,created_ms) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)', [operationKey, hash, actor, id, now()]);
          const receipt = await runtime.one('SELECT request_hash,result_json FROM tech_account_operations WHERE operation_key=? FOR UPDATE', [operationKey]);
          if (receipt.request_hash !== hash) throw new Error('OPERATION_CONFLICT');
          if (receipt.result_json) return JSON.parse(receipt.result_json);
          const player = await runtime.one('SELECT numeric_id,archived_at_ms FROM players WHERE telegram_id=? FOR UPDATE', [id]);
          if (!player) return {success: false, message: 'Игрок не найден.'};
          if (player.archived_at_ms !== null && action !== 'delete') return {success: false, message: 'Архивный профиль доступен для просмотра и удаления.'};
          if (await hasPendingBets(runtime, id)) return {success: false, message: 'Сначала дождитесь завершения ставок.'};
          if (action !== 'statistics' && await hasBankObligations(runtime, id)) return {success: false, message: 'Сначала закройте кредит и выведите банковский вклад.'};
          if (action === 'delete' || (action === 'reset' && !keep.includes('progress'))) {
            const sharedClan = await runtime.one('SELECT c.id FROM empire_clans c JOIN empire_clan_members m ON m.clan_id=c.id WHERE c.leader_id=? AND m.user_id<>? LIMIT 1 FOR UPDATE', [id, id]);
            if (sharedClan) return {success: false, message: 'Сначала передайте руководство кланом другому игроку.'};
          }
          if (action === 'delete' && await runtime.one("SELECT charge_hash FROM payment_inbox WHERE state='pending' AND JSON_UNQUOTE(JSON_EXTRACT(event_json,'$.playerId'))=? LIMIT 1", [id])) {
            return {success: false, message: 'Сначала дождитесь обработки оплаченного платежа.'};
          }
          const key = 'tech:' + operationKey;
          if (action === 'delete') await removeProfile(id, actor, player, key);
          if (action === 'reset') await resetProfile(id, keep, key);
          if (action === 'currencies') await resetCurrencies(id, key);
          if (action === 'statistics') await resetStatistics(id);
          const result = {success: true, action, keep};
          await runtime.execute('UPDATE tech_account_operations SET result_json=? WHERE operation_key=?', [JSON.stringify(result), operationKey]);
          return result;
        });
      } catch (error) {
        console.error('[TECH_ACCOUNT]', error.code || error.name);
        return {success: false, message: 'Изменения отменены. Не удалось выполнить операцию.'};
      }
    },
  };
}

module.exports = {createTechAccounts, RESET_GROUPS, isTechAdmin};
