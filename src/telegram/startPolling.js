'use strict';

const { setTimeout: sleep } = require('node:timers/promises');
const networkErrors = new Set([
  'ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE',
  'EAI_AGAIN', 'ENOTFOUND', 'ENETUNREACH', 'EHOSTUNREACH', 'ABORT_ERR',
]);

function telegramErrorCode(error) {
  const code = error?.response?.error_code ?? error?.code ?? error?.cause?.code;
  if (Number.isInteger(code)) return code;
  if (networkErrors.has(code)) return code;
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 'ETIMEDOUT';
  if (error?.name === 'FetchError' && ['system', 'request-timeout'].includes(error.type)) return 'NETWORK';
  return 'TELEGRAM_ERROR';
}

async function startPolling(bot, { onConnected, warn = console.warn, wait = sleep } = {}) {
  const backoff = [3000, 7000, 15000, 30000];
  let failures = 0;
  let connected = false;
  for (;;) {
    try {
      bot.botInfo ??= await bot.telegram.callApi('getMe', {}, { signal: AbortSignal.timeout(12000) });
      if (!connected) {
        connected = true;
        onConnected?.();
      }
      return await bot.launch();
    } catch (error) {
      const code = telegramErrorCode(error);
      if (!(networkErrors.has(code) || code === 'NETWORK' || code === 429 || (code >= 500 && code <= 599))) {
        throw Object.assign(new Error('Telegram polling failed'), { code });
      }
      const delay = Math.max(backoff[Math.min(failures++, backoff.length - 1)],
        code === 429 ? (Number(error.parameters?.retry_after) || 0) * 1000 : 0);
      warn('[BOT] Telegram retry', code, delay);
      await wait(delay);
    }
  }
}

module.exports = { startPolling, telegramErrorCode };
