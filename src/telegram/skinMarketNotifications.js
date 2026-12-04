'use strict';

function createSkinMarketNotifications({db, telegram, miniAppUrl, backup, pause = ms => new Promise(resolve => setTimeout(resolve, ms))}) {
  let running = false;
  let lastBackup = 0;
  return async function processSkinMarketNotifications() {
    if (running) return;
    running = true;
    try {
      if (backup && Date.now() - lastBackup > 3600000) {
        try {await backup(); lastBackup = Date.now();}
        catch (error) {console.error('[SKIN_MEDIA_BACKUP]', error.code || 'FAILED');}
      }
      await db.runSkinMarketCleanup();
      for (let count = 0; count < 20; count++) {
        const entry = await db.claimSkinMarketNotification();
        if (!entry) break;
        let timer;
        try {
          let options;
          try {
            const url = new URL(miniAppUrl); url.pathname = '/v2/pages/market/'; url.search = '?account=1';
            options = {reply_markup: {inline_keyboard: [[{text: 'Открыть рынок', web_app: {url: url.href}}]]}};
          } catch {}
          const text = entry.kind === 'appeal' ? 'По обращению №' + entry.appeal_id + ' принято решение. Оно доступно в разделе «Мои» рынка.' : 'Сделка №' + entry.trade_id + ' на рынке скинов завершена. Результат доступен в разделе «Мои».';
          const result = await Promise.race([telegram.sendMessage(entry.player_id, text, options), new Promise((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error('Notification timeout'), {code: 'NOTIFICATION_TIMEOUT'})), 15000); timer.unref?.();
          })]);
          if (!result?.message_id) throw new Error('NOTIFICATION_UNKNOWN');
          await db.finishSkinMarketNotification(entry.id, entry.token, 'sent');
        } catch (error) {
          const code = Number(error.response?.error_code);
          await db.finishSkinMarketNotification(entry.id, entry.token, code === 429 ? 'pending' : code >= 400 && code < 500 ? 'failed' : 'unknown', code === 429 ? Number(error.response?.parameters?.retry_after) || 3 : 0);
        } finally {clearTimeout(timer);}
        await pause(1100);
      }
    } finally {running = false;}
  };
}
module.exports = {createSkinMarketNotifications};
