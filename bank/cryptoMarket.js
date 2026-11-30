'use strict';

const { Markup } = require('telegraf');
const db = require('../db');
const { ASSETS, CRYPTO_LEVEL, formatUnits } = require('../src/services/cryptoTrading');
const { getCryptoCourses, formatCourses } = require('./cryptoCourses');

const upgrade = () => Markup.inlineKeyboard([
  [Markup.button.callback('⬆️ Повысить уровень', 'account_level_menu')],
]);
const back = () => Markup.button.callback('⬅️ Финансы', 'finance_menu');

async function allowTrading(ctx) {
  const level = Number(await db.getAccountLevel(String(ctx.from.id)));
  if (level >= CRYPTO_LEVEL) return true;
  await ctx.reply(`🔒 Торговля доступна с ${CRYPTO_LEVEL} уровня аккаунта. Ваш уровень: ${level}.`, upgrade());
  return false;
}

function tradeUnavailable(ctx) {
  return ctx.reply('Торговля криптой доступна в основном боте с MariaDB.');
}

async function showCryptoMarket(ctx) {
  if (!await allowTrading(ctx)) return;
  if (!db.getCryptoBalances) return tradeUnavailable(ctx);
  const balances = await db.getCryptoBalances(String(ctx.from.id));
  let courses;
  try {
    courses = formatCourses(await getCryptoCourses());
  } catch {
    courses = '❌ Сейчас нет свежих котировок. Попробуйте обновить курс позже.';
  }
  const positions = ASSETS.map(asset => `${asset} — ${formatUnits(balances[asset] || 0)}`);
  const rows = ASSETS.map(asset => [
    Markup.button.callback('Купить ' + asset, 'crypto_prompt_buy_' + asset),
    Markup.button.callback('Продать ' + asset, 'crypto_prompt_sell_' + asset),
  ]);
  rows.push([Markup.button.callback('🔄 Обновить', 'finance_open_crypto'), back()]);
  return ctx.reply([courses, '', 'Игровой криптокошелёк', ...positions].join('\n'), Markup.inlineKeyboard(rows));
}

async function showCryptoPrompt(ctx, side, asset) {
  if (!await allowTrading(ctx)) return;
  if (!db.createCryptoQuote) return tradeUnavailable(ctx);
  const verb = side === 'buy' ? 'купить' : 'продать';
  const example = asset === 'GRAM' ? '10' : asset === 'ETH' ? '0,01' : '0,001';
  return ctx.replyWithHTML(
    `Введите команду и укажите количество ${asset}.\n<code>крипта ${verb} ${asset} ${example}</code>`,
    Markup.inlineKeyboard([[Markup.button.callback('⬅️ Крипта', 'finance_open_crypto')]]));
}

const amountText = quote => `${formatUnits(quote.units)} ${quote.asset}`;
const pfText = value => `${BigInt(value).toLocaleString('ru-RU')} PF`;
const quoteErrors = {
  CRYPTO_AMOUNT: 'Укажите количество до 8 знаков после запятой. Стоимость операции должна быть не меньше 1 PF.',
  CRYPTO_STALE: 'Котировка устарела. Запросите новую.',
  CRYPTO_QUOTE: 'Заявка отсутствует или принадлежит другому игроку.',
  CRYPTO_INSUFFICIENT: 'Недостаточно монет.',
  INSUFFICIENT_FUNDS: 'Недостаточно PF на основном балансе.',
  DESTINATION_LIMIT: 'Продажа превысит лимит основного баланса.',
  CRYPTO_BLOCKED: 'Торговля для аккаунта заблокирована.',
};

async function handleTradeError(ctx, error) {
  if (error.code === 'CRYPTO_LEVEL') return allowTrading(ctx);
  if (!quoteErrors[error.code]) console.warn('[CRYPTO] Trade error:', error.code || error.name);
  return ctx.reply(quoteErrors[error.code] || 'Операция не завершена. Попробуйте позже.');
}

async function handleCryptoCommand(ctx) {
  const parts = ctx.message.text.trim().split(/\s+/);
  if (parts.length === 1) return showCryptoMarket(ctx);
  if (!await allowTrading(ctx)) return;
  if (!db.createCryptoQuote) return tradeUnavailable(ctx);
  const [, verb, symbol, amount] = parts;
  const side = { купить: 'buy', продать: 'sell' }[verb.toLowerCase()];
  const asset = symbol?.toUpperCase();
  if (parts.length !== 4 || !['buy', 'sell'].includes(side) || !ASSETS.includes(asset)) {
    return ctx.reply('Пример команды — крипта купить BTC 0,001 или крипта продать GRAM 10.');
  }
  let market;
  try {
    market = await getCryptoCourses();
  } catch {
    return ctx.reply('Нет свежих котировок. Попробуйте позже.');
  }
  const quoteId = String(ctx.update.update_id);
  let quote;
  try {
    quote = await db.createCryptoQuote({
      playerId: String(ctx.from.id), quoteId, side, asset, amount,
      price: market.prices[asset][side === 'buy' ? 'ask' : 'bid'], observedAt: market.observedAt,
    });
  } catch (error) {
    return handleTradeError(ctx, error);
  }
  const seconds = Math.ceil((quote.expiresAt - Date.now()) / 1000);
  if (seconds <= 0) return ctx.reply(quoteErrors.CRYPTO_STALE);
  const verbLabel = side === 'buy' ? 'Покупка' : 'Продажа';
  return ctx.reply(`${verbLabel} ${amountText(quote)} за ${pfText(quote.pf)}.\nКотировка действует ещё ${seconds} сек.`,
    Markup.inlineKeyboard([
      [Markup.button.callback('✅ Подтвердить', 'crypto_confirm_' + quoteId)],
      [Markup.button.callback('⬅️ Крипта', 'finance_open_crypto')],
    ]));
}

async function handleCryptoConfirmation(ctx, quoteId) {
  if (!db.executeCryptoTrade) return tradeUnavailable(ctx);
  let trade;
  try {
    trade = await db.executeCryptoTrade({ playerId: String(ctx.from.id), quoteId });
  } catch (error) {
    return handleTradeError(ctx, error);
  }
  if (trade.replayed) return ctx.reply('Эта сделка уже исполнена.');
  const verb = trade.side === 'buy' ? 'Куплено' : 'Продано';
  return ctx.reply(`✅ ${verb} ${amountText(trade)} за ${pfText(trade.pf)}.\nОсновной баланс — ${pfText(trade.pfBalance)}.`,
    Markup.inlineKeyboard([[Markup.button.callback('🪙 Крипта', 'finance_open_crypto')]]));
}

module.exports = { showCryptoMarket, showCryptoPrompt, handleCryptoCommand, handleCryptoConfirmation };
