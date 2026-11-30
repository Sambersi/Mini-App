'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMarketReader, formatCourses } = require('../bank/cryptoCourses');
const { prepareQuote } = require('../src/services/cryptoTrading');
const { startPolling } = require('../src/telegram/startPolling');

test('market shares concurrent requests, validates freshness, and displays only three PF prices', async () => {
  let requests = 0;
  let now = 1_000_000;
  const ticker = ['BTC', 'ETH', 'GRAM', 'DOGE'].map(asset => ({
    symbol: asset + '-USDT', last: '3.13', buy: '3.12', sell: '3.14',
  }));
  const reader = createMarketReader({
    now: () => now,
    fetchMarket: async () => {
      requests++;
      return { code: '200000', data: { ticker, time: 1_000_000 } };
    },
  });
  const quotes = await Promise.all(Array.from({ length: 20 }, reader));
  assert.equal(requests, 1);
  assert.deepEqual(Object.keys(quotes[0].prices), ['BTC', 'ETH', 'GRAM']);
  assert.match(formatCourses(quotes[0]), /Gram \(TON\) — 3,13 PF/);
  assert.doesNotMatch(formatCourses(quotes[0]), /USDT|DOGE/);
  now += 61_000;
  await assert.rejects(reader, /Market data unavailable/);
});

test('trade rounds without a profitable round trip at the same price', () => {
  const input = { asset: 'GRAM', amount: '1,25', price: '2', observedAt: 6000, now: 7000 };
  assert.equal(prepareQuote({ ...input, side: 'buy' }).pf, '3');
  assert.equal(prepareQuote({ ...input, side: 'sell' }).pf, '2');
  assert.throws(() => prepareQuote({ ...input, side: 'sale' }), { code: 'CRYPTO_ASSET' });
  assert.throws(() => prepareQuote({ ...input, now: 70000, side: 'sell' }), { code: 'CRYPTO_STALE' });
});

test('polling retries a network failure using a sanitized diagnostic', async () => {
  const events = [];
  let calls = 0;
  const bot = {
    telegram: { callApi: async () => {
      if (++calls === 1) throw Object.assign(new Error('fixture secret URL'), { code: 'ECONNRESET' });
      return { id: 1 };
    } },
    launch: async () => { events.push('launch'); },
  };
  await startPolling(bot, {
    onConnected: () => events.push('connected'),
    warn: (_, code) => events.push(code),
    wait: async delay => { events.push(delay); },
  });
  assert.deepEqual(events, ['ECONNRESET', 3000, 'connected', 'launch']);
  await assert.rejects(startPolling({
    botInfo: {},
    launch: async () => { throw Object.assign(new Error('fixture private information'), { code: 401 }); },
  }), { code: 401, message: 'Telegram polling failed' });
});
