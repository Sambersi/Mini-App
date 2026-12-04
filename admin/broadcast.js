'use strict';
const {Markup} = require('telegraf');
const db = require('../db');
const {isTechAdmin} = require('../src/services/techAccounts');
const {AUDIENCES} = require('../src/services/broadcastDrafts');
const {audienceCounts} = require('../src/services/broadcastContent');
const menus = new Map();
function observe(ctx, message) {
  const state = menus.get(String(ctx.chat.id)) || {};
  state.latest = Math.max(state.latest || 0, message?.message_id || 0);
  menus.set(String(ctx.chat.id), state);
  return state;
}
async function displayPart(ctx, part) {
  const message = await sendPart(ctx.telegram, ctx.chat.id, part);
  observe(ctx, message);
}
const button = (text, data) => Markup.button.callback(text, data);
const date = value => new Date(Number(value)).toLocaleString('ru-RU', {timeZone: 'Europe/Moscow'});
const labels = {text: 'Текст', photo: 'Фото', forward: 'Репост', copy: 'Копия'};
const allowed = ctx => isTechAdmin(ctx.from?.id) && ctx.chat?.type === 'private';
async function actorLabel(name, telegramId) {
  const player = await db.getTechPlayerById(telegramId);
  return name + ' (id: ' + (player?.numeric_id ?? '—') + ')';
}
async function show(ctx, text, rows = []) {
  if (rows.length && !rows.flat().some(item => /^(bc_cancel|bc_stop_|bc_report_)/.test(item.callback_data || ''))) {
    rows = [...rows, [button('Отменить создание', 'bc_cancel')]];
  }
  const options = Markup.inlineKeyboard(rows);
  const state = observe(ctx, ctx.message || ctx.callbackQuery?.message);
  state.text = text;
  state.rows = rows;
  const menuId = state.menuId || ctx.callbackQuery?.message?.message_id;
  state.menuId = menuId;
  if (menuId && state.latest - menuId <= 2) {
    try { return await ctx.telegram.editMessageText(ctx.chat.id, menuId, undefined, text, options); }
    catch (error) {
      if (/message is not modified/i.test(error.response?.description || '')) return;
    }
  }
  if (menuId) { try { await ctx.telegram.deleteMessage(ctx.chat.id, menuId); } catch {} }
  const message = await ctx.reply(text, options);
  state.menuId = message?.message_id;
  observe(ctx, message);
  return message;
}
async function sendPart(telegram, targetId, part) {
  if (part.type === 'text') return telegram.sendMessage(targetId, part.text, {entities: part.entities});
  if (part.type === 'photo') return telegram.sendPhoto(targetId, part.fileId, {caption: part.caption, caption_entities: part.entities});
  if (part.type === 'forward') return telegram.forwardMessage(targetId, part.chatId, part.messageId);
  return telegram.copyMessage(targetId, part.chatId, part.messageId);
}
async function home(ctx) {
  if (!allowed(ctx)) return false;
  const editor = await db.getBroadcastEditor(ctx.from.id);
  const rows = [[button('Создать выпуск', 'bc_new')]];
  if (editor) rows.push([button('Продолжить черновик', 'bc_editor')]);
  rows.push([button('Последние черновики и тексты', 'bc_drafts_0')], [button('Последние рассылки', 'bc_runs_0')], [button('В техпанель', 'tech_admin_panel')]);
  return show(ctx, '📢 Рассылка\n\nСобери выпуск, выберите аудиторию и откройте предпросмотр. Сейчас доставка ограничена тестовыми получателями.', rows);
}
async function editorView(ctx) {
  const editor = await db.getBroadcastEditor(ctx.from.id);
  if (!editor) return home(ctx);
  const rows = [[button('Добавить текст', 'bc_input_text'), button('Добавить фото', 'bc_input_photo')], [button('Добавить репост', 'bc_input_forward'), button('Добавить копию', 'bc_input_copy')]];
  editor.data.parts.forEach((part, index) => rows.push([button((index + 1) + '. ' + labels[part.type] + ' ' + (part.text || part.caption || '').slice(0, 25), 'bc_part_' + index)]));
  rows.push([button('Название выпуска', 'bc_input_name')], [button('Выбрать аудиторию', 'bc_audience')], [button('Предпросмотр и запуск рассылки', 'bc_preview')], [button('Закрыть, сохранив черновик', 'bc_close')]);
  return show(ctx, (editor.data.name || 'Выпуск без названия') + '\n\nАвтор — ' + await actorLabel(editor.actor_name, editor.actor_id) + '\nИзменён — ' + date(editor.updated_ms) + '\nАудитория — ' + AUDIENCES[editor.data.audience] + '\nЭлементов — ' + editor.data.parts.length, rows);
}
async function summary(ctx) {
  const editor = await db.getBroadcastEditor(ctx.from.id), preview = editor?.preview;
  if (!preview || String(preview.revision) !== String(editor.revision)) throw new Error('Откройте новый предпросмотр.');
  const rows = [[button('Все выбранные люди и чаты', 'bc_targets_0')], [button('Фактические тестовые получатели', 'bc_testtargets_0')]];
  if (db.startBroadcastRun && preview.testTargets.length) rows.push([button('Запуск рассылки', 'bc_send_' + preview.nonce)]);
  rows.push([button('Редактировать', 'bc_editor')]);
  return show(ctx, (preview.data.name || 'Выпуск без названия') + '\n\nПредпросмотр:\nВыбранная аудитория\n- ' + audienceCounts(preview.targets) + '\nФактическая тестовая доставка\n- ' + audienceCounts(preview.testTargets) + '\nСообщений получателю — ' + preview.data.parts.length, rows);
}
async function showDrafts(ctx, page = 0) {
  const drafts = await db.listBroadcastDrafts(ctx.from.id, page);
  const rows = drafts.map(draft => [button((require('../src/services/broadcastDrafts').readJson(draft.payload).name || date(draft.updated_ms)) + ' · ' + draft.actor_name.slice(0, 20), 'bc_open_' + draft.id), button('🗑', 'bc_delete_' + draft.id + ':' + page)]);
  if (page) rows.push([button('Предыдущие', 'bc_drafts_' + (page - 1))]);
  if (drafts.length === 8) rows.push([button('Следующие', 'bc_drafts_' + (page + 1))]);
  rows.push([button('В рассылку', 'bc_home')]);
  return show(ctx, 'Черновики. Нажмите выпуск для предпросмотра, затем выберите запуск или редактирование.', rows);
}

async function handleBroadcastCallback(ctx) {
  const data = ctx.callbackQuery?.data;
  if (!data?.startsWith('bc_')) return false;
  if (!allowed(ctx)) { await ctx.answerCbQuery('Нет доступа.', {show_alert: true}); return true; }
  if (!data.startsWith('bc_delete_')) await ctx.answerCbQuery();
  try {
    if (data === 'bc_home') { await home(ctx); return true; }
    if (data === 'bc_new') {
      await db.createBroadcastDraft(ctx.from.id, ctx.from.username || ctx.from.first_name || String(ctx.from.id));
      await editorView(ctx); return true;
    }
    if (data === 'bc_close' || data === 'bc_cancel') { await closeBroadcastCreation(ctx); return true; }
    if (data.startsWith('bc_delete_')) {
      const [id, page] = data.slice(10).split(':');
      await db.deleteBroadcastDraft(ctx.from.id, id);
      await ctx.answerCbQuery('Черновик удалён');
      await showDrafts(ctx, Number(page) || 0);
      return true;
    }
    if (data.startsWith('bc_runs_') || /^bc_(run|stop|report|reuse|send)_/.test(data)) {
      if (db.startBroadcastRun) await require('./broadcastDelivery').handleDeliveryCallback(ctx);
      else await show(ctx, 'Отправленных выпусков пока нет.', [[button('В рассылку', 'bc_home')]]);
      return true;
    }
    if (data.startsWith('bc_drafts_')) {
      await showDrafts(ctx, Math.max(0, Number(data.slice(10)) || 0)); return true;
    }
    if (data.startsWith('bc_open_') || data.startsWith('bc_clone_')) {
      const source = await db.getBroadcastDraft(ctx.from.id, data.slice(data.startsWith('bc_open_') ? 8 : 9));
      if (!source) throw new Error('Черновик не найден.');
      if (data.startsWith('bc_clone_')) {
        await db.createBroadcastDraft(ctx.from.id, ctx.from.username || ctx.from.first_name || String(ctx.from.id), source.data, source.id);
        await editorView(ctx);
      } else {
        await db.createBroadcastDraft(ctx.from.id, ctx.from.username || ctx.from.first_name || String(ctx.from.id), source.data, source.id);
        await db.setBroadcastInput(ctx.from.id, 'idle');
        const preview = await db.prepareBroadcastPreview(ctx.from.id);
        for (const part of preview.data.parts) await displayPart(ctx, part);
        await db.saveBroadcastPreview(ctx.from.id, preview);
        await summary(ctx);
      }
      return true;
    }
    if (data === 'bc_editor') { await db.setBroadcastInput(ctx.from.id, 'idle'); await editorView(ctx); return true; }
    if (data === 'bc_preview') {
      await db.setBroadcastInput(ctx.from.id, 'idle');
      const preview = await db.prepareBroadcastPreview(ctx.from.id);
      for (const part of preview.data.parts) await displayPart(ctx, part);
      await db.saveBroadcastPreview(ctx.from.id, preview);
      await summary(ctx); return true;
    }
    if (data === 'bc_summary') { await summary(ctx); return true; }
    const editor = await db.getBroadcastEditor(ctx.from.id);
    if (!editor) throw new Error('Сначала создайте черновик.');
    if (/^bc_(testtargets|targets)_/.test(data)) {
      if (!editor.preview) throw new Error('Откройте новый предпросмотр.');
      const test = data.startsWith('bc_testtargets_'), list = test ? editor.preview.testTargets : editor.preview.targets;
      const page = Math.max(0, Number(data.split('_').at(-1)) || 0), start = page * 15, prefix = test ? 'bc_testtargets_' : 'bc_targets_';
      const text = list.slice(start, start + 15).map((chat, i) => (start + i + 1) + '. ' + chat.title.slice(0, 100) + ' [' + chat.chat_id + '] · ' + chat.type + (chat.available == null ? ' · доступность уточняется при отправке' : '')).join('\n');
      const rows = [];
      if (page) rows.push([button('Предыдущие', prefix + (page - 1))]);
      if (start + 15 < list.length) rows.push([button('Следующие', prefix + (page + 1))]);
      rows.push([button('К предпросмотру', 'bc_summary')]);
      await show(ctx, 'Получателей — ' + list.length + '\n' + text, rows); return true;
    }
    if (data === 'bc_audience') {
      await show(ctx, 'Выберите аудиторию', Object.entries(AUDIENCES).map(([key, title]) => [button(title, 'bc_aud_' + key)])); return true;
    }
    if (data.startsWith('bc_aud_')) {
      editor.data.audience = data.slice(7);
      await db.updateBroadcastDraft(ctx.from.id, editor.id, editor.revision, editor.data);
      await editorView(ctx); return true;
    }
    if (data.startsWith('bc_input_')) {
      const mode = data.slice(9);
      await db.setBroadcastInput(ctx.from.id, mode);
      if (mode === 'name') { await show(ctx, 'Введите название выпуска до 80 символов. /empty — убрать название.', [[button('Отмена', 'bc_editor')]]); return true; }
      await show(ctx, mode === 'photo' ? 'Отправьте фото с подписью.' : mode === 'text' ? 'Отправьте текст новой части.' : 'Перешлите сообщение или пост канала в этот чат.', [[button('Отмена', 'bc_editor')]]); return true;
    }
    const partAction = /^bc_(part|edit|up|down|remove)_(\d+)$/.exec(data);
    if (partAction) {
      const action = partAction[1], index = Number(partAction[2]), part = editor.data.parts[index];
      if (!part) throw new Error('Часть не найдена.');
      if (action === 'part') {
        await displayPart(ctx, part);
        const rows = [];
        if (['text', 'photo'].includes(part.type)) rows.push([button('Редактировать текст / подпись', 'bc_edit_' + index)]);
        if (index) rows.push([button('Поднять выше', 'bc_up_' + index)]);
        if (index + 1 < editor.data.parts.length) rows.push([button('Опустить ниже', 'bc_down_' + index)]);
        rows.push([button('Удалить часть', 'bc_remove_' + index)], [button('В черновик', 'bc_editor')]);
        await show(ctx, 'Часть ' + (index + 1), rows); return true;
      }
      if (action === 'edit') {
        if (!['text', 'photo'].includes(part.type)) throw new Error('Эту часть можно заменить новым сообщением.');
        await db.setBroadcastInput(ctx.from.id, 'edit', index);
        await show(ctx, 'Отправьте новый текст или подпись. Для пустой подписи фото отправьте /empty.', [[button('Отмена', 'bc_editor')]]); return true;
      }
      if (action === 'remove') editor.data.parts.splice(index, 1);
      else {
        const next = index + (action === 'up' ? -1 : 1);
        if (!editor.data.parts[next]) throw new Error('Невозможно переместить часть.');
        [editor.data.parts[index], editor.data.parts[next]] = [editor.data.parts[next], editor.data.parts[index]];
      }
      await db.updateBroadcastDraft(ctx.from.id, editor.id, editor.revision, editor.data);
      await editorView(ctx); return true;
    }
    throw new Error('Откройте актуальный черновик.');
  } catch (error) { await ctx.reply(error.code === 'BROADCAST_ACCESS' ? 'Нет доступа.' : 'Не удалось выполнить действие. ' + (/^[А-ЯЁа-яё]/.test(error.message || '') ? error.message.slice(0, 200) : 'Повторите действие или проверьте источник сообщения.')); }
  return true;
}
async function handleBroadcastMessage(ctx) {
  if (!allowed(ctx)) return false;
  const editor = await db.getBroadcastEditor(ctx.from.id), message = ctx.message;
  if (!editor || !message) return false;
  if (message.text?.toLowerCase() === 'отмена' || message.text === '/cancel') { await closeBroadcastCreation(ctx); return true; }
  if (editor.mode === 'idle') return false;
  observe(ctx, message);
  try {
    if (editor.mode === 'name') {
      if (!message.text || message.text.length > 80) throw new Error('Введите название до 80 символов.');
      editor.data.name = message.text === '/empty' ? '' : message.text.trim();
    } else if (editor.mode === 'edit') {
      const old = editor.data.parts[editor.partIndex];
      if (!old || !message.text) throw new Error('Отправьте текст.');
      const text = message.text === '/empty' && old.type === 'photo' ? '' : message.text;
      editor.data.parts[editor.partIndex] = {...old, [old.type === 'photo' ? 'caption' : 'text']: text, entities: text ? message.entities : undefined};
    } else {
      let part;
      if (editor.mode === 'text') {
        if (!message.text) throw new Error('Отправьте текстовое сообщение.');
        part = {type: 'text', text: message.text, entities: message.entities};
      } else if (editor.mode === 'photo') {
        if (!message.photo?.length) throw new Error('Отправьте фото.');
        part = {type: 'photo', fileId: message.photo.at(-1).file_id, caption: message.caption || '', entities: message.caption_entities};
      } else {
        if (message.has_protected_content) throw new Error('Это сообщение защищено от пересылки.');
        part = {type: editor.mode, chatId: String(ctx.chat.id), messageId: message.message_id};
      }
      editor.data.parts.push(part);
    }
    await db.updateBroadcastDraft(ctx.from.id, editor.id, editor.revision, editor.data);
    await db.setBroadcastInput(ctx.from.id, 'idle');
    await editorView(ctx);
  } catch (error) { await ctx.reply(/^[А-ЯЁа-яё]/.test(error.message || '') ? error.message.slice(0, 200) : 'Не удалось сохранить часть. Повторите ввод.'); }
  return true;
}
async function closeBroadcastCreation(ctx, notify = true) {
  if (!allowed(ctx)) return;
  await db.closeBroadcastEditor(ctx.from.id);
  const state = menus.get(String(ctx.chat.id));
  const menuId = state?.menuId || ctx.callbackQuery?.message?.message_id;
  if (menuId) {
    try { await ctx.telegram.editMessageReplyMarkup(ctx.chat.id, menuId, undefined, {inline_keyboard: []}); } catch {}
  }
  menus.delete(String(ctx.chat.id));
  if (notify) await ctx.reply('Создание рассылки отменено. Черновик сохранён в списке.');
}
module.exports = {showBroadcast: home, handleBroadcastCallback, handleBroadcastMessage, sendPart, allowed, show, date, button, actorLabel, closeBroadcastCreation};
