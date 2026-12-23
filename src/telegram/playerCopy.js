'use strict';
const icons = require('./customEmoji.json');
const {formatPlayerLink} = require('../../utils/userLink');

function icon(key) {
  const {id, fallback} = icons[key];
  return `<tg-emoji emoji-id="${id}">${fallback}</tg-emoji>`;
}
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const number = value => {
  if (value == null) return '0';
  if (/^-?\d+$/.test(String(value))) return BigInt(value).toLocaleString('ru-RU');
  return escape(value.toLocaleString('ru-RU'));
};

function profile({user, statuses, prefix, referrals, registrationDate, age, banInfo}) {
  const field = (key, label, value, unit) =>
    `${icon(key)} <b>${label}:</b> ${number(value)} <b>${unit}</b>`;
  return [
    `${icon('player')} <b>Ник:</b> ${formatPlayerLink(user.id,user.username,true)}`,
    `${icon('phone')} <code>${escape(user.numeric_id ?? 'Не найден')}</code>`,
    ...(prefix ? [escape(prefix)] : []), '',
    statuses.length ? `${icon('status')} <b>Статус:</b> ${escape(statuses.join(' + '))}` : '🪪 Player', '',
    field('wallet','Баланс',user.balance,'PF'),
    field('card','На карте',user.card_balance,'PF'),
    field('df','Баланс DF',user.df_balance,'DF'), '',
    field('tickets','Tickets',user.tickets,'шт'),
    field('candy','Конфет',user.candy,'шт'),
    field('shares','Акции NPF',user.npf_shares,'шт'), '',
    `${icon('containers')} <b>Контейнеры:</b>`,
    '  '+field('classicContainer','CLASSIC',user.container_type_1,'шт'),
    '  '+field('premiumContainer','PREMIUM',user.container_type_2,'шт'),
    '  '+field('gold','GOLD',user.container_type_3,'шт'), '',
    `${icon('referrals')} <b>Кол-во рефералов:</b> ${number(referrals)}`,
    '<i>________________________</i>',
    `<i>${icon('stats')}</i> <b>Статистика игры в DOUBLE PLUS:</b>`,
    '  '+field('win','Выиграно раундов',user.round_wins,'раз'),
    '  '+field('loss','Проиграно раундов',user.round_losses,'раз'), '',
    `${icon('timer')} <b>Дата регистрации:</b> ${escape(registrationDate)}`,
    `${icon('calendar')} <b>Возраст аккаунта:</b> ${escape(age)}`,
    banInfo || ''
  ].join('\n').trim();
}

function adminCredit(amount, balance) {
  return `<b>${icon('balanceCredit')} Пополнение баланса!</b>

${icon('incoming')} Ваш баланс пополнил <b>администратор</b> на ${number(amount)} PF.
${icon('wallet')} <b>Ваш текущий баланс:</b> ${number(balance)} PF.`;
}

function transfer(result, sender) {
  return `<b>${icon('transfer')} Новый перевод на карту!</b>

${icon('incoming')} <b>Вам перевели ${number(result.amount)} PF.</b> Отправитель — ${sender}.
${icon('card')} <b>Ваш текущий баланс карты:</b> ${number(result.toBalance)} PF.

${icon('silence')} Нажмите кнопку ниже, если не хотите получать уведомления.`;
}

function movement(kind, result, privateChat) {
  const topup = kind === 'topup';
  const amount = number(result.amount);
  const title = topup ? `Вы успешно пополнили карту на <b>${amount} PF.</b>`
    : `Вы успешно сняли <b>${amount} PF</b> с карты.`;
  const lines = [`${icon('success')} ${title}`];
  if (privateChat && result.fromBalance != null && result.toBalance != null) {
    lines.push('',
      `${icon('card')} Баланс карты: <b>${number(topup ? result.toBalance : result.fromBalance)} PF</b> (${topup ? '+' : '−'}${amount})`,
      `${icon('wallet')} Основной баланс: <b>${number(topup ? result.fromBalance : result.toBalance)} PF</b> (${topup ? '−' : '+'}${amount})`);
  }
  if (result.limited) lines.push('', `${icon('attention')} Из-за лимита ${topup ? 'зачислена' : 'снята'} <b>максимально</b> возможная сумма.`);
  return lines.join('\n');
}
function instructions(card, main) {
  const topup = main !== undefined;
  const balances = topup
    ? `${icon('wallet')} Ваш текущий баланс:\n• Основной баланс: <b>${number(main)} PF</b>\n• Баланс карты: <b>${number(card)} PF</b>`
    : `${icon('card')} Ваш текущий баланс карты: <b>${number(card)} PF</b>`;
  return `${icon('info')} <b>Как использовать команду:</b>
Введите сумму для ${topup ? 'пополнения карты' : 'снятия с карты'}:
<code>${topup ? 'пополнить' : 'снять'} [сумма]</code>

${balances}`;
}
module.exports = {icon, escape, profile, adminCredit, transfer, movement, instructions};
