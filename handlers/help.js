const {formatPlayerLink} = require('../utils/userLink');
const {getUserById} = require('../db');
const {helpPage} = require('../src/telegram/helpCopy');

async function helpHandler(ctx) {
  try {
    let prefix = '';
    if (ctx.chat.type !== 'private') {
      const user = await getUserById(String(ctx.from.id));
      prefix = `<p>${formatPlayerLink(ctx.from.id,user?.username)}, доступные команды:</p>`;
    }
    await ctx.telegram.callApi('sendRichMessage', {
      chat_id:ctx.chat.id, message_thread_id:ctx.message?.message_thread_id, ...helpPage(0,prefix)
    });
  } catch {
    await ctx.reply('Произошла ошибка. Попробуйте позже.');
  }
}

async function handleHelpNavigation(ctx) {
  try {
    await ctx.telegram.callApi('editMessageText', {
      chat_id:ctx.chat.id, message_id:ctx.callbackQuery.message.message_id, ...helpPage(Number(ctx.match[1]))
    });
  } catch {
    return ctx.answerCbQuery('Произошла ошибка. Попробуйте позже.');
  }
  await ctx.answerCbQuery();
}
module.exports = {helpHandler,handleHelpNavigation};
