'use strict';

const axios = require('axios');
const { ASSETS, MAX_MARKET_AGE_MS, parseUnits, formatUnits } = require('../src/services/cryptoTrading');

const marketUrl = 'https://api.kucoin.com/api/v1/market/allTickers';
const cacheMs = 10_000;

function readMarket(response, now) {
  const { code, data } = response;
  const observedAt = Number(data?.time);
  if (code !== '200000' || !Array.isArray(data?.ticker) || !Number.isSafeInteger(observedAt) ||
      observedAt > now + 5000 || now - observedAt >= MAX_MARKET_AGE_MS) {
    throw new Error('Market data unavailable');
  }
  const prices = {};
  for (const asset of ASSETS) {
    const row = data.ticker.find(ticker => ticker.symbol === asset + '-USDT');
    const last = parseUnits(row?.last);
    const bid = parseUnits(row?.buy);
    const ask = parseUnits(row?.sell);
    if (bid > ask) throw new Error('Invalid market spread');
    prices[asset] = { last: String(last), bid: row.buy, ask: row.sell };
  }
  return { observedAt, prices };
}

function createMarketReader({ fetchMarket, now = Date.now }) {
  let cached;
  let inFlight;
  let lastAttempt = -Infinity;
  return async function getCryptoCourses() {
    const time = now();
    if (cached && time - lastAttempt < cacheMs && time - cached.observedAt < MAX_MARKET_AGE_MS) return cached;
    inFlight ??= Promise.resolve().then(async () => {
      lastAttempt = now();
      cached = readMarket(await fetchMarket(), now());
      return cached;
    }).finally(() => { inFlight = undefined; });
    return inFlight;
  };
}

const getCryptoCourses = createMarketReader({
  fetchMarket: async () => (await axios.get(marketUrl, { timeout: 6000, maxContentLength: 3_000_000 })).data,
});

function formatCourses({ observedAt, prices }) {
  const labels = { BTC: '₿ Bitcoin (BTC)', ETH: 'Ξ Ethereum (ETH)', GRAM: '💎 Gram (TON)' };
  const lines = ASSETS.map(asset => labels[asset] + ' — ' + formatUnits(prices[asset].last) + ' PF');
  const time = new Date(observedAt).toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow' });
  return ['🪙 Курсы криптовалют', '', ...lines, '', 'KuCoin · ' + time + ' МСК'].join('\n');
}

async function handleCryptoCourses(ctx) {
  let message;
  try {
    message = formatCourses(await getCryptoCourses());
  } catch {
    return ctx.reply('❌ Не удалось загрузить актуальные курсы. Попробуйте позже.');
  }
  return ctx.reply(message);
}

module.exports = { getCryptoCourses, handleCryptoCourses, formatCourses, createMarketReader };
