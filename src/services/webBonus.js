'use strict';
const {canManageEconomy} = require('./economyAccess');

const { calculateAdjustment } = require('./balanceAdjustment');
const { mainLimit } = require('./financePolicy');
const { lockWallet, saveWallet } = require('../repositories/wallets');

const interval = 10 * 1000;
const settingsQuery = 'SELECT id, normal_pf, mega_pf FROM web_bonus_wheel_settings ORDER BY id DESC LIMIT 1';

function validWheel(values) {
  return Array.isArray(values) && values.length === 8 && values.every(value =>
    typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n);
}
const megaEvery = 3n;

function createWebBonus(runtime, { runTransaction, logFinance, now = Date.now, random = Math.random, mainAdmin }) {
  const key = (id, spin) => 'web_bonus:' + id + ':' + spin;
  const readState = (id, lock = false) => runtime.one(
    'SELECT b.web_bonus_spins FROM player_bonus_state b JOIN players p ON p.telegram_id=b.player_id ' +
    'WHERE b.player_id=? AND p.archived_at_ms IS NULL AND p.registered=1' + (lock ? ' FOR UPDATE' : ''), [id],
  );
  async function receipt(id, spin) {
    const row = await runtime.one('SELECT result_json FROM wallet_operations WHERE operation_key=?', [key(id, spin)]);
    return row?.result_json ? JSON.parse(row.result_json) : null;
  }
  async function getWebWheelSettings(lock = false) {
    const row = await runtime.one(settingsQuery + (lock ? ' FOR UPDATE' : ''));
    return { version: String(row.id), normal: JSON.parse(row.normal_pf), mega: JSON.parse(row.mega_pf) };
  }

  async function saveWebWheelSettings(actor, { version, normal, mega }) {
    if (!canManageEconomy(actor, mainAdmin)) return { error: 'FORBIDDEN' };
    if (!validWheel(normal) || !validWheel(mega) || typeof version !== 'string' || !/^[1-9]\d{0,18}$/.test(version)) {
      return { error: 'INVALID' };
    }
    return runTransaction(async () => {
      await runtime.one('SELECT id FROM web_bonus_wheel_settings WHERE id=1 FOR UPDATE');
      const previous = await getWebWheelSettings(true);
      if (previous.version !== version) return { error: 'SETTINGS_CHANGED' };
      const entry = await runtime.execute(
        'INSERT INTO web_bonus_wheel_settings(normal_pf,mega_pf,actor_id,created_ms) VALUES (?,?,?,?)',
        [JSON.stringify(normal), JSON.stringify(mega), actor, now()],
      );
      const result = { version: String(entry.lastInsertRowid), normal, mega };
      await logFinance({ type: 'web_bonus_settings', actorUserId: actor, action: 'Настройки бонусных колёс',
        entityType: 'web_bonus_settings', entityId: result.version, payload: { previous, current: result } });
      return result;
    });
  }

  function status(spin, previous, at, settings) {
    // Receipts issued before the ten-second cooldown have no deadline.
    const availableIn = Math.max(0, Math.min(interval, (previous?.cooldownUntilMs ?? at) - at));
    const nextIsMega = (spin + 1n) % megaEvery === 0n;
    return { spin: String(spin), progress: Number(spin % megaEvery), megaEvery: Number(megaEvery),
      availableIn: Math.ceil(availableIn / 1000), intervalSeconds: interval / 1000,
      version: settings.version, sectors: nextIsMega ? settings.mega : settings.normal, nextIsMega };

  }

  async function getWebBonus(id) {
    return runtime.transaction(async () => {
      const state = await readState(id);
      if (!state) return null;
      const spin = BigInt(state.web_bonus_spins ?? 0);
      return status(spin, await receipt(id, spin), now(), await getWebWheelSettings());
    });
  }

  async function claimWebBonus(id, expected, version) {
    return runTransaction(async connection => {
      const state = await readState(id, true);
      if (!state) return null;
      const at = now();
      const spin = BigInt(state.web_bonus_spins ?? 0);
      const settings = await getWebWheelSettings();
      const current = status(spin, await receipt(id, spin), at, settings);
      if (expected < spin) {
        const prior = await receipt(id, expected + 1n);
        if (prior) return { ...current, ...prior, replayed: true };
      }
      if (expected !== spin) return { ...current, error: 'STALE' };
      if (current.availableIn) return { ...current, error: 'COOLDOWN' };
      if (version !== settings.version) return { ...current, error: 'SETTINGS_CHANGED' };

      const next = spin + 1n;
      const operationKey = key(id, next);
      const isMega = next % megaEvery === 0n;
      const sector = Math.floor(random() * 8);
      const resultSectors = current.sectors;
      const prize = BigInt(resultSectors[sector]);
      const card = await runtime.one('SELECT account_level FROM player_cards WHERE player_id=? FOR UPDATE', [id]);
      const wallet = { playerId: id, asset: 'PF', bucket: 'main' };
      const before = await lockWallet(connection, wallet);
      const { newBalance, applied } = calculateAdjustment(before, prize, mainLimit(card.account_level));
      const result = { amount: applied, isMega, claimedAt: at, cooldownUntilMs: at + interval, sector, resultSectors,
        resultVersion: settings.version, nominal: String(prize) };
      await saveWallet(connection, wallet, BigInt(newBalance), BigInt(applied), operationKey, 'web_bonus');
      await runtime.execute(
        'INSERT INTO wallet_operations(operation_key,request_hash,result_json) VALUES (?,SHA2(?,256),?)',
        [operationKey, operationKey, JSON.stringify(result)],
      );
      await runtime.execute('UPDATE player_bonus_state SET web_bonus_spins=? WHERE player_id=?', [String(next), id]);
      await logFinance({ type: 'web_bonus', actorUserId: id, amount: applied, currency: 'PF', operationKey,
        action: 'Бонус Mini App', success: 1, payload: { isMega, sector, version: settings.version, nominal: String(prize) } });
      return { ...status(next, result, at, settings), ...result };
    });
  }
  return { getWebBonus, claimWebBonus, getWebWheelSettings, saveWebWheelSettings };
}

module.exports = { createWebBonus };
