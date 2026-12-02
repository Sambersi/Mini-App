'use strict';

// Only these projections are available to the web UI. Payloads, charge hashes,
// request hashes and other internal data stay in their source tables.
const sources = {
  messages: ['Сообщения и команды', 'message_log', ['id'], ['ts', 1],
    { user_id: 'Telegram ID', chat_id: 'Чат', chat_title: 'Название чата', is_command: 'Команда (0/1)', message_text: 'Текст' }],
  'legacy-messages': ['Архив сообщений', 'message_logs', ['id'], ['timestamp', 1000],
    { user_id: 'Telegram ID', chat_id: 'Чат', message_text: 'Текст' }],
  'dice-rounds': ['Dice · раунды', 'dice_rounds_log', ['round_id'], ['start_ts', 1],
    { round_id: 'Раунд', chat_id: 'Чат', winner_id: 'Победитель', status: 'Статус', total_bank: 'Банк PF', participants_count: 'Участники' }],
  'dice-bets': ['Dice · ставки', 'dice_bets_log', ['id'], ['ts', 1],
    { round_id: 'Раунд', user_id: 'Telegram ID', chat_id: 'Чат', amount: 'Ставка PF', dice1: 'Кость 1', dice2: 'Кость 2', total_points: 'Очки', is_winner: 'Победа (0/1)', win_amount: 'Выплата PF' }],
  wallet: ['Проводки кошелька', 'wallet_entries', ['id'], null,
    { operation_key: 'Ключ операции', player_id: 'Telegram ID', asset: 'Валюта', bucket: 'Кошелёк', amount: 'Сумма', entry_type: 'Тип' }],
  inventory: ['Проводки инвентаря', 'inventory_entries', ['operation_key'], null,
    { operation_key: 'Ключ операции', player_id: 'Telegram ID', item_code: 'Предмет', amount: 'Количество', entry_type: 'Тип' }],
  operations: ['Квитанции кошелька', 'wallet_operations', ['operation_key'], ['UNIX_TIMESTAMP(created_at)', 1000],
    { operation_key: 'Ключ операции' }],
  'inventory-operations': ['Квитанции инвентаря', 'inventory_operations', ['operation_key'], null,
    { operation_key: 'Ключ операции' }],
  bank: ['Банк', 'bank_journal', ['id'], ['ts', 1],
    { operation_key: 'Ключ операции', player_id: 'Telegram ID', type: 'Тип', cash_delta: 'Изменение кассы PF', reserved_delta: 'Изменение обязательств PF' }],
  'boss-current': ['Босс · текущий урон', 'boss_damage', ['id'], ['timestamp', 1000],
    { user_id: 'Telegram ID', damage: 'Урон' }],
  'boss-history': ['Босс · история урона', 'boss_damage_history', ['boss_id', 'damage_id'], ['timestamp', 1000],
    { boss_id: 'Босс', user_id: 'Telegram ID', damage: 'Урон' }],
  'boss-rewards': ['Босс · награды', 'boss_reward_batches', ['boss_id'], ['settled_ms', 1],
    { boss_id: 'Босс' }],
  'boss-events': ['Босс · события', 'boss_event_receipts', ['event_key'], null,
    { event_key: 'Ключ события' }],
  stars: ['Платежи Stars', 'telegram_payments', ['charge_hash'], ['created_ms', 1],
    { player_id: 'Telegram ID', stars: 'Звёзды', currency: 'Валюта' }],
  'payment-inbox': ['Обработка платежей', 'payment_inbox', ['charge_hash'], ['received_ms', 1],
    { state: 'Состояние', attempts: 'Попытки' }],
  donations: ['История донатов', 'player_donation_events', ['player_id', 'ordinal'], null,
    { player_id: 'Telegram ID', ordinal: 'Номер записи' }],
  partners: ['Заявки партнёров', 'partner_requests', ['id'], ['created_at', 1000],
    { id: 'Заявка', partner_id: 'Telegram ID', request_type: 'Тип', status: 'Статус', prize_type: 'Тип награды', prize_amount: 'Награда' }],
  'partner-decisions': ['Решения по заявкам', 'partner_request_decisions', ['request_id'], null,
    { request_id: 'Заявка', admin_id: 'Telegram ID администратора', decision: 'Решение' }],
  empire: ['Империя · атаки', 'empire_attacks', ['id'], ['timestamp', 1000],
    { attacker_id: 'Атакующий', defender_id: 'Защитник', business_id: 'Бизнес', result: 'Итог', stolen_imp: 'Захвачено IMP' }],
};

function invalidQuery() {
  return Object.assign(new Error('Invalid journal query'), { code: 'INVALID_JOURNAL_QUERY' });
}

function createAdminJournals(runtime) {
  function listAdminJournals() {
    return Object.entries(sources).map(([id, [label, , , time, fields]]) => ({
      id, label, hasTime: Boolean(time), fields,
    }));
  }

  async function getAdminJournalPage(source, query) {
    if (!Object.hasOwn(sources, source)) throw invalidQuery();
    const [, table, keys, time, fields] = sources[source];
    const page = Number(query.page ?? '1');
    if (typeof (query.page ?? '1') !== 'string' || !Number.isInteger(page) || page < 1 || page > 10000) {
      throw invalidQuery();
    }
    const predicates = [];
    const params = [];
    if (query.field !== undefined || query.value !== undefined) {
      const { field, value } = query;
      if (typeof field !== 'string' || !Object.hasOwn(fields, field) ||
          typeof value !== 'string' || !value.trim() || value.length > 191) throw invalidQuery();
      predicates.push(field === 'message_text' ? 'LOCATE(?, message_text) > 0' : field + ' = ?');
      params.push(value.trim());
    }
    for (const [name, operator] of [['fromTs', '>='], ['toTs', '<=']]) {
      if (query[name] === undefined) continue;
      if (!time || typeof query[name] !== 'string' || !/^\d{1,15}$/.test(query[name])) throw invalidQuery();
      predicates.push(time[0] + ' ' + operator + ' ?');
      params.push(Number(query[name]) / time[1]);
    }
    if (query.fromTs !== undefined && query.toTs !== undefined && Number(query.fromTs) > Number(query.toTs)) {
      throw invalidQuery();
    }
    const columns = Object.keys(fields);
    if (time) columns.unshift(time[0] + ' * ' + time[1] + ' AS ts');
    const order = [...(time ? [time[0]] : []), ...keys].map(column => column + ' DESC').join(', ');
    const where = predicates.length ? ' WHERE ' + predicates.join(' AND ') : '';
    const limit = 30;
    const rows = await runtime.many(
      'SELECT ' + columns.join(', ') + ' FROM ' + table + where + ' ORDER BY ' + order +
      ' LIMIT ? OFFSET ?', [...params, limit + 1, (page - 1) * limit],
    );
    return { rows: rows.slice(0, limit), page, hasNext: rows.length > limit && page < 10000 };
  }

  return { listAdminJournals, getAdminJournalPage };
}

module.exports = { createAdminJournals };
