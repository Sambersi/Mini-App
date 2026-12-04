'use strict';

const {randomUUID} = require('node:crypto');
const {isTechAdmin} = require('./techAccounts');
const {compileBroadcast} = require('./broadcastContent');

const AUDIENCES = Object.freeze({
  private: 'Личные чаты',
  groups: 'Публичные чаты и беседы',
  combined: 'Публичные + личные',
  all: 'Все чаты, включая каналы',
  official: 'Только официальные игровые чаты',
});
const OFFICIAL_KEYS = ['DICE_CHAT_ID', 'GUESS_NUMBER_CHAT_ID', 'ALLOWED_CHAT_ID'];
const LOG_KEYS = ['LOG_CHAT_ID', 'LOG_CHAT_T_ID', 'LOG_CHAT_PROMO_ID', 'LOG_GIVE_CHAT_ID', 'LOG_TAKE_CHAT_ID', 'LOG_ADMIN_CHAT_ID', 'DONATION_LOGS_CHAT_ID'];
const envIds = (keys, env = process.env) => keys.map(key => String(env[key] || '').trim()).filter(id => /^-?\d+$/.test(id));
const readJson = value => typeof value === 'string' ? JSON.parse(value) : value;

function authorize(actorId) {
  if (!isTechAdmin(actorId)) throw Object.assign(new Error('Нет доступа.'), {code: 'BROADCAST_ACCESS'});
}
function validateParts(parts) {
  if (!Array.isArray(parts) || parts.length > 30) throw new Error('В выпуске допускается до 30 частей.');
  for (const part of parts) {
    if (part.type === 'text' && (typeof part.text !== 'string' || !part.text.trim() || part.text.length > 4096)) throw new Error('Текст должен содержать от 1 до 4096 символов.');
    if (part.type === 'photo' && (typeof part.fileId !== 'string' || !part.fileId || String(part.caption || '').length > 1024)) throw new Error('Некорректное фото или подпись.');
    if (['forward', 'copy'].includes(part.type) && (!/^-?\d+$/.test(String(part.chatId)) || !Number.isSafeInteger(part.messageId))) throw new Error('Некорректный источник сообщения.');
    if (!['text', 'photo', 'forward', 'copy'].includes(part.type)) throw new Error('Неподдерживаемая часть выпуска.');
  }
}

function createBroadcastDrafts(runtime, {runTransaction, now = Date.now}) {
  const api = {
    async observeBroadcastChat(chat, available = true) {
      if (!chat || !['private', 'group', 'supergroup', 'channel'].includes(chat.type)) return;
      await runtime.execute('INSERT INTO broadcast_chats(chat_id,type,title,available,updated_ms) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE type=VALUES(type),title=VALUES(title),available=VALUES(available),updated_ms=VALUES(updated_ms)',
        [String(chat.id), chat.type, chat.title || chat.first_name || chat.username || String(chat.id), available, now()]);
    },
    async getBroadcastEditor(actorId) {
      authorize(actorId);
      const session = await runtime.one('SELECT * FROM broadcast_editor_sessions WHERE actor_id=?', [String(actorId)]);
      if (!session?.draft_id) return null;
      const draft = await api.getBroadcastDraft(actorId, session.draft_id);
      return draft ? {...draft, mode: session.mode, partIndex: session.part_index, preview: session.preview_json ? readJson(session.preview_json) : null} : null;
    },
    async getBroadcastDraft(actorId, id) {
      authorize(actorId);
      const row = await runtime.one('SELECT * FROM broadcast_drafts WHERE id=?', [id]);
      return row ? {...row, data: readJson(row.payload)} : null;
    },
    async createBroadcastDraft(actorId, actorName, data = {audience: 'private', parts: []}, sourceId = null) {
      authorize(actorId);
      validateParts(data.parts);
      if (!Object.hasOwn(AUDIENCES, data.audience)) throw new Error('Выберите аудиторию.');
      const id = randomUUID();
      await runTransaction(async () => {
        await runtime.execute('INSERT INTO broadcast_drafts(id,actor_id,actor_name,source_id,payload,created_ms,updated_ms) VALUES (?,?,?,?,?,?,?)', [id, String(actorId), actorName, sourceId, JSON.stringify(data), now(), now()]);
        await runtime.execute("INSERT INTO broadcast_editor_sessions(actor_id,draft_id,mode) VALUES (?,?,'idle') ON DUPLICATE KEY UPDATE draft_id=VALUES(draft_id),mode='idle',part_index=NULL,preview_json=NULL", [String(actorId), id]);
      });
      return id;
    },
    async updateBroadcastDraft(actorId, id, revision, data) {
      authorize(actorId);
      validateParts(data.parts);
      if (!Object.hasOwn(AUDIENCES, data.audience)) throw new Error('Выберите аудиторию.');
      return runTransaction(async () => {
        const result = await runtime.execute('UPDATE broadcast_drafts SET payload=?,revision=revision+1,updated_ms=? WHERE id=? AND actor_id=? AND revision=?', [JSON.stringify(data), now(), id, String(actorId), revision]);
        if (!result.changes) throw new Error('Черновик уже изменён. Откройте его заново.');
        await runtime.execute('UPDATE broadcast_editor_sessions SET preview_json=NULL WHERE actor_id=? AND draft_id=?', [String(actorId), id]);
      });
    },
    async setBroadcastInput(actorId, mode, partIndex = null) {
      authorize(actorId);
      if (!['idle', 'text', 'photo', 'forward', 'copy', 'edit', 'name'].includes(mode)) throw new Error('Некорректный ввод.');
      await runtime.execute('UPDATE broadcast_editor_sessions SET mode=?,part_index=?,preview_json=NULL WHERE actor_id=?', [mode, partIndex, String(actorId)]);
    },
    async closeBroadcastEditor(actorId) {
      authorize(actorId);
      await runtime.execute('DELETE FROM broadcast_editor_sessions WHERE actor_id=?', [String(actorId)]);
    },
    async deleteBroadcastDraft(actorId, id) {
      authorize(actorId);
      await runTransaction(async () => {
        await runtime.one('SELECT id FROM broadcast_drafts WHERE id=? FOR UPDATE', [id]);
        await runtime.execute('DELETE FROM broadcast_editor_sessions WHERE draft_id=?', [id]);
        await runtime.execute('DELETE FROM broadcast_drafts WHERE id=?', [id]);
      });
    },
    async listBroadcastDrafts(actorId, page = 0) {
      authorize(actorId);
      const offset = Math.max(0, Math.trunc(Number(page) || 0)) * 8;
      return runtime.many('SELECT id,actor_id,actor_name,updated_ms,payload,source_id FROM broadcast_drafts ORDER BY updated_ms DESC,id LIMIT 8 OFFSET ' + offset);
    },
    async getBroadcastAudience(actorId, audience) {
      authorize(actorId);
      if (!Object.hasOwn(AUDIENCES, audience)) throw new Error('Выберите аудиторию.');
      const chats = await runtime.many('SELECT * FROM broadcast_chats');
      const byId = new Map(chats.map(chat => [chat.chat_id, chat]));
      const legacy = await runtime.many('SELECT chat_id FROM chats');
      for (const chat of legacy) {
        const id = String(chat.chat_id);
        if (!byId.has(id)) byId.set(id, {chat_id: id, type: id.startsWith('-') ? 'supergroup' : 'private', title: id, available: null});
      }
      const players = await runtime.many('SELECT telegram_id,display_name FROM players WHERE archived_at_ms IS NULL AND registered=1');
      for (const player of players) {
        if (!byId.has(player.telegram_id)) byId.set(player.telegram_id, {chat_id: player.telegram_id, type: 'private', title: player.display_name, available: null});
      }
      const official = new Set(envIds(OFFICIAL_KEYS));
      for (const id of official) if (!byId.has(id)) byId.set(id, {chat_id: id, type: 'supergroup', title: id, available: null});
      const selected = [...byId.values()].filter(chat => {
        if (Number(chat.available) === 0 && chat.available !== null) return false;
        if (audience === 'official') return official.has(chat.chat_id);
        if (audience === 'private') return chat.type === 'private';
        if (audience === 'groups') return ['group', 'supergroup'].includes(chat.type);
        if (audience === 'combined') return chat.type !== 'channel';
        return true;
      });
      return selected.sort((a, b) => a.chat_id.localeCompare(b.chat_id));
    },
    async getBroadcastTestAllowlist(actorId) {
      authorize(actorId);
      const player = await runtime.one('SELECT telegram_id FROM players WHERE numeric_id=732 AND archived_at_ms IS NULL');
      const ids = [...String(process.env.ADMIN_IDS || '').split(',').map(id => id.trim()).filter(Boolean), ...envIds(LOG_KEYS)];
      if (player) ids.push(player.telegram_id);
      return [...new Set(ids)];
    },
    async prepareBroadcastPreview(actorId) {
      authorize(actorId);
      const editor = await api.getBroadcastEditor(actorId);
      if (!editor || !editor.data.parts.length) throw new Error('Добавьте содержимое выпуска.');
      validateParts(editor.data.parts);
      const targets = await api.getBroadcastAudience(actorId, editor.data.audience);
      const allowlist = await api.getBroadcastTestAllowlist(actorId);
      // Test recipients are selected explicitly for this development release.
      // Category filtering still applies, while configured log chats are known destinations.
      const testTargets = allowlist.map(id => targets.find(chat => chat.chat_id === id) || {
        chat_id: id, type: id.startsWith('-') ? 'supergroup' : 'private', title: id, available: null,
      }).filter(chat => {
        const audience = editor.data.audience;
        if (audience === 'private') return chat.type === 'private';
        if (audience === 'groups') return chat.type !== 'private' && chat.type !== 'channel';
        if (audience === 'official') return envIds(OFFICIAL_KEYS).includes(chat.chat_id);
        return audience === 'all' || chat.type !== 'channel';
      });
      return {id: editor.id, revision: editor.revision, nonce: randomUUID(), createdMs: now(), targets, testTargets, data: compileBroadcast(editor.data)};
    },
    async saveBroadcastPreview(actorId, preview) {
      authorize(actorId);
      await runTransaction(async () => {
        const editor = await runtime.one('SELECT revision FROM broadcast_drafts WHERE id=? AND actor_id=? FOR UPDATE', [preview.id, String(actorId)]);
        if (!editor || String(editor.revision) !== String(preview.revision)) throw new Error('Черновик изменён, повторите предпросмотр.');
        await runtime.execute('UPDATE broadcast_editor_sessions SET mode=\'idle\',preview_json=? WHERE actor_id=? AND draft_id=?', [JSON.stringify(preview), String(actorId), preview.id]);
      });
    },
  };
  return api;
}

module.exports = {createBroadcastDrafts, AUDIENCES, authorize, validateParts, LOG_KEYS, OFFICIAL_KEYS, readJson};
