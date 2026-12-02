// app/backend/plainApi.js — API под новый фронтенд (дизайн RODI.DSGN)
const express = require('express');
const { getUserById, getUserStatuses, getAllStatuses, getWebBonus, claimWebBonus, redeemPromo, isUserBanned } = require('../../db');
const { ownPlayer } = require('../../src/api/telegramAuth');
const router = express.Router();

router.get('/user/:id', ownPlayer('id'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const userId = req.params.id.toString();
  try {
    const user = (await getUserById(userId));
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Получаем имена статусов (async функция из db.js)
    const statusNames = await getUserStatuses(userId);

    // Получаем все статусы с приоритетами (синхронная функция из db.js)
    const allStatuses = (await getAllStatuses()); // Возвращает [{id, name, priority}, ...]

    // Находим пересечение и выбираем с макс приоритетом
    let topStatusName = null;
    let maxPriority = -1;

    for (const s of allStatuses) {
      if (statusNames.includes(s.name)) {
        if (s.priority > maxPriority) {
          maxPriority = s.priority;
          topStatusName = s.name;
        }
      }
    }

    res.json({
      id: user.id,
      numeric_id: user.numeric_id,
      username: user.username,
      balance: user.balance,
      df_balance: user.df_balance,
      card_balance: user.card_balance,
      account_level: user.account_level,
      npf_shares: user.npf_shares,
      statuses: statusNames,
      topStatus: topStatusName, // Вот он, статус с макс приоритетом
    });
  } catch (e) {
    console.error('[plainApi] Profile query failed:', e.code || e.name);
    res.status(500).json({ error: 'Profile unavailable' });
  }
});

router.get('/bonus/status/:userId', ownPlayer(), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!getWebBonus) return res.sendStatus(503);
  try {
    const result = await getWebBonus(req.auth.userId);
    return result ? res.json(result) : res.sendStatus(404);
  } catch {
    return res.sendStatus(503);
  }
});

router.post('/bonus/spin', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { spin, userId, version } = req.body ?? {};
  if (userId !== undefined && String(userId) !== req.auth.userId) return res.sendStatus(403);
  if (typeof spin !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(spin)) return res.sendStatus(400);
  if (!claimWebBonus) return res.sendStatus(503);
  try {
    if (await isUserBanned(req.auth.userId)) return res.sendStatus(403);
    const result = await claimWebBonus(req.auth.userId, BigInt(spin), version);
    if (!result) return res.sendStatus(404);
    return res.status({ COOLDOWN: 425, STALE: 409, SETTINGS_CHANGED: 409 }[result.error] || 200).json(result);
  } catch {
    return res.sendStatus(503);
  }
});

router.get('/links', (req, res) => {
  let privacyPolicy = null;
  try {
    const url = new URL(process.env.PRIVACY_POLICY_URL);
    if (url.protocol === 'https:') privacyPolicy = url.href;
  } catch {}
  res.json({ privacyPolicy });
});

router.post('/promo', async (req, res) => {
  const { name, attempt } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 191 ||
      typeof attempt !== 'string' || !/^[a-f0-9-]{36}$/.test(attempt)) return res.sendStatus(400);
  if (!redeemPromo) return res.sendStatus(503);
  const playerId = req.auth.userId;
  try {
    if (await isUserBanned(playerId) || !(await getUserById(playerId))?.is_registered) return res.sendStatus(403);
    const { prizeAmount, prizeType } = await redeemPromo({ playerId, name: name.trim(), operationKey: 'web:' + playerId + ':' + attempt });
    return res.json({ prizeAmount, prizeType });
  } catch (error) {
    if (error.code?.startsWith('PROMO_')) return res.status(409).json({ error: error.code });
    return res.sendStatus(503);
  }
});

module.exports = router;
