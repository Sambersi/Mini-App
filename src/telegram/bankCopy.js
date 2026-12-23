'use strict';
const {icon, button, escape} = require('./messageCopy');

function finance(level, access) {
  const services = [
    ['card','Карта','card','finance_open_card'],
    ['bank','Банк','bank','finance_open_bank'],
    ['rate','Крипта','crypto','finance_open_crypto'],
    ['market','Рынок скинов','skinMarket','finance_open_skin_market']
  ];
  const text = [
    `${icon('bank')} Добро пожаловать в <b>NPF BANK!</b>`,
    `${icon('level')} Ваш уровень: <b>${level}</b>`, '',
    `${icon('services')} <b>Наши услуги:</b>`, '',
    ...services.map(([key,title,field])=>`${icon(key)} ${title.toUpperCase()} — с ${access[field]} уровня`)
  ].join('\n');
  return {text, rows:services.map(([key,title,,action])=>[button(key,title,action)])};
}
function card(name, number, level, skin) {
  return `${icon('cardDetails')} <b>Данные вашей карты:</b>

${icon('holder')} Имя владельца: ${escape(name)}
${icon('card')} Номер карты: <code>${escape(number)}</code>
${icon('level')} Уровень карты: ${escape(level)}
${icon('skin')} Скин: ${escape(skin || 'Стандартный')}`;
}
const cardRows = () => [
  [button('manageCards','Операции','manage_card'),button('info','Инфо','card_info')],
  [button('skin','Мои скины','my_skins'),button('skinShop','Скин шоп','skin_shop')],
  [button('finance','Меню финансов','finance_menu'),button('loss','Закрыть','close_card_menu')]
];
const commands = () => `${icon('commands')} <b>Список команд управления картой:</b>

${icon('bullet')} <code>пополнить [сумма]</code> — пополнить баланс карты
${icon('bullet')} <code>снять [сумма]</code> — снять деньги с карты
${icon('bullet')} <code>передать</code> или <code>перевод [ID или номер карты] [сумма]</code> — перевести деньги другому игроку. Можно ответить на его сообщение командой с суммой.`;

function levelText({level,balance,reward,cost}) {
  const next = cost == null ? `${icon('success')} Максимальный уровень достигнут.`
    : `${icon('bullet')} Следующий уровень: <b>${level+1}</b>

${icon('reward')} Награда за уровень: <b>${escape(reward)}</b>
${icon('cost')} Стоимость повышения: <b>${cost} PF</b>`;
  return `${icon('upgrade')} <b>Прокачка уровня карты</b>
Уровень карты и аккаунта общий.

${icon('bullet')} Ваш текущий уровень: <b>${level}</b>
${next}
${icon('wallet')} Баланс: <b>${balance} PF</b>`;
}

function skinLine(skin, price, stock) {
  const variants = {ORDINARY:'ordinary',EPIC:'epic',LEGENDARY:'legendary'};
  const key = variants[skin.rarity];
  const rarity = key ? icon(key+'First')+' '+escape(skin.rarity)+' '+icon(key+'Second') : escape(skin.rarity);
  return `${icon('bullet')} <b>${escape(skin.name)}</b> — ${escape(price)} ${escape(skin.currency_type)} [${stock.stock}/${stock.max_stock} шт.]
${rarity}`;
}
function shop(lines,page,total) {
  return `${icon('shop')} <b>Магазин скинов</b>

<b>Доступные скины для покупки:</b>

${lines.join('\n\n')}

${icon('shopPage')} Страница ${page}/${total}

${icon('navigation')} Используйте кнопки ниже для навигации:`;
}
module.exports = {finance, card, cardRows, commands, levelText, skinLine, shop};
