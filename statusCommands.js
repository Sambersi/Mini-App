const ui = require('./src/telegram/messageCopy');
const { formatPlayerLink } = require('./utils/userLink');
// statusCommands.js
const {
  getUserByNumericId,
  updateUserStatus,
  getAllStatuses,
  getStatusById,
  removeUserStatus,
  addSkinToUser,
  getSkinById,
  getSkinIdByName,
  getUserStatuses
} = require('./db');
const { isAdmin } = require('./admin/addBalance');
const path = require('path');
const fs = require('fs');

// ID пользователей, которым разрешено использовать команды награждения и разжалования
const AUTHORIZED_ADMIN_IDS = ['7330982735', '768451950'];

async function checkAdminRights(ctx) {
  const senderId = ctx?.from?.id?.toString();
  if (!senderId) {
    console.warn('[Статусы] Не удалось определить ID отправителя.');
    return false;
  }
  const isAuthorized = AUTHORIZED_ADMIN_IDS.includes(senderId);
  if (!isAuthorized) {
    console.log(`[Статусы] Пользователь ${senderId} попытался использовать команду администратора, но не имеет прав.`);
  }
  return isAuthorized;
}



async function listStatusesHandler(ctx) {
  try {
    if (!(await checkAdminRights(ctx))) return;
    const statuses = await getAllStatuses();
    if (statuses.length === 0) {
      return ctx.reply('Список статусов пуст.', { parse_mode: 'HTML' });
    }
    const statusList = statuses
      .sort((a, b) => b.priority - a.priority)
      .map((status) => `- ${status.name} (ID: ${status.id}, Приоритет: ${status.priority})`)
      .join('\n');
    await ctx.reply(`Список доступных статусов:\n${statusList}`, { parse_mode: 'HTML' });
  } catch (error) {
    console.error('Ошибка при получении списка статусов:', error);
    await ctx.reply('Произошла ошибка при получении списка статусов.');
  }
}

async function awardStatusHandler(ctx) {
  try {
    if (!(await checkAdminRights(ctx))) return;
    const parts = ctx.message.text.trim().split(/\s+/);
    if (parts.length !== 3) {
      return ctx.reply('Использование: наградить id номер_статуса', { parse_mode: 'HTML' });
    }
    const playerId = parseInt(parts[1], 10);
    const statusId = parseInt(parts[2], 10);
    if (isNaN(playerId) || isNaN(statusId)) {
      return ctx.reply('Некорректные параметры.', { parse_mode: 'HTML' });
    }
    const player = await getUserByNumericId(playerId);
    if (!player) return ctx.reply(`Пользователь с id ${playerId} не найден.`);
    const status = await getStatusById(statusId);
    if (!status) return ctx.reply(`Статус с ID ${statusId} не найден.`);
    const updateResult = await updateUserStatus(player.id, statusId);
    if (!updateResult.success) return ctx.reply('Не удалось выдать статус.');

    const username = player.username || 'Неизвестный';
    const userLink = `${formatPlayerLink(player.id, username)}`;
    const adminMessage = `Пользователю ${userLink} успешно выдан статус: 🌟 <b>${status.name}</b>.`;
    await ctx.reply(adminMessage, { parse_mode: 'HTML' });

    // Сопоставление статусов со скинами (только для тех, у кого есть скины)
    const skinNameMap = {
      'Администратор': 'Admin тян card',
      'DIAMOND': 'DIAMOND CARD',
      'PLATINUM': 'PLATINUM CARD',
      'GOLD': 'GOLD CARD'
    };

    const skinName = skinNameMap[status.name];
    if (skinName) {
      const skinId = (await getSkinIdByName(skinName));
      if (skinId) {
        const addResult = await addSkinToUser(player.id, skinId, {source:'status',actorId:ctx.from.id,key:'telegram:'+ctx.update.update_id+':status-skin'});
        if (addResult.success || addResult.alreadyOwned) {
          const skin = await getSkinById(skinId);
          const imagePath = path.resolve(__dirname, './images', skin.file_name);
          if (fs.existsSync(imagePath)) {
            const skinMessage = `
🎉 <b>Вы получили новый скин!</b>
🎁 За получение статуса "<b>${status.name}</b>" вам был выдан уникальный скин:
🎨 "${skin.name}"
Этот скин не доступен в магазине и принадлежит только пользователям с вашим статусом!
`.trim();
            await ctx.telegram.sendPhoto(player.id, { source: imagePath }, {
              caption: skinMessage,
              parse_mode: 'HTML'
            }).catch((photoError) => {
              console.error(`Ошибка отправки фото пользователю ${player.id}:`, photoError);
            });
          }
        }
      }
    }

    await ui.sendStatus(ctx.telegram, player.id, status.name).catch((notifyError) => {
      console.error(`Ошибка отправки пользователю ${player.id}:`, notifyError);
    });
  } catch (error) {
    console.error('Ошибка при выполнении команды "наградить":', error);
  }
}

async function removeStatusHandler(ctx) {
  try {
    if (!(await checkAdminRights(ctx))) return;
    const parts = ctx.message.text.trim().split(/\s+/);
    if (parts.length !== 3) {
      return ctx.reply('Использование: разжаловать id id_статуса', { parse_mode: 'HTML' });
    }
    const playerId = parseInt(parts[1], 10);
    const statusId = parseInt(parts[2], 10);
    if (isNaN(playerId) || isNaN(statusId)) {
      return ctx.reply('Некорректные параметры.', { parse_mode: 'HTML' });
    }
    const player = await getUserByNumericId(playerId);
    if (!player) return ctx.reply(`Пользователь с id ${playerId} не найден.`);
    const removeResult = await removeUserStatus(player.id, statusId);
    if (!removeResult.success) return ctx.reply(removeResult.message || 'Не удалось удалить статус.');

    const username = player.username || 'Неизвестный';
    const userLink = `${formatPlayerLink(player.id, username)}`;
    const statusName = await getStatusNameById(statusId);

    const adminMessage = `
У пользователя ${userLink} успешно удален статус:
—🌟 ${statusName} —
`.trim();
    await ctx.reply(adminMessage, { parse_mode: 'HTML' });

    await ui.sendStatus(ctx.telegram, player.id, statusName, {removed:true}).catch((notifyError) => {
      console.error(`Не удалось отправить сообщение пользователю ${player.id}:`, notifyError);
    });
  } catch (error) {
    console.error('Ошибка при выполнении команды "разжаловать":', error);
  }
}

async function getStatusNameById(statusId) {
  const status = await getStatusById(statusId);
  return status?.name || 'Неизвестный статус';
}

module.exports = {
  listStatusesHandler,
  awardStatusHandler,
  removeStatusHandler,
};
