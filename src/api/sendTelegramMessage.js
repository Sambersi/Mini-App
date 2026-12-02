'use strict';

async function sendTelegramMessage(botToken, chatId, text, extra = {}) {
  const response = await fetch('https://api.telegram.org/bot' + botToken + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, ...extra }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok || !(await response.json()).ok) throw new Error('TELEGRAM_SEND_FAILED');
}

module.exports = { sendTelegramMessage };
