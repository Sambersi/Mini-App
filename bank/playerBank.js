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
const amountPrompts = {
  deposit: 'Сколько PF положить на вклад?',
  loan: 'Сколько PF взять в кредит?',
  repay: 'Сколько PF вернуть банку?',
};
const explanations = {
  home: '🏦 Банк F Bot\n\nВклад — вы кладёте свои PF на 7 суток и получаете проценты.\nКредит — банк даёт вам PF сейчас, а вы возвращаете их с процентами за 7 суток.\nНалог — добровольный платёж. В «Истории» видны ваши операции.',
  deposit: 'Каждый взнос можно забрать через 7 суток. Раз в сутки банк зачисляет проценты на основной баланс. Когда созреют несколько взносов, их можно забрать одной кнопкой.',
  loan: 'Верните указанную сумму за 7 суток. Можно вносить платежи частями. Погасите кредит на весь лимит вовремя, чтобы увеличить лимит. При просрочке исходящие переводы будут закрыты до погашения.',
};
const adminInputs = {
  key: 'Укажите ключевую ставку в процентах за 7 суток.',
  deposit_margin: 'На сколько процентных пунктов уменьшить ставку вклада относительно ключевой?',
  loan_margin: 'На сколько процентных пунктов увеличить ставку кредита относительно ключевой?',
  steps: 'Укажите кредитные лимиты по возрастанию через пробел.',
  transfer: 'Укажите сумму в PF и причину перевода с вашего основного баланса в резерв.',
  mint: 'Укажите сумму в PF и причину выпуска новых PF в резерв.',
};
const adminBack = () => [btn('⬅️ Управление', 'bank_admin')];
const replyWithInput = (ctx, message, placeholder) => ctx.reply(message, {
  reply_markup: { force_reply: true, input_field_placeholder: placeholder },
});
const amountPrompt = kind => amountPrompts[kind] + '\nОтветьте на это сообщение суммой в PF.';
let pendingAdminInput;
const sectionTitles = {
  bank_deposit: 'Взнос во вклад', bank_withdraw: 'Вывод вклада', bank_interest: 'Проценты по вкладу',
  bank_loan: 'Кредит', bank_repay: 'Возврат кредита', bank_tax: 'Налог',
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
  BANK_TAX_ZERO: 'Налог — 0 PF. Оплачивать нечего.',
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
        'Вы положили — ' + money(deposits.principal), 'Можно забрать сейчас — ' + money(deposits.available),
        'Осталось выплатить процентов — ' + money(deposits.remaining_interest),
      ];
      if (deposits.next_maturity) lines.push('Сможете забрать ещё ' + money(nextAmount) + ' · ' + date(deposits.next_maturity));
      if (!Number(settings.deposits_open)) lines.push('Новые вклады пока закрыты.');
      return ctx.reply(lines.join('\n'), keys([
        [btn('Сделать вклад', 'bank_choose_deposit'), btn('Забрать доступное', 'bank_make_withdraw')],
        [btn('Как работает вклад?', 'bank_help_deposit')], back(),
      ]));
    }
    if (section === 'loan') {
      const steps = JSON.parse(settings.loan_steps);
      const index = Math.min(Number(tier), steps.length - 1);
      const lines = ['💳 Кредит на 7 суток', 'Ставка новых кредитов — ' + rate(rates.loan) + ' за 7 суток.',
        'Сейчас можно взять до ' + money(steps[index])];
      const rows = [];
      if (loan) {
        lines.push('Осталось погасить ' + money(loanDue(loan)), 'Срок — ' + date(loan.due_ms));
        if (Number(loan.due_ms) <= Date.now()) lines.push('⚠️ Должник · исходящие переводы заблокированы.');
        rows.push([btn('Погасить полностью', 'bank_make_repay')]);
        rows.push([btn('Вернуть часть', 'bank_input_repay')]);
      } else {
        if (!Number(settings.loans_open)) lines.push('Новые кредиты пока закрыты.');
        rows.push([btn('Оформить кредит', 'bank_choose_loan')]);
      }
      return ctx.reply(lines.join('\n'), keys([...rows, [btn('Как работает кредит?', 'bank_help_loan')], back()]));
    }
    const rows = [[btn('Вклад', 'bank_deposit'), btn('Кредит', 'bank_loan')],
      [btn('Налог', 'bank_make_tax'), btn('История', 'bank_history')],
      [btn('Как работает банк?', 'bank_help_home')],
      [btn('⬅️ Финансы', 'finance_menu')]];
    if (mainAdmin(ctx)) rows.splice(3, 0, [btn('Управление банком', 'bank_admin')]);
    return ctx.reply('🏦 Банк F Bot\nВклад — ' + rate(rates.deposit) + ' дохода за 7 суток.\nКредит — ' + rate(rates.loan) + ' доплаты за 7 суток.', keys(rows));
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
    if (kind === 'tax') {
      text = 'Ваш баланс — ' + money(BigInt(quote.mainBefore) + BigInt(quote.cardBefore)) +
        '.\nОплатите налог — 10% вашего состояния: ' + money(quote.amount) + '.';
    }
    return ctx.reply(text, keys([[btn(kind === 'tax' ? 'Оплатить налог' : '✅ Подтвердить', 'bank_confirm_' + eventId)], back()]));
  });
}

async function chooseBankAmount(ctx, kind) {
  return withBank(ctx, async () => {
    const { settings, loan, tier } = await db.getBankOverview(uid(ctx));
    if (kind === 'loan' && loan) return ctx.reply(errors.BANK_ACTIVE_LOAN, keys([back()]));
    if (kind === 'loan' && !Number(settings.loans_open)) return ctx.reply(errors.BANK_LOANS_PAUSED, keys([back()]));
    if (kind === 'deposit' && !Number(settings.deposits_open)) return ctx.reply(errors.BANK_DEPOSITS_PAUSED, keys([back()]));
    const steps = JSON.parse(settings.loan_steps);
    const limit = BigInt(steps[Math.min(Number(tier), steps.length - 1)]);
    const presets = kind === 'deposit' ? [10000n, 50000n, 200000n] : [10000n, 25000n, limit].filter(value => value <= limit);
    const buttons = [...new Set(presets)].map(value => btn(money(value), 'bank_amount_' + kind + '_' + value));
    return ctx.reply(amountPrompts[kind], keys([buttons, [btn('Своя сумма', 'bank_input_' + kind)], back()]));
  });
}

async function handleBankAmountReply(ctx) {
  const reply = ctx.message.reply_to_message;
  if (!ctx.botInfo || reply?.from?.id !== ctx.botInfo.id) return false;
  if (mainAdmin(ctx) && pendingAdminInput && reply.message_id === pendingAdminInput.messageId) {
    const prompt = pendingAdminInput;
    if (prompt.processing) return true;
    if (Date.now() >= prompt.expiresAt) await reportError(ctx, { code: 'BANK_QUOTE_EXPIRED' });
    else {
      prompt.processing = true;
      try { await handleBankAdminInput(ctx, prompt); }
      finally { prompt.processing = false; }
    }
    return true;
  }
  const kind = Object.keys(amountPrompts).find(key => reply.text === amountPrompt(key));
  if (!kind) return false;
  await quoteBankAction(ctx, kind, ctx.message.text.trim());
  return true;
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
    const { reserve, settings, loans } = await db.getBankAdministration();
    const rates = bankRates(settings);
    const lines = [
      '🏦 Банк F Bot · управление',
      'Свободно в резерве — ' + money(BigInt(reserve.cash) - BigInt(reserve.reserved)),
      'Отложено для вкладчиков — ' + money(reserve.reserved),
      'Просрочено — ' + money(loans.overdue),
      'За 7 суток: вклад ' + rate(rates.deposit) + ', кредит ' + rate(rates.loan) + '.',
    ];
    const switches = Object.keys(products).map(kind => {
      const value = Number(settings[kind + '_open']) ? 0 : 1;
      const label = (value ? 'Открыть ' : 'Закрыть ') + products[kind];
      return btn(label, 'bank_admin_toggle_' + kind + '_' + value + '_' + settings.id);
    });
    return ctx.reply(lines.join('\n'), keys([
      switches, [btn('Ставки', 'bank_admin_rates'), btn('Лимиты кредитов', 'bank_admin_limits')],
      [btn('Пополнить резерв', 'bank_admin_reserve'), btn('Статистика', 'bank_admin_stats')], back(),
    ]));
  });
}

async function handleBankAdminInput(ctx, prompt) {
  return withBank(ctx, async () => {
    if (!mainAdmin(ctx)) return ctx.reply(errors.BANK_ADMIN_ONLY);
    const { kind, settingsId: expectedSettingsId } = prompt;
    const text = ctx.message.text.trim();
    let input;
    if (kind === 'transfer' || kind === 'mint') {
      const [, amount, reason] = /^(\S+)\s+(.+)$/.exec(text) || [];
      if (!reason) return ctx.reply(errors.BANK_REASON_REQUIRED, keys([adminBack()]));
      input = { kind, value: parseAmount(amount), reason };
    } else if (kind === 'steps') {
      input = { kind, value: text.split(/\s+/).map(parseAmount) };
    } else {
      const match = /^(\d{1,3})(?:[.,](\d{1,2}))?\s*%?$/.exec(text);
      if (!match) return ctx.reply('Введите число с точностью до двух знаков после запятой.', keys([adminBack()]));
      const bps = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
      const { settings } = await db.getBankAdministration();
      const fields = ['key_bps', 'deposit_margin_bps', 'loan_margin_bps'];
      const selected = { key: 0, deposit_margin: 1, loan_margin: 2 }[kind];
      input = { kind: 'rates', value: fields.map((field, i) => i === selected ? bps : Number(settings[field])) };
    }
    const result = await db.bankAdmin({
      actorId: uid(ctx), eventId: String(ctx.update.update_id), expectedSettingsId, ...input,
    });
    if (pendingAdminInput === prompt) pendingAdminInput = undefined;
    return ctx.reply(result.amount ? '✅ Резерв пополнен на ' + money(result.amount) + '.' : '✅ Сохранено.', keys([adminBack()]));
  });
}

async function handleBankAdminCallback(ctx, payload) {
  return withBank(ctx, async () => {
    if (!mainAdmin(ctx)) return ctx.reply(errors.BANK_ADMIN_ONLY);
    if (payload === 'admin_stats' || payload === 'admin_simulation') return showBankStats(ctx);
    if (['admin_rates', 'admin_limits', 'admin_reserve'].includes(payload) || payload.startsWith('admin_edit_')) {
      const { reserve, settings } = await db.getBankAdministration();
      if (payload === 'admin_rates') return ctx.reply(
        'Ставки за 7 суток\nКлючевая — ' + rate(settings.key_bps) +
        '\nВклад: минус ' + rate(settings.deposit_margin_bps) + ' от ключевой.' +
        '\nКредит: плюс ' + rate(settings.loan_margin_bps) + ' к ключевой.',
        keys([[btn('Ключевая', 'bank_admin_edit_key')], [btn('Маржа вклада', 'bank_admin_edit_deposit_margin'),
          btn('Маржа кредита', 'bank_admin_edit_loan_margin')], adminBack()]));
      if (payload === 'admin_limits') return ctx.reply(
        'Лимиты кредитов\n' + JSON.parse(settings.loan_steps).map(money).join(' → '),
        keys([[btn('Изменить лимиты', 'bank_admin_edit_steps')], adminBack()]));
      if (payload === 'admin_reserve') return ctx.reply(
        'Резерв — ' + money(reserve.cash) + '.\nСвободно — ' + money(BigInt(reserve.cash) - BigInt(reserve.reserved)) + '.',
        keys([[btn('Перевести свои PF', 'bank_admin_edit_transfer')],
          [btn('Выпустить новые PF', 'bank_admin_edit_mint')], adminBack()]));
      const kind = payload.slice('admin_edit_'.length);
      const message = await replyWithInput(ctx, adminInputs[kind], 'Новое значение');
      pendingAdminInput = { kind, settingsId: String(settings.id), messageId: message.message_id, expiresAt: Date.now() + 120_000 };
      return;
    }
    const match = /^admin_(toggle|apply)_(loans|deposits)_([01])_(\d{1,19})$/.exec(payload);
    if (!match) return showBankAdmin(ctx);
    const [, stage, kind, valueText, settingsId] = match;
    const value = Number(valueText);
    if (stage === 'toggle') {
      const { settings } = await db.getBankAdministration();
      if (String(settings.id) !== settingsId) return reportError(ctx, { code: 'BANK_TERMS_CHANGED' });
      const label = (value ? 'Открыть ' : 'Закрыть ') + 'новые ' + products[kind];
      return ctx.reply(label + '?', keys([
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

async function showBankStats(ctx) {
  if (!mainAdmin(ctx)) return ctx.reply(errors.BANK_ADMIN_ONLY);
  const { reserve, loans, maturities, flows } = await db.getBankAdministration();
  return ctx.reply([
    '📊 Статистика банка',
    'В резерве — ' + money(reserve.cash),
    'Действующих кредитов — ' + loans.total + ', просрочено — ' + loans.debtors,
    'К выплате за 7 суток — ' + money(BigInt(maturities.principal) + BigInt(maturities.interest)),
    '', 'Операции за 7 / 30 дней',
    ...flows.map(row => sectionTitles[row.type] + ' · ' + money(row.week) + ' / ' + money(row.month)),
  ].join('\n'), keys([adminBack()]));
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
    if (command === 'симуляция' || command === 'статистика') return showBankStats(ctx);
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
  if (payload.startsWith('help_')) return withBank(ctx, () => {
    const section = payload.slice(5);
    return ctx.reply(explanations[section], keys([[btn('⬅️ Назад', 'bank_' + section)]]));
  });
  if (payload.startsWith('choose_')) return chooseBankAmount(ctx, payload.slice(7));
  if (payload.startsWith('input_')) return withBank(ctx, () => replyWithInput(ctx, amountPrompt(payload.slice(6)), 'Сумма в PF'));
  if (payload.startsWith('amount_')) {
    const [, kind, amount] = payload.split('_');
    return quoteBankAction(ctx, kind, amount);
  }
  if (payload === 'admin') return showBankAdmin(ctx);
  if (payload.startsWith('admin_')) return handleBankAdminCallback(ctx, payload);
  return showBank(ctx, payload);
}

module.exports = { showBank, handleBankCommand, handleBankCallback, handleBankAmountReply };
