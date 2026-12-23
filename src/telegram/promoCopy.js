'use strict';
const {icon, escape} = require('./playerCopy');

const templates = [
  ['diamond','💎 PREMIUM','PREMIUM'],
  ['gold','❤️ GOLD','GOLD'],
  ['platinum','🥈 PLATINUM','PLATINUM'],
  ['tester','🧪 BETO-TESTER','BETO-TESTER'],
  ['adminCrown','👑 Администратор','Администратор'],
  ['countdown','⏳ Временный']
].map(([key,name,status])=>({key,name,status,timed:!status}));

function link(key, title, url) {
  const target = /^https:\/\/[^\s"<>]+$/i.test(url || '') ? ` — <a href="${escape(url)}">ТЫК</a>` : '';
  return `${icon(key)} <b>${title}</b>${target}`;
}
function promoText(template, deadline, env=process.env) {
  if (template.timed && !deadline) throw new Error('Для временного промокода нужен срок действия');
  const title = template.timed ? 'Временный промокод! Доступен до '+escape(deadline)
    : 'Промокод для пользователей со статусом '+template.status+'!';
  return [
    `${icon(template.key)} <b>${title}</b>`, '', '{promo_link}', '',
    link('miniApp','Наше ИГРОВОЕ приложение',/^https:\/\//.test(env.MINI_APP_URL || '') ? env.MINI_APP_URL
      : (/^\w+$/.test(env.BOT_USERNAME || '') ? `https://t.me/${env.BOT_USERNAME}?startapp` : null)),
    link('doubleChat','Играть в DOUBLE PLUS',env.DOUBLE_PLUS_URL),
    link('info','Навигация по боту','https://t.me/FBot42/819')
  ].join('\n');
}
const channelText = html => html.replace(/<tg-emoji emoji-id="\d+">([^<]+)<\/tg-emoji>/g,'$1');
module.exports = {templates, promoText, channelText};
