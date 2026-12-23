'use strict';
const fs = require('node:fs');
const path = require('node:path');

function extract(data, chatId, author, since, captures = []) {
  const start = Date.parse(since);
  if (!/^-100\d+$/.test(chatId) || !/^\d+$/.test(author) ||
      !/(Z|[+-]\d\d:\d\d)$/.test(since) || !Number.isFinite(start)) throw Error('filters');
  const chats = (data.chats?.list ?? [data]).filter(c =>
    [chatId, chatId.slice(4)].includes(String(c.id)) && !/personal|bot_chat/.test(c.type));
  if (chats.length !== 1) throw Error('chat');
  const emoji = new Map(), drafts = new Map();
  const resolved = new Map(), dates = new Map();
  const messages = chats[0].messages.filter(m => m.type === 'message' && m.from_id === 'user' + author);
  for (const m of messages) dates.set(m.date_unixtime, (dates.get(m.date_unixtime) || 0) + 1);
  const content = m => m.rich_message?.blocks ?? (m.text_entities?.length ? m.text_entities : m.text);
  for (const m of messages) {
    if (Number(m.date_unixtime) * 1000 < start || dates.get(m.date_unixtime) !== 1) continue;
    const matches = captures.filter(r => String(r.date) === m.date_unixtime);
    if (matches.length !== 1) continue;
    const icons = [];
    JSON.stringify(content(m), (_, v) => {
      if (v?.type === 'custom_emoji') icons.push(v);
      return v;
    });
    if (icons.length !== matches[0].ids.length) continue;
    icons.forEach((icon, i) => {
      const id = matches[0].ids[i];
      if (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)) return;
      resolved.set(icon, id);
      const file = icon.document_id;
      if (!/^stickers\//.test(file)) return;
      if (resolved.has(file) && resolved.get(file) !== id) throw Error('conflicting IDs');
      resolved.set(file, id);
    });
  }
  let selected = 0, empty = 0, unresolved = 0;
  for (const m of messages) {
    if (!/^\d+$/.test(m.date_unixtime)) throw Error('date');
    if (Number(m.date_unixtime) * 1000 < start) continue;
    selected++;
    const raw = content(m);
    function normalize(p) {
      if (typeof p === 'string') return {type:'plain', text:p};
      if (p.type === 'divider') return p;
      if (Array.isArray(p.text)) return {...p, text:p.text.map(normalize)};
      if (p.text && typeof p.text === 'object') return {...p, text:normalize(p.text)};
      if (typeof p.text !== 'string') throw Error('entity');
      if (p.type !== 'custom_emoji') return p;
      const id = p.custom_emoji_id || resolved.get(p) || resolved.get(p.document_id) || p.document_id;
      if (!(typeof id === 'string' || Number.isSafeInteger(id)) || !/^[1-9]\d*$/.test(id)) {
        unresolved++;
        return {...p, unresolved:true};
      }
      const key = String(id);
      if (!emoji.has(key)) emoji.set(key, {fallback:p.text, count:0});
      emoji.get(key).count++;
      return {type:p.type, text:p.text, custom_emoji_id:key};
    }
    const parts = (Array.isArray(raw) ? raw : [raw ?? '']).map(normalize);
    if (!parts.some(p => typeof p.text !== 'string' || p.text.trim())) { empty++; continue; }
    const key = JSON.stringify(parts);
    if (!drafts.has(key)) drafts.set(key, {parts, rich:Boolean(m.rich_message), sources:[]});
    drafts.get(key).sources.push({id:m.id, reply:m.reply_to_message_id,
      photo:Boolean(m.photo), forwarded:Boolean(m.forwarded_from || m.forwarded_from_id), date:m.date_unixtime});
  }
  return {summary:{selected, empty, uniqueTexts:drafts.size, uniqueEmoji:emoji.size, unresolved},
    emoji:Object.fromEntries(emoji), drafts:[...drafts.values()]};
}

if (require.main === module) {
  try {
    const [file, chat, author, since, capture] = process.argv.slice(2);
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const result = extract(data, chat, author, since, capture ? JSON.parse(fs.readFileSync(capture,'utf8')) : []);
    const {richDraft} = require('./rich.cjs');
    result.richDrafts = result.drafts.filter(d => d.rich).map(d => {
      const ids = d.sources.map(s => s.id);
      try { return {ids, rich_message:richDraft(d.parts)}; }
      catch { return {ids, needsReview:true}; }
    });
    const base = path.resolve(__dirname, '../../../../temp');
    fs.mkdirSync(base, {recursive:true});
    const dir = fs.mkdtempSync(path.join(base, 'telegram-copy-'));
    for (const [name, value] of Object.entries(result)) {
      fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(value, null, 2), {mode:0o600});
    }
    console.log(path.basename(dir), result.summary);
  } catch {
    console.error('Проверьте JSON Telegram Desktop, ID чата, автора, дату с часовым поясом и доступ к temp.');
    process.exitCode = 1;
  }
}
module.exports = {extract};
