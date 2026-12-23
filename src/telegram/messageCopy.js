'use strict';
const {icon, escape} = require('./playerCopy');
const icons = require('./customEmoji.json');
const benefits = require('./statusBenefits.json');
const roleIcons = new Map([
  ['Главный админ','ownerCrown'], ['Администратор','adminCrown'],
  ['Руководитель партнёрки','partnerLead'], ['Модератор','moderator'],
  ['DIAMOND','diamond'], ['PLATINUM','platinum'], ['GOLD','gold'],
  ['Партнёр','partner'], ['Beto-tester','tester'], ['Тех администратор','techAdmin']
]);

function button(key, text, callback_data) {
  return {text, callback_data, icon_custom_emoji_id:icons[key].id};
}

function statusCard(name, {removed=false, cost, sale=false, adminLink} = {}) {
  const title = removed ? 'У вас был удалён статус:' : 'Вы получили статус:';
  const lines = [
    `${icon(removed ? 'revoked' : 'statusBell')} <b>${title}</b>`,
    `${icon(roleIcons.get(name) || 'status')} <b>${escape(name)}</b>`
  ];
  if (removed) {
    lines.push(`${icon('attention')} К сожалению, вы больше не обладаете связанными с этим статусом привилегиями.`);
  } else {
    const [intro,...items] = Object.hasOwn(benefits,name) ? benefits[name] : ['Теперь у вас есть особые привилегии.'];
    const body = [`${icon('celebration')} <b>Поздравляем!</b> ${escape(intro)}`,
      ...items.map(item => '• '+escape(item))];
    if (name === 'Администратор') body.push('💬 Админ-чат — '+escape(adminLink || 'Ссылка временно недоступна'));
    if (cost != null) body.push(`Стоимость${sale ? ' по акции' : ''} — <b>${escape(cost)} DF</b>`);
    lines.push(body.join('\n'));
  }
  return lines;
}

async function sendStatus(telegram, chat_id, name, options={}) {
  const lines = statusCard(name, {...options, adminLink:process.env.ADMIN_CHAT_LINK});
  const html = lines.map(s=>'<p>'+s.replaceAll('\n','<br>')+'</p>').join('<hr>');
  try {
    return await telegram.callApi('sendRichMessage',{chat_id, rich_message:{html}});
  } catch (error) {
    if (![400,404].includes(error.response?.error_code)) throw error;
    return telegram.sendMessage(chat_id,lines.join('\n\n'),{parse_mode:'HTML'});
  }
}

const reasonLine = reason => `${icon('warning')} <b>Причина:</b> ${escape(reason || 'Не указана')}`;
const support = () => `${icon('support')} Если возникли вопросы, напишите <b>«Репорт [текст вопроса]»</b>.`;
const kick = reason => `${icon('kick')} Модератор или администратор исключил вас из чата.\n${reasonLine(reason)}`;
const ban = (reason,hours) => `${icon('ban')} <b>Вы были забанены администратором.</b>
${reasonLine(reason)}
${icon('timer')} <b>Время бана:</b> ${hours == null ? 'Навсегда' : escape(hours)+' ч.'}

${support()}`;
const unban = () => `${icon('unlock')} <b>Вы были разблокированы администратором.</b>

${icon('support')} <b>Если у вас остались вопросы по поводу блокировки, используйте «Репорт».</b>`;
const mute = (reason,time,chat) => `${icon('mute')} <b>Вы были замьючены модератором.</b>
${reasonLine(reason)}
${icon('timer')} <b>Время мута:</b> ${escape(time)}
${icon('chat')} <b>Чат:</b> ${escape(chat)}

${support()}`;
const unmute = (chat,role='модератором') => `${icon('unmute')} <b>Вы были размьючены ${role}.</b>
${icon('chat')} <b>Чат:</b> ${escape(chat)}`;

const partnerUrl = 'https://t.me/karimowczr';
const partnerPanel = () => `${icon('partner')} <b>Панель партнёра</b>

${icon('bullet')} <b>Здесь вы можете создать запрос на генерацию эксклюзивного промокода для ваших рефералов или всех игроков.</b>

${icon('actionBullet')} <b>Выберите действие:</b>`;
const partnership = () => `${icon('partner')} <b>Партнёрская программа!</b>

${icon('requirements')} <b>Есть свой Telegram-канал с раздачами валюты нашего бота? Мы готовы поддержать ваш канал, если соблюдены условия:

• В канале минимум 20 подписчиков
• Проведено минимум 2 фаста или конкурса на PF
• Нет рекламы других ботов</b>

${icon('benefits')} <b>В рамках партнёрства вы можете получить:
• Личные промокоды для аудитории вашего канала
• PF для раздач в канале
• Удвоенные реферальные награды для вас
• Эксклюзивные вещи для розыгрышей</b>

${icon('contact')} <b>Если заинтересовало, напишите в личку</b> @karimowczr`;
module.exports = {icon, escape, button, statusCard, sendStatus, kick, ban, unban, mute, unmute, partnerUrl, partnerPanel, partnership};
