'use strict';

async function sendWithRateLimitRetry(send, {isActive, pause, onRetry}) {
  for (;;) {
    if (!await isActive()) return {cancelled: true};
    try { return {message: await send()}; }
    catch (error) {
      if (Number(error.response?.error_code) !== 429) throw error;
      const seconds = Number(error.response?.parameters?.retry_after);
      let remaining = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : 3000;
      await onRetry();
      while (remaining > 0) {
        if (!await isActive()) return {cancelled: true};
        const delay = Math.min(remaining, 1000);
        await pause(delay);
        remaining -= delay;
      }
    }
  }
}

function isUnreachable(error) {
  const code = Number(error.response?.error_code);
  return code === 403 || (code === 400 && /chat not found|user is deactivated|chat was deleted|bot was kicked/i.test(error.response?.description || ''));
}
module.exports = {sendWithRateLimitRetry, isUnreachable};
