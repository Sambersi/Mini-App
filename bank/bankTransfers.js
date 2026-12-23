const {createCardOperations}=require('../src/telegram/cardOperations');
const {parseAmount}=require('../src/services/financePolicy');
const {performCardFinance}=require('../db');
//bankTransfers.js
const { Markup } = require('telegraf');
const { 
    getUserById,
    getUserByNumericId,
    getUserByCardNumber,
    isUserBanned,
    hasCard,
    getCardBalance,
    updateCardBalance,
    transaction,
    getTotalBalance,
    areTransfersBlockedByNumericId,
    getAccountLevel,
    getCardLimitByAccountLevel,
    logFinance,
  } = require('../db');
  const { createUserLink } = require('../utils/userLink'); // Импортируем функцию для создания ссылок
  
  // Импортируем функции для управления уведомлениями из addBalance.js
  const { 
    sendUserNotification,
    createNotificationKeyboard,
    handleNotificationButton,
    isAdmin
  } = require('../admin/addBalance');
  
  // Получаем ID чата для логов из переменных окружения
  const LOG_CHAT_T_ID = process.env.LOG_CHAT_T_ID;
  
// Функция для выполнения перевода
async function performTransfer(ctx,sender,recipient,amountInput){return cardOperation(ctx,{kind:'transfer',senderName:sender.username,recipientId:String(recipient.id),amountText:amountInput});}

// Обработчик команды "передать"
async function sendHandler(ctx) {
    try {
      const text = ctx.message.text.trim();
      const parts = text.split(/\s+/);
  
      // Определяем, является ли команда ответом на сообщение
      const isReply = !!ctx.message.reply_to_message;
  
      // Проверка формата команды
      if ((!isReply && parts.length < 3) || (isReply && parts.length < 2)) {
        return ctx.reply(
          'Использование:\n' +
          '1) передать [id/card_number] [сумма/все]\n' +
          '2) Ответьте на сообщение игрока и напишите: передать [сумма/всё]'
        );
      }
  
      const identifier = isReply ? null : parts[1];
      const amountInput = parts.slice(isReply ? 1 : 2).join(' ');

      // Получаем отправителя
      const sender = (await getUserById(ctx.from.id.toString()));
      if (!sender) {
        return ctx.reply('✖️ Не удалось найти ваш профиль.');
      }
  
      // Проверяем наличие карты у отправителя
      if (!(await hasCard(sender.id))) {
        return ctx.reply('✖️ У вас нет зарегистрированной карты. Зарегистрируйте карту перед переводом.');
      }

      // Проверяем, заблокированы ли переводы у отправителя
      if (await areTransfersBlockedByNumericId(sender.numeric_id)) {
        return ctx.reply('✖️ Вы не можете совершать переводы, так как Вам их заблокировал администратор.');
      }
  
      let amount;
      try {
        amount = parseAmount(amountInput);
      } catch (error) {
        if (error.code !== 'AMOUNT_INVALID') throw error;
        return ctx.reply('✖️ Некорректная сумма.');
      }
      if (amount === 'all' && (await getCardBalance(sender.id)) <= 0) {
        return ctx.reply('✖️ На вашей карте недостаточно средств для перевода.');
      }

      let recipient;
  
      // Определяем получателя
      if (isReply) {
        // Поиск по ответу на сообщение
        const repliedUserId = ctx.message.reply_to_message.from.id.toString();
        recipient = (await getUserById(repliedUserId));
      } else {
        // Поиск по numeric_id или card_number
        if (/^\d+$/.test(identifier)) {
          // Поиск по numeric_id
          recipient = (await getUserByNumericId(identifier));
          if(!recipient&&/^\d{16}$/.test(identifier))recipient=await getUserByCardNumber(identifier);
        } else if (/^\d{16}$/.test(identifier)) {
          // Поиск по card_number
          recipient = await getUserByCardNumber(identifier);
        }
      }
  
      // Проверка, найден ли получатель
      if (!recipient) {
        return ctx.reply('✖️ Игрок не найден.');
      }

      // Проверяем, заблокированы ли переводы у получателя
      if (await areTransfersBlockedByNumericId(recipient.numeric_id)) {
        return ctx.reply('✖️ Перевод невозможен, так как у получателя заблокированы переводы.');
      }
  
      // Проверка, что отправитель и получатель не один и тот же пользователь
      if (sender.id === recipient.id) {
        return ctx.reply('✖️ Вы не можете перевести деньги самому себе.');
      }
  
      // Создаем транзакцию
      ctx.reply(`💲 Вы начали процесс передачи PF с баланса...`);
  
        // Добавляем cooldown (1 секунда)
        await new Promise(resolve => setTimeout(resolve, 1000));

        await performTransfer(ctx, sender, recipient, amountInput); // Убираем лишний аргумент 'баланс'
    } catch (error) {
        console.error('Ошибка при обработке команды "передать":', error);
        ctx.reply('Неверный формат.');
    }
}
  
  module.exports = {
    sendHandler,
    createUserLink
  };
const BASE_TRANSFER_LIMIT = 50000000;
const SPECIAL_TRANSFER_LIMIT = 60000000;
const PREMIUM_TRANSFER_LIMIT = 120000000;
const SPECIAL_USER_IDS = ['1703993971'];
const PREMIUM_USER_IDS = ['1751938104'];
const cardOperation=createCardOperations({perform:performCardFinance,notify:sendUserNotification});
