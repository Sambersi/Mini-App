'use strict';
const db = require('../db');
const {sendPart, show, date, button, allowed, actorLabel} = require('./broadcast');

const {states,recipientResults,reportText}=require('../src/services/broadcastReport');

async function sendReport(telegram, actorId, run) {
  if (!require('../src/services/techAccounts').isTechAdmin(actorId)) return;
  return telegram.sendDocument(actorId, {source: Buffer.from(reportText(run), 'utf8'), filename: 'broadcast-' + run.id + '.txt'});
}
async function runView(ctx, id) {
  const run = await db.getBroadcastRun(ctx.from.id, id);
  if (!run) throw new Error('Выпуск не найден.');
  const results = recipientResults(run), rows = [[button('Обновить', 'bc_run_' + id)]];
  const author = await actorLabel(run.author_name, run.author_id);
  const confirmer = run.confirmed_by === run.author_id && run.confirmed_name === run.author_name
    ? author : await actorLabel(run.confirmed_name, run.confirmed_by);
  if (['queued', 'running', 'stopping'].includes(run.state)) rows.push([button('Остановить рассылку', 'bc_stop_' + id)]);
  rows.push([button('Скачать TXT-отчёт', 'bc_report_' + id)], [button('Содержимое и новая редакция', 'bc_reuse_' + id)], [button('К истории', 'bc_runs_0')]);
  return show(ctx, 'Рассылка от ' + date(run.created_ms) + '\n\nАвтор — ' + author + '\nПодтвердил — ' + confirmer +
    '\nСостояние — ' + states[run.state] + '\nПолучателей — ' + results.length + '\nПолностью отправлено — ' + results.filter(item => item.sent === run.data.data.parts.length).length +
    '\nЧастей отправлено — ' + run.deliveries.filter(item => item.state === 'sent').length + '/' + run.deliveries.length +
    (run.deliveries.some(item => item.state === 'inflight' && item.error_code === 'WAITING_429') ? '\nОжидание лимита Telegram, затем повтор отправки.' : '') +
    (run.stopped_by ? '\nОстановил — ' + run.stopped_by : ''), rows);
}
async function deliver(ctx, id) {
  let lastProgress = 0;
  const send = async (target, part) => {
    let timer;
    try {
      return await Promise.race([sendPart(ctx.telegram, target, part), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('DELIVERY_TIMEOUT')), 30000);
      })]);
    } finally { clearTimeout(timer); }
  };
  try {
    await db.processBroadcastRun(id, {send, onProgress: async () => {
      if (Date.now() - lastProgress < 10000 || !allowed(ctx)) return;
      lastProgress = Date.now();
      try { await runView(ctx, id); } catch {}
    }});
  } catch (error) { console.error('[BROADCAST_WORKER]', error.code || error.name); }
  if (allowed(ctx)) {
    try {
      const run = await db.getBroadcastRun(ctx.from.id, id);
      await ctx.reply((run.state === 'completed' ? '🔴 ' : '') + 'Рассылка — ' + states[run.state]);
      await sendReport(ctx.telegram, ctx.from.id, run);
      if (run.stopped_by && run.stopped_by !== String(ctx.from.id)) await sendReport(ctx.telegram, run.stopped_by, run);
    } catch (error) { console.error('[BROADCAST_REPORT]', error.code || error.name); }
  }
}
async function handleDeliveryCallback(ctx) {
  if (!allowed(ctx)) return;
  const data = ctx.callbackQuery.data;
  if (data.startsWith('bc_runs_')) {
    const page = Math.max(0, Number(data.slice(8)) || 0), runs = await db.listBroadcastRuns(ctx.from.id, page);
    const rows = runs.map(run => [button((require('../src/services/broadcastDrafts').readJson(run.snapshot).data.name || date(run.created_ms)) + ' · ' + run.author_name.slice(0, 15) + ' · ' + states[run.state], 'bc_run_' + run.id)]);
    if (page) rows.push([button('Предыдущие', 'bc_runs_' + (page - 1))]);
    if (runs.length === 8) rows.push([button('Следующие', 'bc_runs_' + (page + 1))]);
    rows.push([button('В рассылку', 'bc_home')]);
    return show(ctx, runs.length ? 'История запущенных рассылок' : 'Запущенных рассылок пока нет. Сохранённые тексты и предпросмотры находятся в черновиках.', rows);
  }
  if (data.startsWith('bc_send_')) {
    const id = await db.startBroadcastRun(ctx.from.id, ctx.from.username || ctx.from.first_name || String(ctx.from.id), data.slice(8));
    void deliver(ctx, id);
    await runView(ctx, id);
    return;
  }
  const match = /^bc_(run|stop|report|reuse)_([a-f0-9-]{36})$/.exec(data);
  if (!match) throw new Error('Откройте актуальный выпуск.');
  const id = match[2];
  if (match[1] === 'stop') {
    await db.stopBroadcastRun(ctx.from.id, id);
    await runView(ctx, id);
    const run = await db.getBroadcastRun(ctx.from.id, id);
    if (run.state === 'stopped') await sendReport(ctx.telegram, ctx.from.id, run);
    return;
  }
  if (match[1] === 'report') return sendReport(ctx.telegram, ctx.from.id, await db.getBroadcastRun(ctx.from.id, id));
  if (match[1] === 'reuse') {
    const run = await db.getBroadcastRun(ctx.from.id, id);
    if (!run) throw new Error('Выпуск не найден.');
    await ctx.reply('Автор — ' + run.author_name + '\nОтправка — ' + date(run.created_ms));
    for (const part of run.data.data.parts) await sendPart(ctx.telegram, ctx.chat.id, part);
    await db.createBroadcastDraft(ctx.from.id, ctx.from.username || ctx.from.first_name || String(ctx.from.id), run.data.data, id);
    return show(ctx, 'Редакция сохранена. Откройте её для изменений.', [[button('Редактировать', 'bc_editor')]]);
  }
  return runView(ctx, id);
}
async function recoverAndReport(telegram) {
  const recovered = await db.recoverBroadcastRuns();
  const admins = String(process.env.ADMIN_IDS || '').split(',').map(id => id.trim()).filter(Boolean);
  if (!admins.length) return;
  for (const id of recovered) {
    const run = await db.getBroadcastRun(admins[0], id);
    const recipient = admins.includes(run.confirmed_by) ? run.confirmed_by : admins[0];
    await sendReport(telegram, recipient, run);
  }
}
module.exports = {handleDeliveryCallback, reportText, recipientResults, sendReport, recoverAndReport};
