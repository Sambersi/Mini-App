'use strict';
const fs = require('node:fs');
const path = require('node:path');

function collect(message) {
  const ids = [];
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'custom_emoji') {
      const id = value.custom_emoji_id;
      ids.push(typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id) ? id : null);
      return;
    }
    Object.values(value).forEach(visit);
  }
  visit(message.rich_message ?? message.entities ?? message.caption_entities);
  return {date:message.forward_origin?.date ?? message.forward_date ?? null, ids};
}

function createEmojiImport({
  owner = process.env.MAIN_ADMIN,
  file = path.resolve(__dirname, '../../data/telegram-emoji.json'),
  now = Date.now
} = {}) {
  let until = 0;
  let rows = [];
  return (ctx, next) => {
    const m = ctx.message;
    if (!owner || !m || ctx.chat?.type !== 'private' || String(ctx.from?.id) !== owner) return next();
    const forwarded = m.forward_origin || m.forward_date || m.forward_from || m.forward_sender_name;
    if (!forwarded && m.text === '/emoji_import') {
      until = now() + 30 * 60 * 1000;
      rows = [];
      return ctx.reply('Перешлите оригиналы в течение 30 минут. Затем отправьте /emoji_done. Для отмены — /emoji_cancel.');
    }
    if (!until) return next();
    if (now() >= until || (!forwarded && m.text === '/emoji_cancel')) {
      until = 0;
      rows = [];
      if (!forwarded && !['/emoji_cancel','/emoji_done'].includes(m.text)) return next();
      return ctx.reply('Сбор завершён без сохранения.');
    }
    if (!forwarded && m.text === '/emoji_done') {
      const ids = rows.flatMap(r => r.ids).filter(Boolean);
      if (!ids.length) return ctx.reply('ID пока нет. Перешлите оригиналы или отмените через /emoji_cancel.');
      try {
        fs.mkdirSync(path.dirname(file), {recursive:true});
        fs.writeFileSync(file + '.tmp', JSON.stringify(rows), {mode:0o600});
        fs.renameSync(file + '.tmp', file);
      } catch {
        return ctx.reply('Не удалось сохранить. Повторите /emoji_done.');
      }
      const count = rows.length;
      until = 0;
      rows = [];
      return ctx.reply(`Сохранено сообщений — ${count}. Эмодзи — ${ids.length}, уникальных — ${new Set(ids).size}.`);
    }
    if (!forwarded) return next();
    if (rows.length < 500) rows.push(collect(m));
  };
}
module.exports = {createEmojiImport, collect};
