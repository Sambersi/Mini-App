'use strict';

const { Markup } = require('telegraf');
const db = require('../db');
const { parseAmount } = require('../src/services/financePolicy');
const { BANK_LEVEL, bankRates } = require('../src/services/bankTerms');
const { replaceDebtDeadline } = require('../utils/userLink');

const money = value => BigInt(value ?? 0).toLocaleString('ru-RU') + ' PF';
const rate = bps => (Number(bps) / 100).toLocaleString('ru-RU') + '%';
const date = ms => new Date(Number(ms)).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) + ' МСК';
const uid = ctx => String(ctx.from.id);
const mainAdmin = ctx => !!process.env.MAIN_ADMIN && uid(ctx) === process.env.MAIN_ADMIN;
const btn = Markup.button.callback;
const keys = rows => Markup.inlineKeyboard(rows);
const back = () => [btn('⬅️ Банк', 'bank_home')];
const products = { loans: 'кредиты', deposits: 'вклады' };
const sectionTitles = {
  bank_deposit: 'Взнос во вклад', bank_withdraw: 'Вывод вклада', bank_interest: 'Проценты по вкладу',
  bank_loan: 'Кредит', bank_repay: 'Погашение кредита', bank_tax: 'Добровольный налог',
  bank_dice: 'Комиссия Dice', bank_capital_transfer: 'Перевод в капитал', bank_capital_mint: 'Эмиссия в капитал',
  bank_loan_interest: 'Получено процентов по кредитам',
};

const errors = {
  AMOUNT_INVALID: 'Введите сумму в целых PF.',
  BANK_CONFIRM_INVALID: 'Подтверждение недействительно или принадлежит другому игроку.',
  BANK_QUOTE_EXPIRED: 'Подтверждение устарело. Запросите новый расчёт.',
  BANK_TERMS_CHANGED: 'Условия или остатки изменились. Запросите новый расчёт.',
  BANK_RESERVE_LOW: 'Свободного резерва банка сейчас недостаточно для этой операции.',
  BANK_DEPOSITS_PAUSED: 'Новые взносы пока закрыты.',
  BANK_LOANS_PAUSED: 'Новые кредиты пока закрыты.',
  BANK_CREDIT_LIMIT: 'Сумма выше вашего кредитного потолка.',
  BANK_ACTIVE_LOAN: 'Сначала погасите действующий кредит.',
  BANK_NO_LOAN: 'У вас нет открытого кредита.',
  BANK_PAYMENT_TOO_HIGH: 'Платёж превышает остаток долга.',
  BANK_TAX_ZERO: 'Для добровольного налога нужно не менее 10 PF на двух балансах.',
  BANK_NOTHING_TO_WITHDRAW: 'Доступных к выводу частей вклада пока нет.',
  BANK_ADMIN_ONLY: 'Управление банком доступно главному администратору.',
  BANK_SETTINGS_INVALID: 'Проверьте формат ставки, переключателя или кредитных ступеней.',
  BANK_REASON_REQUIRED: 'Укажите причину пополнения банка длиной до 200 символов.',
  BANK_BLOCKED: 'Для вашего аккаунта новые банковские операции недоступны.',
  INSUFFICIENT_FUNDS: 'Недостаточно PF на основном балансе.',
};

async function reportError(ctx, error) {
  if (error.code === 'BANK_LEVEL') return showLevelGate(ctx);
  if (error.code === 'DESTINATION_LIMIT' && error.shortage) {
    return ctx.reply('Освободите на основном балансе ещё ' + money(error.shortage) + '.');
  }
  if (!errors[error.code]) console.warn('[BANK]', error.code || error.name);
  return ctx.reply(errors[error.code] || 'Операция банка не завершена. Попробуйте позже.');
}

async function withBank(ctx, work) {
  if (ctx.chat?.type !== 'private') return ctx.reply('Откройте «Финансы → Банк» в личном чате с ботом.');
  if (!db.getBankOverview) return ctx.reply('Банк доступен в основном боте с MariaDB.');
  try { return await work(); }
  catch (error) { return reportError(ctx, error); }
}

function showLevelGate(ctx, level) {
  const current = level == null ? '' : ' Ваш уровень — ' + level + '.';
  return ctx.reply('🔒 Банк открывается с ' + BANK_LEVEL + '-го уровня аккаунта.' + current,
    keys([[btn('⬆️ Повысить уровень', 'account_level_menu')]]));
}

function loanDue(loan) {
  return BigInt(loan.principal_due) + BigInt(loan.interest_due);
}

async function showBank(ctx, section = 'home') {
  return withBank(ctx, async () => {
    const view = await db.getBankOverview(uid(ctx));
    const { settings, deposits, loan, nextAmount, tier } = view;
    const level = Number(await db.getAccountLevel(uid(ctx)));
    if (level < BANK_LEVEL && !loan && !BigInt(deposits.principal) && !BigInt(deposits.remaining_interest) && !mainAdmin(ctx)) {
      return showLevelGate(ctx, level);
    }
    const rates = bankRates(settings);
    if (section === 'deposit') {
      const lines = [
        '💰 Вклад на 7 суток', 'Ставка новых взносов — ' + rate(rates.deposit) + ' за 7 суток.',
        'Тело вклада — ' + money(deposits.principal), 'Доступно к выводу — ' + money(deposits.available),
        'Осталось выплатить процентов — ' + money(deposits.remaining_interest),
      ];
      if (deposits.next_maturity) lines.push('Следующее разблокирование — ' + money(nextAmount) + ' · ' + date(deposits.next_maturity));
      if (Number(settings.deposits_open)) lines.push('Чтобы пополнить вклад, отправьте «банк вклад 200к».');
      else lines.push('Новые взносы пока закрыты.');
      return ctx.reply(lines.join('\n'), keys([[btn('Вывести доступное', 'bank_make_withdraw')], back()]));
    }
    if (section === 'loan') {
      const steps = JSON.parse(settings.loan_steps);
      const index = Math.min(Number(tier), steps.length - 1);
      const lines = ['💳 Кредит на 7 суток', 'Ставка новых кредитов — ' + rate(rates.loan) + ' за 7 суток.',
        'Ступень ' + (index + 1) + ' · потолок ' + money(steps[index])];
      const rows = [];
      if (loan) {
        lines.push('Осталось погасить ' + money(loanDue(loan)), 'Срок — ' + date(loan.due_ms));
        if (Number(loan.due_ms) <= Date.now()) lines.push('⚠️ Должник · исходящие переводы заблокированы.');
        lines.push('Частичный платёж: «банк погасить 10к».');
        rows.push([btn('Погасить полностью', 'bank_make_repay')]);
      } else if (Number(settings.loans_open)) lines.push('Чтобы запросить кредит, отправьте «банк кредит 50к».');
      else lines.push('Новые кредиты пока закрыты.');
      return ctx.reply(lines.join('\n'), keys([...rows, back()]));
    }
    const rows = [[btn('Вклад', 'bank_deposit'), btn('Кредит', 'bank_loan')],
      [btn('Налог', 'bank_make_tax'), btn('История', 'bank_history')],
      [btn('⬅️ Финансы', 'finance_menu')]];
    if (mainAdmin(ctx)) rows.splice(2, 0, [btn('Управление банком', 'bank_admin')]);
    return ctx.reply('🏦 Банк myBot\nКлючевая ставка — ' + rate(rates.key) + ' за 7 суток.', keys(rows));
  });
}

async function quoteBankAction(ctx, kind, input) {
  return withBank(ctx, async () => {
    const amount = input == null ? null : parseAmount(input);
    if (amount === 'all' && kind !== 'repay') return ctx.reply(errors.AMOUNT_INVALID);
    const eventId = String(ctx.update.update_id);
    const quote = await db.createBankQuote({ playerId: uid(ctx), eventId, kind, amount: amount === 'all' ? null : amount });
    let text = sectionTitles['bank_' + kind] + ' — ' + money(quote.amount) + '.';
    if (kind === 'deposit') text += '\nСрок — 7 суток.\nПроценты за весь срок — ' + money(quote.interest) + ' (' + rate(quote.rate) + ').';
    if (kind === 'loan') text += '\nСрок — 7 суток.\nК возврату — ' + money(BigInt(quote.amount) + BigInt(quote.interest)) + ' (' + rate(quote.rate) + ').';
    if (kind === 'tax') text += '\nОсновной баланс — ' + money(quote.mainPart) + '.\nКарта — ' + money(quote.cardPart) + '.\nВзнос добровольный.';
    return ctx.reply(text, keys([[btn('✅ Подтвердить', 'bank_confirm_' + eventId)], back()]));
  });
}

async function confirmBankAction(ctx, eventId) {
  return withBank(ctx, async () => {
    const result = await db.executeBankQuote({ playerId: uid(ctx), eventId });
    if (result.kind === 'loan' && !result.replayed) replaceDebtDeadline(uid(ctx), result.dueMs);
    if (result.kind === 'repay' && result.due === '0' && !result.replayed) replaceDebtDeadline(uid(ctx), null);
    let text = result.replayed ? 'Эта операция уже выполнена.' : '✅ ' + sectionTitles['bank_' + result.kind] + ' — ' + money(result.amount) + '.';
    if (!result.replayed && result.kind === 'repay') text += '\nОсталось погасить ' + money(result.due) + '.';
    if (!result.replayed && result.kind === 'loan') text += '\nК возврату ' + money(result.due) + ' до ' + date(result.dueMs) + '.';
    if (!result.replayed && result.kind === 'deposit') text += '\nВзнос доступен к выводу с ' + date(result.maturesMs) + '.';
    return ctx.reply(text, keys([back()]));
  });
}

async function showBankHistory(ctx, before) {
  return withBank(ctx, async () => {
    const rows = await db.getBankHistory(uid(ctx), before);
    const lines = rows.map(row => {
      const details = JSON.parse(row.details);
      const amount = row.cash_delta ?? 0;
      return date(row.ts) + ' · ' + sectionTitles[row.type] + ' · ' + money(details.amount ?? (BigInt(amount) < 0n ? -BigInt(amount) : amount));
    });
    const paging = rows.length === 7 ? [[btn('Раньше', 'bank_history_' + rows.at(-1).id)]] : [];
    return ctx.reply(lines.length ? 'История банка\n\n' + lines.join('\n') : 'Записей в истории нет.', keys([...paging, back()]));
  });
}

async function showBankAdmin(ctx) {
  return withBank(ctx, async () => {
    if (!mainAdmin(ctx)) return ctx.reply(errors.BANK_ADMIN_ONLY);
    const { reserve, settings, loans, maturities, flows } = await db.getBankAdministration();
    const rates = bankRates(settings);
    const lines = [
      '🏦 Управление банком',
      'Деньги — ' + money(reserve.cash),
      'Защищено для вкладчиков — ' + money(reserve.reserved),
      'Свободно — ' + money(BigInt(reserve.cash) - BigInt(reserve.reserved)),
      'Фантомный баланс — ' + money(loans.overdue) + ' · должников ' + loans.debtors,
      'Тело выданных кредитов — ' + money(loans.principal) + ' · договоров ' + loans.total,
      'Ближайшие 7 суток · основной долг по вкладам ' + money(maturities.principal) + ', проценты ' + money(maturities.interest),
      'Ключевая ' + rate(rates.key) + ' · вклад ' + rate(rates.deposit) + ' · кредит ' + rate(rates.loan) + ' за 7 суток.',
      'Ступени · ' + JSON.parse(settings.loan_steps).map(money).join(' → '),
      'Кредиты ' + (Number(settings.loans_open) ? 'открыты' : 'закрыты') + ' · вклады ' + (Number(settings.deposits_open) ? 'открыты' : 'закрыты'),
      '', 'Потоки за 7 и 30 дней',
      ...flows.map(row => sectionTitles[row.type] + ' · ' + money(row.week) + ' / ' + money(row.month)),
      '', 'Команды администратора',
      'банк ставка 100 30 100 — ключевая и две маржи в базисных пунктах',
      'банк ступени 50к 100к 200к 350к 500к',
      'банк кредиты вкл | выкл',
      'банк вклады вкл | выкл',
      'банк капитал 10к причина — с основного баланса',
      'банк эмиссия 10к причина — выпуск PF в резерв',
      'банк симуляция — поступления Dice и слабая неделя',
    ];
    const switches = Object.keys(products).map(kind => {
      const value = Number(settings[kind + '_open']) ? 0 : 1;
      const label = (value ? 'Открыть ' : 'Закрыть ') + products[kind];
      return btn(label, 'bank_admin_toggle_' + kind + '_' + value + '_' + settings.id);
    });
    return ctx.reply(lines.join('\n'), keys([
      switches, [btn('Симуляция Dice', 'bank_admin_simulation')], back(),
    ]));
  });
}

async function handleBankAdminCallback(ctx, payload) {
  return withBank(ctx, async () => {
    if (!mainAdmin(ctx)) return ctx.reply(errors.BANK_ADMIN_ONLY);
    if (payload === 'admin_simulation') return showSimulation(ctx);
    const match = /^admin_(toggle|apply)_(loans|deposits)_([01])_(\d{1,19})$/.exec(payload);
    if (!match) return showBankAdmin(ctx);
    const [, stage, kind, valueText, settingsId] = match;
    const value = Number(valueText);
    if (stage === 'toggle') {
      const { settings } = await db.getBankAdministration();
      if (String(settings.id) !== settingsId) return reportError(ctx, { code: 'BANK_TERMS_CHANGED' });
      const label = (value ? 'Открыть ' : 'Закрыть ') + 'новые ' + products[kind];
      return ctx.reply(label + '? Действующие договоры продолжают работать.', keys([
        [btn('✅ Подтвердить', 'bank_admin_apply_' + kind + '_' + value + '_' + settingsId)],
        [btn('⬅️ Управление банком', 'bank_admin')],
      ]));
    }
    await db.bankAdmin({
      actorId: uid(ctx), eventId: String(ctx.update.update_id), kind, value, expectedSettingsId: settingsId,
    });
    return showBankAdmin(ctx);
  });
}

async function showSimulation(ctx) {
  if (!mainAdmin(ctx)) return ctx.reply(errors.BANK_ADMIN_ONLY);
  const rows = await db.getDiceBankSimulation();
  return ctx.reply([
    'Симуляция банка · последние 30 завершённых суток UTC',
    'Комиссия Dice — ' + money(rows.commission) + ' · раундов ' + rows.rounds,
    'Минимум в скользящей неделе — ' + money(rows.weakWeek),
    'Дней с учтёнными раундами — ' + rows.activeDays + ' из 30. Дни без записей считаются нулём.',
    'Сценарий: старт 10 000 000 PF, 30 кредитов по 50 000 PF остались непогашенными, добровольные взносы 0 PF.',
    'Целиком зарезервированный вклад 10 000 000 PF по стартовой ставке 0,7% требует 70 000 PF из свободного резерва.',
    'Свободно в таком сценарии — ' + money(8_430_000n + BigInt(rows.weakWeek)) + '.',
  ].join('\n'), keys([back()]));
}

async function handleBankCommand(ctx) {
  const [, verb, ...args] = ctx.message.text.trim().split(/\s+/);
  if (!verb) return showBank(ctx);
  const command = verb.toLowerCase();
  if (['вклад', 'кредит', 'погасить'].includes(command) && args.length === 1) {
    return quoteBankAction(ctx, { вклад: 'deposit', кредит: 'loan', погасить: 'repay' }[command], args[0]);
  }
  if (command === 'налог' && !args.length) return quoteBankAction(ctx, 'tax');
  if (command === 'вывести' && !args.length) return quoteBankAction(ctx, 'withdraw');
  if (command === 'админ') return showBankAdmin(ctx);
  return withBank(ctx, async () => {
    if (!mainAdmin(ctx)) return ctx.reply('Команды: банк вклад 200к, банк кредит 50к, банк погасить 10к, банк вывести, банк налог.');
    if (command === 'симуляция') return showSimulation(ctx);
    let input;
    if (command === 'ставка' && args.length === 3 && args.every(arg => /^\d{1,5}$/.test(arg))) {
      input = { kind: 'rates', value: args.map(Number) };
    } else if (command === 'ступени' && args.length) {
      input = { kind: 'steps', value: args.map(parseAmount) };
    } else if (['кредиты', 'вклады'].includes(command) && args.length === 1 && ['вкл', 'выкл'].includes(args[0].toLowerCase())) {
      input = { kind: command === 'кредиты' ? 'loans' : 'deposits', value: args[0].toLowerCase() === 'вкл' ? 1 : 0 };
    } else if (['капитал', 'эмиссия'].includes(command) && args.length > 1) {
      input = { kind: command === 'капитал' ? 'transfer' : 'mint', value: parseAmount(args[0]), reason: args.slice(1).join(' ') };
    }
    if (!input) return ctx.reply('Список команд доступен через «банк админ».');
    const result = await db.bankAdmin({ actorId: uid(ctx), eventId: String(ctx.update.update_id), ...input });
    return ctx.reply(result.amount ? '✅ Резерв пополнен на ' + money(result.amount) + '.'
      : '✅ Условия сохранены. Версия ' + result.settingsId + '.', keys([back()]));
  });
}

async function handleBankCallback(ctx, payload) {
  await ctx.answerCbQuery().catch(() => {});
  if (payload.startsWith('confirm_')) return confirmBankAction(ctx, payload.slice(8));
  if (payload.startsWith('history')) return showBankHistory(ctx, payload.slice(8) || undefined);
  if (payload.startsWith('make_')) return quoteBankAction(ctx, payload.slice(5));
  if (payload === 'admin') return showBankAdmin(ctx);
  if (payload.startsWith('admin_')) return handleBankAdminCallback(ctx, payload);
  return showBank(ctx, payload);
}

module.exports = { showBank, handleBankCommand, handleBankCallback };
