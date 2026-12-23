'use strict';
const icons = require('./customEmoji.json');
const {icon} = require('./playerCopy');

const sections = [
  ['important','Важные'], ['games','Игровые'], ['bank','Финансовые команды'],
  ['referrals','Реферальная система'], ['containers','Для работы с контейнерами'],
  ['prefixes','Для работы с префиксами'], ['groups','Только в беседах']
];
const bodies = [
  `• <code>/start</code> — Регистрация в боте
• <code>/help</code> / <code>помощь</code> — Вывод списка команд
• <code>ник</code> — Информация о смене ника
• <code>конкурс</code> — Информация о реферальном конкурсе
• <code>донат</code> — Открывает меню доната или показывает информацию о донате
• <code>репорт</code> [текст] — Задать вопрос/отправить жалобу
• <code>уведы выкл</code> — Отключает уведомления о пополнениях и списаниях баланса.
• <code>уведы вкл</code> — Включает уведомления о пополнениях и списаниях баланса.
• <code>Анонимность</code> — Скрывает/раскрывает гиперссылку на игрока в топе
• <code>Сотрудничество</code> — Для владельцев каналов
• <code>Аукцион</code> — информация об аукционе`,
  `• <code>профиль</code> — Посмотреть свой профиль
• <code>баланс</code> — Проверить текущий баланс
• <code>бонус</code> — Получить ежедневный бонус
• <code>промо</code> [название промокода] — Ввести промокод
• <code>топ</code> / <code>рейтинг</code> / <code>форбс</code> — Топ игроков по балансу PF
• <code>скины</code> — Открывает магазин скинов или показывает доступные скины
• <code>казино</code> [ставка] — Сыграть в автомат
• <code>дабл</code> — Открыть описание DOUBLE PLUS и DICE и ссылку на игровой чат`,
  `• <code>банк</code> — Информация о банке
• <code>карта</code> — Создать или просмотреть свою банковскую карту
• <code>пополнить</code> [сумма] — Пополнить баланс карты
• <code>снять</code> [сумма] — Снять деньги с банковской карты
• <code>перевод</code> / <code>передать</code> [ID игрока]/ответ на сообщение [сумма] — Перевести PF другому пользователю`,
  `• <code>реф</code> — Получить реферальную ссылку
• <code>рефы</code> — Посмотреть список своих рефералов
• <code>топ_рефералов</code> — Увидеть топ по количеству рефералов`,
  `• <code>контейнеры</code> — Показать количество доступных контейнеров
• <code>контейнер открыть</code> [номер] [количество при наличии нужного статуса] — Открыть контейнер и получить случайный приз
• <code>контейнер купить</code> [номер] [количество] — Купить контейнер`,
  `• <code>мои префиксы</code> — Показывает список доступных пользователю префиксов
• <code>установить префикс</code> [ID префикса] — Устанавливает активный префикс из доступных`,
  `<b>🕹 Для DOUBLE PLUS:</b>
• <code>2</code>/<code>3</code>/<code>5</code>/<code>игра</code> [ставка] — Совершение ставки на один из доступных множителей
• <code>активировать дабл</code> — Активировать режим Double (если у вас достаточно PF)
• <code>банк</code> — Просмотреть текущие ставки в Double

<b>🎲 Для DICE:</b>
• <code>дайс</code> [ставка] — Сделать ставку в DICE (например: "дайс 100")
• <code>активировать дайс</code> — Активировать режим Dice (если у вас достаточно PF)
• <code>банк</code> — Просмотреть текущие ставки в DICE`,
];

function helpPage(page, prefix = '') {
  if (!Number.isInteger(page) || page < 0 || page > sections.length) throw RangeError('help page');
  const buttons = [];
  if (page) buttons.push({text:'Назад', icon_custom_emoji_id:icons.previous.id, callback_data:'help_page_'+(page-1)});
  if (page < sections.length) buttons.push({text:'Вперёд', icon_custom_emoji_id:icons.next.id, callback_data:'help_page_'+(page+1)});
  const reply_markup = {inline_keyboard:[buttons]};
  if (!page) {
    const rows = sections.map(([key,title],i)=>`${icon(key)} <b>${title}</b> — стр. ${i+1}`);
    const html = `${prefix}<h3>${icon('help')} <b>Вы открыли меню помощи!</b></h3><hr><p>${icon('contents')} <b>Содержание:</b><br><br>${rows.join('<br>')}</p>`;
    return {rich_message:{html},reply_markup};
  }
  const [key,title] = sections[page-1];
  const text = `${icon(key)} <b>${title}:</b>\n\n${bodies[page-1]}\n\n${icon('page')} Страница ${page}/${sections.length}`;
  return {text,parse_mode:'HTML',reply_markup};
}
module.exports = {helpPage};
