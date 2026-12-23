'use strict';
const {icon, button, escape} = require('./messageCopy');
const pf = n => BigInt(n).toLocaleString('ru-RU')+' PF';
const offer = amount => `${icon('bot')} <b>F BOT</b> заметил, что вам скучно одному.
${icon('play')} Сыграть с ним на <b>${pf(amount)}</b>?`;
const suggestion = amount => `${icon('bot')} <b>Давно не было игр!</b>
${icon('play')} Предлагаю сыграть в дайс на <b>${pf(amount)}</b>.
${icon('countdown')} У вас есть <b>30 секунд</b>, чтобы согласиться или выбрать другую сумму!`;
const challenge = () => `${icon('bot')} <b>F BOT</b> принимает вызов! У других игроков есть <b>10 секунд</b>, чтобы присоединиться.`;
const extension = seconds => `${icon('countdown')} <b>Время продлено!</b> Новый игрок присоединился. До итогов осталось ${seconds} сек.`;
const accepted = (player,amount,seconds) => `${icon('win')} ${player} принял предложение. Комната на <b>${pf(amount)}</b> с <b>F BOT</b> успешно создана!

${icon('waiting')} Ожидаем ещё <b>игроков</b> в течение <b>${seconds} сек.</b>`;
const roundStart = amount => `<b>${icon('dice')} Новый раунд дайса начался!</b>

${icon('stake')} <b>Ставки принимаются в размере:</b> ${pf(amount)}.
${icon('countdown')} <b>Время на регистрацию:</b> 30 секунд.`;
const secret = hash => `${['gameG','gameA','gameM','gameE'].map(icon).join('')}
${icon('game')} Выпал множитель <b>GAME!</b>

${icon('countdown')} Через 5 секунд бот предложит выбрать ячейку с секретным множителем!

${icon('hash')} Хеш игры: ${escape(hash)}`;
const closed = () => `${icon('countdown')} До конца раунда осталось менее пяти секунд, ставки не принимаются.`;
function receipt(player, amount, multiplier) {
  const text = `${icon('win')} ${player}, ваша ставка ${pf(amount)} на ${multiplier} принята.`;
  return [text,{parse_mode:'HTML',reply_markup:{inline_keyboard:[
    [button('repeat',`Повторить ставку · ${pf(amount)} на ${multiplier}`,`bet_${multiplier}_${amount}`)]
  ]}}];
}
function resultButtons(hash) {
  if (!/^[a-f0-9]{32}$/.test(hash)) return {};
  return {reply_markup:{inline_keyboard:[[
    button('double','Удвоить ставку','dbpick_2_'+hash),
    button('repeat','Повторить ставку','dbpick_1_'+hash)
  ]]}};
}
// Only offer choices. The existing bet handler checks the current round and balance.
function previousChoices(bets, user, chat, factor) {
  const groups = new Map();
  for (const b of bets) {
    if (String(b.user_id)!==String(user) || String(b.chat_id)!==String(chat) ||
        b.status!=='accepted' || !['x2','x3','x5','GAME'].includes(b.multiplier)) continue;
    groups.set(b.multiplier, (groups.get(b.multiplier) || 0n) + BigInt(b.amount));
  }
  const rows = [];
  for (const [multiplier,total] of groups) {
    const amount = total * BigInt(factor);
    if (amount > 0n && amount <= BigInt(Number.MAX_SAFE_INTEGER))
      rows.push([button(factor==='2'?'double':'repeat',`${multiplier} · ${pf(amount)}`,`bet_${multiplier}_${amount}`)]);
  }
  return rows;
}
module.exports = {offer, suggestion, challenge, extension, accepted, roundStart, secret, closed, receipt, resultButtons, previousChoices};
