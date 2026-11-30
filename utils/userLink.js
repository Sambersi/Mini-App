'use strict';

let debtDeadlines = new Map();
let hiddenLinks = new Set();
let revision = 0;
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function replaceDebtDeadline(playerId, dueMs) {
  const id = String(playerId);
  if (dueMs == null) debtDeadlines.delete(id);
  else debtDeadlines.set(id, Number(dueMs));
  revision++;
}

function setLinkPreference(playerId, disabled) {
  const id = String(playerId);
  if (disabled) hiddenLinks.add(id);
  else hiddenLinks.delete(id);
  revision++;
}

async function refreshPlayerMentions(load) {
  const before = revision;
  const rows = await load();
  if (before !== revision) return;
  debtDeadlines = new Map(rows.filter(row => row.due_ms != null).map(row => [String(row.player_id), Number(row.due_ms)]));
  hiddenLinks = new Set(rows.filter(row => Number(row.disable_hyperlink)).map(row => String(row.player_id)));
}

function isDebtor(playerId, now = Date.now()) {
  const deadline = debtDeadlines.get(String(playerId));
  return deadline != null && deadline <= now;
}

function formatPlayerName(playerId, username) {
  return String(username || 'Неизвестный') + (isDebtor(playerId) ? ' ⚠️ Должник' : '');
}

function formatPlayerLink(playerId, username, disableHyperlink = false, mode = 'HTML') {
  const id = String(playerId);
  const name = formatPlayerName(id, username);
  const hidden = disableHyperlink || hiddenLinks.has(id) || !/^\d+$/.test(id);
  if (mode === 'MarkdownV2' || mode === 'Markdown') {
    const label = mode === 'MarkdownV2'
      ? name.replace(/([_\-*\[\]()~`>#+=|{}.!\\])/g, '\\$1')
      : name.replace(/([_`*\[\\])/g, '\\$1');
    return hidden ? label : `[${label}](tg://user?id=${id})`;
  }
  const label = escapeHtml(name);
  return hidden ? label : `<a href="tg://user?id=${id}">${label}</a>`;
}

async function createUserLink(playerId) {
  const user = await require('../db').getUserById(String(playerId));
  return formatPlayerLink(playerId, user?.username, user?.disable_hyperlink);
}

module.exports = { createUserLink, formatPlayerLink, formatPlayerName, isDebtor, refreshPlayerMentions, replaceDebtDeadline, setLinkPreference };
