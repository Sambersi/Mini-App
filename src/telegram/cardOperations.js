'use strict';
const copy = require('./playerCopy');
const {formatPlayerLink} = require('../../utils/userLink');
function operationKey(ctx,kind){
  const id=ctx.update?.update_id;
  if(!Number.isSafeInteger(id)||id<0)throw Object.assign(new Error('Telegram update ID required'),{code:'UPDATE_ID_REQUIRED'});
  return 'card:'+String(ctx.from.id)+':'+kind+':'+id;
}
function createCardOperations({perform,notify=async()=>{}}){return async(ctx,{kind,recipientId,amountText,senderName})=>{
  let result;
  try{result=await perform({kind,playerId:String(ctx.from.id),recipientId,amountText:String(amountText),operationKey:operationKey(ctx,kind)});}
  catch(error){
    const messages={AMOUNT_INVALID:'Некорректная сумма.',INSUFFICIENT_FUNDS:'Недостаточно средств.',DESTINATION_LIMIT:'Достигнут лимит баланса получателя.',CARD_REQUIRED:'У вас нет зарегистрированной карты.',RECIPIENT_CARD_REQUIRED:'У получателя нет карты.',SENDER_BANNED:'Ваш аккаунт заблокирован.',RECIPIENT_BANNED:'Получатель заблокирован.',SENDER_TRANSFERS_BLOCKED:'Вам заблокированы переводы.',RECIPIENT_BLOCKED:'Переводы получателю заблокированы.',TRANSFER_CEILING:'Переводы недоступны из-за лимита общего баланса.',SELF_TRANSFER:'Нельзя перевести самому себе.',BANK_TRANSFER_BLOCKED:'Исходящие переводы доступны после погашения просроченного кредита.'};
    return ctx.reply('✖️ '+(messages[error.code]||'Операция не завершена. Повторите попытку.'));
  }
  if (kind === 'transfer') {
    await ctx.reply(`☑️ Переведено: ${BigInt(result.amount).toLocaleString('ru-RU')} PF.${result.limited?' Сумма ограничена свободным местом получателя.':''}`);
    try {
      const sender = formatPlayerLink(ctx.from.id, senderName);
      await notify(ctx, recipientId, copy.transfer(result, sender));
    } catch {}
  } else {
    await ctx.reply(copy.movement(kind, result, ctx.chat?.type === 'private'), {parse_mode:'HTML'});
  }
  return result;
};}
module.exports={createCardOperations,operationKey};
