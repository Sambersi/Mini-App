'use strict';

const { createHash } = require('node:crypto');
const { lockWallet, saveWallet } = require('../repositories/wallets');
const { lockControls, getBan } = require('../repositories/financeControls');
const { isBanned, mainLimit } = require('./financePolicy');

const CRYPTO_LEVEL = 10;
const ASSETS = Object.freeze(['BTC', 'ETH', 'GRAM']);
const SCALE = 100_000_000n;
const MAX = 9_223_372_036_854_775_807n;
const QUOTE_TTL_MS = 20_000;
const MAX_MARKET_AGE_MS = 60_000;

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

function parseUnits(text) {
  const match = /^(\d{1,11})(?:[.,](\d{1,8}))?$/.exec(String(text).trim());
  if (!match) fail('CRYPTO_AMOUNT');
  const units = BigInt(match[1]) * SCALE + BigInt((match[2] || '').padEnd(8, '0'));
  if (units === 0n || units > MAX) fail('CRYPTO_AMOUNT');
  return units;
}

function formatUnits(input) {
  const units = BigInt(input);
  const fraction = String(units % SCALE).padStart(8, '0').replace(/0+$/, '');
  return (units / SCALE).toLocaleString('ru-RU') + (fraction ? ',' + fraction : '');
}

function prepareQuote({ asset, side, amount, price, observedAt, now }) {
  if (!ASSETS.includes(asset) || !['buy', 'sell'].includes(side)) fail('CRYPTO_ASSET');
  if (!Number.isSafeInteger(observedAt) || observedAt > now + 5000 || now - observedAt >= MAX_MARKET_AGE_MS) fail('CRYPTO_STALE');
  const quantity = parseUnits(amount);
  const priceUnits = parseUnits(price);
  const product = quantity * priceUnits;
  const divisor = SCALE * SCALE;
  const pf = (product + (side === 'buy' ? divisor - 1n : 0n)) / divisor;
  if (product < divisor || pf > MAX) fail('CRYPTO_AMOUNT');
  return { asset, side, units: String(quantity), price: String(priceUnits), pf: String(pf),
    observedAt, expiresAt: Math.min(now + QUOTE_TTL_MS, observedAt + MAX_MARKET_AGE_MS) };
}

function createCryptoTrading(runtime, { runTransaction, now = Date.now }) {
  function keyFor(playerId, quoteId) {
    if (!/^\d{1,32}$/.test(playerId) || !/^\d{1,16}$/.test(quoteId)) fail('CRYPTO_QUOTE');
    return `crypto:${playerId}:${quoteId}`;
  }

  async function createCryptoQuote({ playerId, quoteId, ...input }) {
    const key = keyFor(playerId, quoteId);
    const quote = prepareQuote({ ...input, now: now() });
    const hash = createHash('sha256').update(JSON.stringify([quote.asset, quote.side, quote.units])).digest('hex');
    return runTransaction(async () => {
      await runtime.execute(
        'INSERT INTO wallet_operations(operation_key,request_hash,result_json) VALUES (?,?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)',
        [key, hash, JSON.stringify({ quote })]);
      const saved = await runtime.one('SELECT request_hash,result_json FROM wallet_operations WHERE operation_key=? FOR UPDATE', [key]);
      if (saved.request_hash !== hash) fail('OPERATION_KEY_CONFLICT');
      return JSON.parse(saved.result_json).quote;
    });
  }

  async function executeCryptoTrade({ playerId, quoteId }) {
    const key = keyFor(playerId, quoteId);
    return runTransaction(async connection => {
      const receipt = await runtime.one('SELECT result_json FROM wallet_operations WHERE operation_key=? FOR UPDATE', [key]);
      if (!receipt) fail('CRYPTO_QUOTE');
      const { quote, result } = JSON.parse(receipt.result_json);
      if (result) return { ...result, replayed: true };
      const player = await runtime.one('SELECT registered,archived_at_ms FROM players WHERE telegram_id=? FOR UPDATE', [playerId]);
      if (!player?.registered || player.archived_at_ms != null) fail('PLAYER_MISSING');
      const card = (await lockControls(connection, [playerId])).get(playerId);
      if (Number(card.account_level) < CRYPTO_LEVEL) fail('CRYPTO_LEVEL');
      if (card.account_blocked || isBanned(await getBan(connection, playerId), now() / 1000)) fail('CRYPTO_BLOCKED');
      if (now() >= quote.expiresAt) fail('CRYPTO_STALE');
      const pfWallet = { playerId, asset: 'PF', bucket: 'main' };
      const cryptoWallet = { playerId, asset: quote.asset, bucket: 'main' };
      await runtime.execute(
        "INSERT INTO wallets(player_id,asset,bucket,balance) VALUES (?,?,'main',0) ON DUPLICATE KEY UPDATE balance=balance",
        [playerId, quote.asset]);
      const pf = await lockWallet(connection, pfWallet);
      const owned = await lockWallet(connection, cryptoWallet);
      const buy = quote.side === 'buy';
      const pfDelta = BigInt(quote.pf) * (buy ? -1n : 1n);
      const assetDelta = BigInt(quote.units) * (buy ? 1n : -1n);
      if (pf + pfDelta < 0n) fail('INSUFFICIENT_FUNDS');
      if (owned + assetDelta < 0n) fail('CRYPTO_INSUFFICIENT');
      if (!buy && pf + pfDelta > mainLimit(Number(card.account_level))) fail('DESTINATION_LIMIT');
      if (owned + assetDelta > MAX) fail('CRYPTO_AMOUNT');
      if (now() >= quote.expiresAt) fail('CRYPTO_STALE');

      const type = buy ? 'crypto_buy' : 'crypto_sell';
      await saveWallet(connection, pfWallet, pf + pfDelta, pfDelta, key + ':pf', type);
      await saveWallet(connection, cryptoWallet, owned + assetDelta, assetDelta, key + ':asset', type);
      const settled = { ...quote, pfBalance: String(pf + pfDelta), assetBalance: String(owned + assetDelta) };
      await runtime.execute(
        'INSERT INTO finance_log(ts,type,actor_user_id,amount,currency,action,payload,success,operation_key,entity_type,entity_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [now(), type, playerId, quote.pf, 'PF', type, JSON.stringify(settled), 1, key, 'crypto_trade', quoteId]);
      await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?',
        [JSON.stringify({ quote, result: settled }), key]);
      return { ...settled, replayed: false };
    });
  }

  async function getCryptoBalances(playerId) {
    const rows = await runtime.many(
      "SELECT asset,balance FROM wallets WHERE player_id=? AND bucket='main' AND asset IN ('BTC','ETH','GRAM')", [playerId]);
    return Object.fromEntries(rows.map(row => [row.asset, String(row.balance)]));
  }
  return { createCryptoQuote, executeCryptoTrade, getCryptoBalances };
}

module.exports = { createCryptoTrading, prepareQuote, parseUnits, formatUnits, CRYPTO_LEVEL, ASSETS, MAX_MARKET_AGE_MS };
