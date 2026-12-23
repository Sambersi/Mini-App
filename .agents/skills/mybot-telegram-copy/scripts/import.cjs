'use strict';
const fs = require('node:fs');
const path = require('node:path');

function entityDraft(parts) {
  let text = '';
  const entities = [];
  for (const part of parts) {
    const range = {offset:text.length, length:part.text.length};
    text += part.text;
    for (const type of part.formatting ?? []) entities.push({type,...range});
    if (part.type === 'plain' || part.unresolved) continue;
    if (part.type === 'mention_name') throw Error('replace sample mention');
    const entity = {type:part.type, ...range};
    if (part.type === 'custom_emoji') entity.custom_emoji_id = part.custom_emoji_id;
    if (part.type === 'text_link') entity.url = part.href;
    if (part.type === 'pre' && part.language) entity.language = part.language;
    entities.push(entity);
  }
  return {text, entities};
}

function extract(data, chatId, author, since, captures = [], metadata = {}) {
  const start = Date.parse(since);
  if (!/^-100\d+$/.test(chatId) || !/^\d+$/.test(author) ||
      !/(Z|[+-]\d\d:\d\d)$/.test(since) || !Number.isFinite(start)) throw Error('filters');
  const chats = (data.chats?.list ?? [data]).filter(c =>
    [chatId, chatId.slice(4)].includes(String(c.id)) && !/personal|bot_chat/.test(c.type));
  if (chats.length !== 1) throw Error('chat');
  const emoji = new Map(), drafts = new Map();
  const resolved = new Map(), dates = new Map(), restored = new Map();
  const baseEmoji = text => text?.replace(/\uFE0F/g, '');
  const messages = chats[0].messages.filter(m => m.type === 'message' && m.from_id === 'user' + author);
  for (const m of messages) dates.set(m.date_unixtime, (dates.get(m.date_unixtime) || 0) + 1);
  const content = m => m.rich_message?.blocks ?? (m.text_entities?.length ? m.text_entities : m.text);
  for (const m of messages) {
    if (Number(m.date_unixtime) * 1000 < start || dates.get(m.date_unixtime) !== 1) continue;
    const matches = captures.filter(r => String(r.date) === m.date_unixtime);
    if (matches.length !== 1) continue;
    const icons = [], candidates = [];
    JSON.stringify(content(m), (_, v) => {
      if (v?.type === 'custom_emoji') icons.push(v);
      if (v?.type === 'custom_emoji' || (['bold','italic','underline','spoiler','strikethrough'].includes(v?.type)
        && typeof v.text === 'string' && /\p{Extended_Pictographic}/u.test(v.text))) candidates.push(v);
      return v;
    });
    const ids = matches[0].ids;
    const ordered = icons.length === ids.length ? icons : candidates;
    if (ordered.length !== ids.length) continue;
    if (ordered.some((icon,i) => (metadata[ids[i]] || icon.type !== 'custom_emoji') &&
        baseEmoji(metadata[ids[i]]) !== baseEmoji(icon.text))) continue;
    ordered.forEach((icon, i) => {
      const id = ids[i];
      if (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)) return;
      if (icon.type !== 'custom_emoji') restored.set(icon,id);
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
      if (restored.has(p)) return {...normalize({type:'custom_emoji',text:p.text,custom_emoji_id:restored.get(p)}),
        formatting:[p.type]};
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
    const [file, chat, author, since, capture, metadata] = process.argv.slice(2);
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const result = extract(data, chat, author, since, capture ? JSON.parse(fs.readFileSync(capture,'utf8')) : [],
      metadata ? JSON.parse(fs.readFileSync(metadata,'utf8')) : {});
    const {richDraft} = require('./rich.cjs');
    result.entityDrafts = result.drafts.filter(d => !d.rich).map(d => {
      const ids = d.sources.map(s => s.id);
      if (d.parts.some(p => p.type === 'mention_name')) return {ids, needsMention:true};
      return {ids, ...entityDraft(d.parts)};
    });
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
module.exports = {extract, entityDraft};
