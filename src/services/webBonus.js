'use strict';

const { calculateAdjustment } = require('./balanceAdjustment');
const { mainLimit } = require('./financePolicy');
const { lockWallet, saveWallet } = require('../repositories/wallets');

const interval = 2 * 60 * 60 * 1000;
const megaEvery = 6n;

function createWebBonus(runtime, { runTransaction, logFinance, now = Date.now, random = Math.random }) {
  const key = (id, spin) => 'web_bonus:' + id + ':' + spin;
  const readState = (id, lock = false) => runtime.one(
    'SELECT b.web_bonus_spins FROM player_bonus_state b JOIN players p ON p.telegram_id=b.player_id ' +
    'WHERE b.player_id=? AND p.archived_at_ms IS NULL AND p.registered=1' + (lock ? ' FOR UPDATE' : ''), [id],
  );
  async function receipt(id, spin) {
    const row = await runtime.one('SELECT result_json FROM wallet_operations WHERE operation_key=?', [key(id, spin)]);
    return row?.result_json ? JSON.parse(row.result_json) : null;
  }
  function status(spin, previous, at) {
    const availableIn = previous ? Math.max(0, Math.min(interval, previous.claimedAt + interval - at)) : 0;
    return { spin: String(spin), progress: Number(spin % megaEvery), megaEvery: Number(megaEvery), availableIn: Math.ceil(availableIn / 1000) };
  }

  async function getWebBonus(id) {
    return runtime.transaction(async () => {
      const state = await readState(id);
      if (!state) return null;
      const spin = BigInt(state.web_bonus_spins ?? 0);
      return status(spin, await receipt(id, spin), now());
    });
  }

  async function claimWebBonus(id, expected) {
    return runTransaction(async connection => {
      const state = await readState(id, true);
      if (!state) return null;
      const at = now();
      const spin = BigInt(state.web_bonus_spins ?? 0);
      const current = status(spin, await receipt(id, spin), at);
      if (expected < spin) {
        const prior = await receipt(id, expected + 1n);
        if (prior) return { ...current, amount: prior.amount, isMega: prior.isMega, replayed: true };
      }
      if (expected !== spin) return { ...current, error: 'STALE' };
      if (current.availableIn) return { ...current, error: 'COOLDOWN' };

      const next = spin + 1n;
      const operationKey = key(id, next);
      const isMega = next % megaEvery === 0n;
      const prize = BigInt(1000 + Math.floor(random() * 4001)) * (isMega ? 2n : 1n);
      const card = await runtime.one('SELECT account_level FROM player_cards WHERE player_id=? FOR UPDATE', [id]);
      const wallet = { playerId: id, asset: 'PF', bucket: 'main' };
      const before = await lockWallet(connection, wallet);
      const { newBalance, applied } = calculateAdjustment(before, prize, mainLimit(card.account_level));
      const result = { amount: applied, isMega, claimedAt: at };
      await saveWallet(connection, wallet, BigInt(newBalance), BigInt(applied), operationKey, 'web_bonus');
      await runtime.execute(
        'INSERT INTO wallet_operations(operation_key,request_hash,result_json) VALUES (?,SHA2(?,256),?)',
        [operationKey, operationKey, JSON.stringify(result)],
      );
      await runtime.execute('UPDATE player_bonus_state SET web_bonus_spins=? WHERE player_id=?', [String(next), id]);
      await logFinance({ type: 'web_bonus', actorUserId: id, amount: applied, currency: 'PF', operationKey,
        action: 'Бонус Mini App', success: 1, payload: { isMega } });
      return { ...status(next, result, at), amount: applied, isMega };
    });
  }
  return { getWebBonus, claimWebBonus };
}

module.exports = { createWebBonus };
