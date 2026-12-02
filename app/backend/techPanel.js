'use strict';

const express = require('express');
const db = require('../../db');
const { canUserPerformAction, isTechAdmin, isAdminRole } = require('../../admin/blacklistManagement');
const { requiredRoles } = require('../../src/services/promoRedemption');

const isId = value => typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value);
const isInt64 = value => typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const roles = ['Главный админ', 'Тех администратор', 'Администратор', 'Модератор', 'Руководитель партнёрки'];
const prizes = ['balance', 'df_balance', 'npf_shares', 'container_type_3', 'tickets'];

function route(handler) {
  return async (req, res) => {
    try { await handler(req, res); }
    catch (error) {
      console.error('[TECH PANEL] Request failed:', error.code || error.name);
      res.sendStatus(503);
    }
  };
}

function page(res, rows, field) {
  const items = rows.slice(0, 30);
  res.json({ items, next: rows.length > 30 ? String(items.at(-1)[field]) : null });
}

module.exports = function createTechPanel({ notify, mainAdmin }) {
  const router = express.Router();
  const audit = async (entry) => {
    if (!(await db.logFinance(entry)).success) throw new Error('TECH_AUDIT_FAILED');
  };

  router.get('/wheel-settings', route(async (req, res) => {
    if (req.auth.userId !== mainAdmin) return res.sendStatus(403);
    res.json(await db.getWebWheelSettings());
  }));

  router.put('/wheel-settings', route(async (req, res) => {
    if (req.auth.userId !== mainAdmin) return res.sendStatus(403);
    const result = await db.saveWebWheelSettings(req.auth.userId, req.body ?? {});
    res.status({ INVALID: 400, FORBIDDEN: 403, SETTINGS_CHANGED: 409 }[result.error] ?? 200).json(result);
  }));

  router.get('/overview', route(async (req, res) => {
    const overview = await db.getTechOverview();
    res.json({ ...overview, canEditWheels: req.auth.userId === mainAdmin, apiMemoryBytes: process.memoryUsage().rss });
  }));

  router.get('/admins', route(async (req, res) => {
    const admins = await db.getUsersByStatuses(roles);
    if (mainAdmin && !admins.some(row => row.id === mainAdmin)) {
      const main = await db.getUserById(mainAdmin);
      if (main) admins.unshift(main);
    }
    res.json(admins.map(({ id, numeric_id, username, status_names }) => ({
      id, numeric_id, username,
      roles: [...new Set([...(id === mainAdmin ? [roles[0]] : []), ...(status_names?.split(', ') ?? [])])],
    })));
  }));

  router.get('/reports', route(async (req, res) => {
    const { cursor, pending } = req.query;
    if (cursor !== undefined && !isInt64(cursor)) return res.sendStatus(400);
    page(res, await db.getTechReportPage({ cursor, pending: pending === 'true' }), 'id');
  }));

  router.post('/reports/:id', route(async (req, res) => {
    const { id } = req.params;
    const { answer } = req.body ?? {};
    if (!isInt64(id) || !text(answer, 2000)) return res.sendStatus(400);
    const actor = req.auth.userId;
    const admin = await db.getUserById(actor);
    const report = await db.transaction(async () => {
      const updated = await db.answerReportRecord(id, answer.trim(), actor, admin?.username || 'Администратор');
      if (updated) await audit({ type: 'tech_report_answer', actorUserId: actor, targetUserId: updated.user_id,
        action: 'Ответ на репорт', entityType: 'report', entityId: id });
      return updated;
    });
    if (!report) return res.sendStatus(409);
    const message = 'Ответ на репорт №' + id + '\n\n' + answer.trim();
    let delivered = true;
    try {
      await notify(report.user_id, message, { reply_markup: { inline_keyboard: [[
        { text: '👍 Лайк', callback_data: 'report_feedback_' + id + '_like' },
        { text: '👎 Дизлайк', callback_data: 'report_feedback_' + id + '_dislike' },
      ]] } });
    } catch { delivered = false; }
    if (process.env.REPORTS_CHAT_ID) {
      try { await notify(process.env.REPORTS_CHAT_ID, 'Репорт №' + id + ' обработан.\n' + message); }
      catch { console.error('[TECH PANEL] Report chat notification failed'); }
    }
    res.json({ delivered });
  }));

  router.get('/bans', route(async (req, res) => {
    const { cursor, numericId } = req.query;
    if ((cursor !== undefined && !/^\d{1,32}$/.test(typeof cursor === 'string' ? cursor : '')) ||
        (numericId !== undefined && !isId(numericId))) return res.sendStatus(400);
    page(res, await db.getTechBanPage({ cursor, numericId }), 'player_id');
  }));

  router.post('/bans', route(async (req, res) => {
    const { numericId, reason, hours, action } = req.body ?? {};
    const banning = action === 'ban';
    if (!isId(numericId) || !['ban', 'unban'].includes(action) ||
        (banning && (!text(reason, 500) || !/^[1-9]\d{0,3}$/.test(typeof hours === 'string' ? hours : '') || Number(hours) > 8760))) {
      return res.sendStatus(400);
    }
    const actor = req.auth.userId;
    const player = await db.getUserByNumericId(numericId);
    if (!player) return res.sendStatus(404);
    const target = String(player.id);
    const until = banning ? Math.floor(Date.now() / 1000) + Number(hours) * 3600 : null;
    const outcome = await db.transaction(async () => {
      for (const id of [actor, target].sort()) {
        if (!await db.lockTechPlayer(id)) return 404;
      }
      if (target === mainAdmin || target === actor ||
          (await db.getUserStatuses(target)).some(role => roles.slice(0, 2).includes(role))) return 403;
      if (actor !== mainAdmin && !await isTechAdmin(actor) && await isAdminRole(target)) return 403;
      const permission = await canUserPerformAction(actor);
      if (!permission.allowed) return 403;
      const before = await db.getBlacklistEntry(target);
      if (banning && before && await db.isUserBanned(target)) return 409;
      if (!banning && !before) return 409;
      if (before) await db.removeFromBlacklist(target);
      if (banning) await db.addToBlacklist(target, reason.trim(), until);
      await audit({ type: action, actorUserId: actor, targetUserId: target, reason: banning ? reason.trim() : null,
        action: banning ? 'Блокировка на ' + hours + ' ч' : 'Досрочная разблокировка', payload: { banUntil: until } });
      if (Number.isFinite(permission.remaining) && !(await db.recordAdminAction(actor, action, target)).success) {
        throw new Error('MODERATION_AUDIT_FAILED');
      }
      return 200;
    });
    if (outcome !== 200) return res.sendStatus(outcome);
    let delivered = true;
    try { await notify(target, banning ? 'Вы заблокированы на ' + hours + ' ч. Причина: ' + reason.trim() : 'Блокировка снята.'); }
    catch { delivered = false; }
    res.json({ until, delivered });
  }));

  router.post('/promos', route(async (req, res) => {
    const { name, count, prize, amount, role } = req.body ?? {};
    if (!text(name, 100) || !isInt64(count) || !isInt64(amount) || !prizes.includes(prize) ||
        (role !== '0' && (typeof role !== 'string' || !Object.hasOwn(requiredRoles, role)))) return res.sendStatus(400);
    const actor = req.auth.userId;
    if (actor !== mainAdmin && !(await db.getUserStatuses(actor)).includes('Тех администратор')) return res.sendStatus(403);
    const result = await db.transaction(async () => {
      const created = await db.createPromo(name.trim(), count, prize, amount, actor, Number(role));
      if (created.success) await audit({ type: 'tech_promo_create', actorUserId: actor, action: 'Создан промокод',
        ref: name.trim(), amount, currency: prize, payload: { count, role } });
      return created;
    });
    res.status(result.success ? 201 : 409).json(result);
  }));

  return router;
};
