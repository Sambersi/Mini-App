'use strict';
const date=value=>new Date(Number(value)).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const states = {queued: 'Ожидает запуска', running: 'Отправляется', stopping: 'Останавливается', stopped: 'Остановлена', interrupted: 'Прервана', completed: 'Завершена',
  pending: 'Ожидает', inflight: 'Запрос выполняется', sent: 'Отправлено', failed: 'Ошибка', unknown: 'Результат неизвестен', skipped: 'Пропущено'};

function recipientResults(run) {
  return run.data.testTargets.map(target => {
    const parts = run.deliveries.filter(item => item.target_id === target.chat_id);
    const sent = parts.filter(item => item.state === 'sent').length;
    let status = 'Пропущено';
    if (sent === run.data.data.parts.length) status = 'Доставлен весь выпуск';
    else if (parts.some(item => item.state === 'unknown')) status = 'Есть неизвестный результат';
    else if (sent) status = 'Доставлена часть выпуска';
    else if (parts.some(item => item.state === 'failed')) status = 'Ошибка доставки';
    else if (parts.some(item => ['pending', 'inflight'].includes(item.state))) status = 'Ожидает результата';
    return {target, parts, sent, status};
  });
}
function reportText(run) {
  const results = recipientResults(run);
  const lines = ['Отчёт о рассылке ' + run.id, 'Название — ' + (run.data.data.name || 'Без названия'),
    'Состояние — ' + states[run.state], 'Автор — ' + run.author_name + ' [' + run.author_id + ']',
    'Подтвердил — ' + run.confirmed_name + ' [' + run.confirmed_by + ']', 'Начало — ' + date(run.created_ms),
    'Завершение — ' + (run.finished_ms ? date(run.finished_ms) : 'в процессе'),
    'Остановил — ' + (run.stopped_by || '—'), 'Время остановки — ' + (run.stopped_ms ? date(run.stopped_ms) : '—'),
    'Аудитория — ' + run.data.data.audience, 'Выбрано целей — ' + run.data.targets.length,
    'Тестовых получателей — ' + results.length,
    'Весь выпуск отправлен — ' + results.filter(item => item.sent === run.data.data.parts.length).length,
    'Частично отправлен — ' + results.filter(item => item.sent > 0 && item.sent < run.data.data.parts.length).length,
    'Неизвестный результат — ' + results.filter(item => item.parts.some(part => part.state === 'unknown')).length,
    'Ошибка — ' + results.filter(item => item.parts.some(part => part.state === 'failed')).length,
    'Пропущенные части — ' + run.deliveries.filter(item => item.state === 'skipped').length,
    '', 'Telegram подтвердил приём отправленных сообщений. Прочтение получателем неизвестно.', '', 'СОДЕРЖАНИЕ ВЫПУСКА'];
  run.data.data.parts.forEach((part, index) => {
    lines.push('', 'Часть ' + (index + 1) + ' — ' + part.type);
    if (part.type === 'text') lines.push(part.text);
    if (part.type === 'photo') lines.push('Фото file_id — ' + part.fileId, part.caption || '');
    if (['copy', 'forward'].includes(part.type)) lines.push('Источник — чат ' + part.chatId + ', сообщение ' + part.messageId);
  });
  lines.push('', 'РЕЗУЛЬТАТЫ ПО ПОЛУЧАТЕЛЯМ');
  for (const result of results) {
    lines.push('', result.target.title + ' [' + result.target.chat_id + '] · ' + result.target.type,
      result.status + ' · частей отправлено ' + result.sent + '/' + run.data.data.parts.length);
    for (const part of result.parts) lines.push('  Часть ' + (Number(part.part_index) + 1) + ' — ' + states[part.state] +
      ' · ' + (part.finished_ms ? date(part.finished_ms) : '—') + ' · message_id ' + (part.message_id || '—') + ' · причина ' + (part.error_code || '—'));
  }
  return lines.join('\r\n');
}

module.exports={states,recipientResults,reportText};
