const gameCopy = require('../src/telegram/gameCopy');
const {icon} = require('../src/telegram/messageCopy');
const { formatPlayerLink: createUserLink } = require('../utils/userLink');
// games/doubleGame.js — финальная цельная версия
"use strict";
const crypto = require('crypto');
const {createDoubleBetGateway}=require('../src/telegram/doubleBet');
const {buildDoubleResults}=require('../src/telegram/doubleResults');
const fs = require('fs');
const pathModule = require('path');
const {
  placeDoubleBet,
  openDoubleRound,
  settleDoubleRound,
  getUserById,
  updateUserBalance,
  saveBetDetails,
  updateRoundStatistics,
  giveCandy,
  createDoubleRound,
  updateDoubleBetOutcome,
  logDoubleBet,
  finishDoubleRoundLog,
  getDoubleBetsByRound,
  markRoundBetsFailed,
  getDoubleRoundState,
  setDoubleRoundState,
  updateOpenDoubleRoundState,
  recordDoubleGameChoice,
  getDoubleNotification,
  markDoubleNotificationSent,
  refundBetsForRound,
  incrementGameWins,
  updateMaxBetIfGreater,
  updateMaxWinIfGreater,
  incrementMultiplierCount,
  updateWinStreak,
  getReferrerId,     
  addToReferrerBank 
} = require('../db');
const usesSettlement = typeof settleDoubleRound === 'function';

// === КОНСТАНТЫ ===
const ROUND_DURATION_MS = 60 * 1000;
const TICK_INTERVAL_MS = 500;
const BLOCK_ORDINARY_MS = 5 * 1000;     // закрытие ставок и предупреждение за 5 сек
const BLOCK_GAME_MS = 20 * 1000;        // закрытие ставок GAME и GAME-фото за 20 сек
const GAME_CHOICE_AT_MS = 15 * 1000;    // кнопки выбора за 15 сек
const GAME_DEACTIVATE_AT_MS = 5 * 1000; // деактивация кнопок за 5 сек

// Веса основного множителя. ДЛЯ ТЕСТА GAME: поставь weight 999999, для боевого режима — 4.
const MULTIPLIER_WEIGHTS = [
  { multiplier: 'x2', weight: 46 },
  { multiplier: 'x3', weight: 30 },
  { multiplier: 'x5', weight: 20 },
  { multiplier: 'GAME', weight: 4 },
];
const CELL_MULTIPLIER_WEIGHTS = {
  small: [
    { multiplier: 'x2', weight: 55 },
    { multiplier: 'x5', weight: 30 },
    { multiplier: 'x10', weight: 15 },
  ],
  big: [
    { multiplier: 'x25', weight: 67 },
    { multiplier: 'x50', weight: 25 },
    { multiplier: 'x100', weight: 8 },
  ],
};

const ROUND_STATE = {
  ACCEPTING: 'ACCEPTING',
  BLOCKED: 'BLOCKED',
  GAME_CHOICE: 'GAME_CHOICE',
  RESOLVING: 'RESOLVING',
};

const imgPath = (name) => pathModule.join(__dirname, '..', 'images', name);



class DoubleGame {
  constructor() {
    if (!DoubleGame.instance) {
      this.round = null;
      this.state = ROUND_STATE.ACCEPTING;
      this.gameChoices = {};      // `${chatId}_${userId}` → left|right
      this.globalChoices = {};    // `global_choice_${userId}` → left|right
      this.activeGameBets = {};   // userId → true (защита от дублей GAME)
      this.globalUserChoices = {};
      this._queue = Promise.resolve(); // единая очередь отправки сообщений
      this._tickTimer = null;
      this._resolving = false;         // мьютекс завершения раунда
      this._resolveRetryAt = 0;
      this._notifScheduled = { gameNotify: false, gameChoice: false, fiveSec: false };
      DoubleGame.instance = this;
    }
    return DoubleGame.instance;
  }

  static getInstance() {
    if (!DoubleGame.instance) DoubleGame.instance = new DoubleGame();
    return DoubleGame.instance;
  }

  // Совместимость со старыми обработчиками, которые читают globalRound
  get globalRound() { return this.round; }
  // Раунды создаёт только таймер/initGame; вызовы из обработчиков игнорируем
  startGlobalRound() { return; }

  // === ГЕНЕРАЦИЯ ===
  generateRandomMultiplier() {
    const total = MULTIPLIER_WEIGHTS.reduce((s, i) => s + i.weight, 0);
    let r = Math.random() * total;
    for (const item of MULTIPLIER_WEIGHTS) { r -= item.weight; if (r <= 0) return item.multiplier; }
    return MULTIPLIER_WEIGHTS[0].multiplier;
  }

  generateCellContents() {
    const pick = (weights) => {
      const total = weights.reduce((s, i) => s + i.weight, 0);
      let r = Math.random() * total;
      for (const item of weights) { r -= item.weight; if (r <= 0) return item.multiplier; }
      return weights[0].multiplier;
    };
    const isLeftBig = Math.random() < 0.5;
    const left = [], right = [];
    for (let i = 0; i < 3; i++) {
      left.push(pick(isLeftBig ? CELL_MULTIPLIER_WEIGHTS.big : CELL_MULTIPLIER_WEIGHTS.small));
      right.push(pick(isLeftBig ? CELL_MULTIPLIER_WEIGHTS.small : CELL_MULTIPLIER_WEIGHTS.big));
    }
    return { left, right };
  }

  selectFinalMultipliers(cellContents) {
    const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];
    return { left: rnd(cellContents.left), right: rnd(cellContents.right) };
  }

  generateHash(multiplier, salt) {
    const clean = multiplier.replace('x', '');
    return crypto.createHash('md5').update(`${clean}|${salt}`).digest('hex');
  }

  // === ИНИЦИАЛИЗАЦИЯ ===
  async initGame(bot) {
    console.log('[DoubleGame] Инициализация...');
    if (this._tickTimer) clearInterval(this._tickTimer);

    const saved = (await getDoubleRoundState());
    if (saved && saved.hash && saved.state && (saved.state !== 'FINISHED' || usesSettlement)) {
      console.log(`[DoubleGame] Восстановление состояния: ${saved.state}, hash=${saved.hash}`);
      this.round = saved;
      this.state = saved.state;
      this.gameChoices = saved.gameChoices || {};
      this.globalChoices = saved.globalChoices || {};
      this._notifScheduled = { gameNotify: false, gameChoice: false, fiveSec: false };
      if (Date.now() >= this.round.endTime ||
          (usesSettlement && ['FINISHED', ROUND_STATE.RESOLVING].includes(saved.state))) {
        console.log('[DoubleGame] Раунд истёк при восстановлении → завершение.');
        this.state = ROUND_STATE.RESOLVING;
        if (!usesSettlement) await this._persist();
        setTimeout(() => this._resolveRound(bot), 300);
      }
    } else {
      (await this._createNewRound(bot));
    }
    this._tickTimer = setInterval(async () => (await this._tick(bot)), TICK_INTERVAL_MS);
    console.log('[DoubleGame] Таймер запущен.');
  }

  // === СОЗДАНИЕ РАУНДА ===
  async _createNewRound(bot) {
    const multiplier = this.generateRandomMultiplier();
    const salt = Math.random().toString(36).substring(2);
    const hash = this.generateHash(multiplier, salt);
    const endTime = Date.now() + ROUND_DURATION_MS;

    const round = {
      hash, result: multiplier, salt, endTime,
      cellContents: multiplier === 'GAME' ? this.generateCellContents() : null,
      finalMultipliers: null,
      gameButtonActive: false,
      processedChats: [],
    };
    const opened = usesSettlement
      ? await openDoubleRound({previousHash:this.round?.hash??null,round})
      : {created:true,round};
    this.round = opened.round;
    this.state = opened.round.state || ROUND_STATE.ACCEPTING;
    if (usesSettlement && this.state === 'FINISHED') this.state = ROUND_STATE.RESOLVING;
    this.gameChoices = opened.round.gameChoices || {};
    this.globalChoices = opened.round.globalChoices || {};
    this.activeGameBets = {};
    this.globalUserChoices = {};
    this._notifScheduled = { gameNotify: false, gameChoice: false, fiveSec: false };

    if (!usesSettlement) {
      try { (await createDoubleRound(hash, Date.now())); } catch (e) { console.error('[DoubleGame] createDoubleRound:', e.message); }
      (await this._persist());
    }
    if (!opened.created) return;
    console.log(`[DoubleGame] Новый раунд: ${multiplier}, hash=${hash}`);
    this._sendLogMessage(bot, `🎲 Новый глобальный раунд:\n▪️ Множитель: ${multiplier}\n▪️ Хеш: ${hash}\n▪️ Соль: ${salt}`);
  }

  // === ЕДИНЫЙ ТИК ===
  async _tick(bot) {
    try {
      if (!this.round) return;
      if (this.state === ROUND_STATE.RESOLVING) {
        if (usesSettlement && Date.now() >= this._resolveRetryAt) await this._resolveRound(bot);
        return;
      }
      const remaining = this.round.endTime - Date.now();
      const isGame = this.round.result === 'GAME';

      if (remaining <= 0) {
        this.state = ROUND_STATE.RESOLVING;
        if (!usesSettlement) await this._persist();
        this._resolveRound(bot);
        return;
      }
      if (this.state === ROUND_STATE.ACCEPTING) {
        const blockTime = isGame ? BLOCK_GAME_MS : BLOCK_ORDINARY_MS;
        if (remaining <= blockTime) { this.state = ROUND_STATE.BLOCKED; (await this._persist()); }
      }
      if (this.state === ROUND_STATE.BLOCKED && isGame && remaining <= GAME_CHOICE_AT_MS) {
        this.state = ROUND_STATE.GAME_CHOICE; (await this._persist());
      }
      if (this.state === ROUND_STATE.GAME_CHOICE && remaining <= GAME_DEACTIVATE_AT_MS && this.round.gameButtonActive) {
        this.round.gameButtonActive = false; (await this._persist());
      }
      this._scheduleNotifications(bot, isGame);
    } catch (e) {
      console.error('[DoubleGame] tick error:', e.message);
    }
  }

  _scheduleNotifications(bot, isGame) {
    if (this.state === ROUND_STATE.BLOCKED) {
      if (isGame) {
        if (!this._notifScheduled.gameNotify) { this._notifScheduled.gameNotify = true; this._enqueueGameNotify(bot); }
      } else {
        if (!this._notifScheduled.fiveSec) { this._notifScheduled.fiveSec = true; this._enqueueFiveSec(bot); }
      }
    }
    if (this.state === ROUND_STATE.GAME_CHOICE) {
      if (!this._notifScheduled.gameChoice) { this._notifScheduled.gameChoice = true; this._enqueueGameChoice(bot); }
    }
  }

  // === ОЧЕРЕДЬ И РАССЫЛКА ===
  _enqueue(task) {
    this._queue = this._queue.then(() => task()).catch((e) => console.error('[DoubleGame] queue error:', e.message));
    return this._queue;
  }

  async _chatsWithBets() {
    const bets = (await getDoubleBetsByRound(this.round.hash));
    return [...new Set(bets.map((b) => String(b.chat_id)))];
  }

  // Ключ дедупликации ставится ТОЛЬКО после успешной отправки
  async _sendToChats(bot, chats, makeKey, sendFn) {
    await Promise.allSettled(chats.map(async (chatId) => {
      const key = makeKey(chatId);
      if ((await getDoubleNotification(key))) return;
      try {
        await sendFn(chatId);
        (await markDoubleNotificationSent(key, this.round.hash));
      } catch (e) {
        console.error(`[DoubleGame] Отправка в ${chatId} не удалась:`, e.message);
      }
    }));
  }

  _enqueueFiveSec(bot) {
    const hash = this.round.hash;
    this._enqueue(async () => {
      const chats = (await this._chatsWithBets());
      await this._sendToChats(bot, chats,
        (cid) => `five_sec_${hash}_${cid}`,
        (cid) => bot.telegram.sendMessage(cid, gameCopy.closed(), { parse_mode: 'HTML' })
      );
    });
  }

  _enqueueGameNotify(bot) {
    const hash = this.round.hash;
    this._enqueue(async () => {
      const chats = (await this._chatsWithBets());
      await this._sendToChats(bot, chats,
        (cid) => `game_notify_${hash}_${cid}`,
        (cid) => bot.telegram.sendPhoto(cid, { source: fs.createReadStream(imgPath('GAME.jpg')) }, {
          caption: gameCopy.secret(hash),
          parse_mode: 'HTML',
        })
      );
    });
  }

  _enqueueGameChoice(bot) {
    const hash = this.round.hash;
    this._enqueue(async () => {
      const bets = (await getDoubleBetsByRound(hash));
      const chats = [...new Set(bets.map((b) => String(b.chat_id)))];
      await Promise.allSettled(chats.map(async (chatId) => {
        const key = `game_choice_${hash}_${chatId}`;
        if ((await getDoubleNotification(key))) return;
        try {
          const chatBets = bets.filter((b) => b.chat_id === chatId && b.multiplier === 'GAME');
          if (chatBets.length) {
            const userBets = {};
            for (const bet of chatBets) {
              if (!userBets[bet.user_id]) {
                const u = (await getUserById(bet.user_id));
                userBets[bet.user_id] = { username: u?.username || 'Неизвестный', total: 0 };
              }
              userBets[bet.user_id].total += bet.amount;
            }
            const list = Object.entries(userBets)
              .map(([uid, d]) => `${createUserLink(uid, d.username)} (${d.total.toLocaleString('ru-RU')} PF)`);
            const keyboard = {
              inline_keyboard: [[
                { text: 'Левая ячейка', callback_data: `game_choice_${chatId}_left` },
                { text: 'Правая ячейка', callback_data: `game_choice_${chatId}_right` },
              ]],
            };
            const message = `
▫️ Выберите ячейку с секретным множителем, используя кнопки ниже, иначе бот сам откроет её, с помощью рандома!
👥 Участники GAME:
${list.join('\n') || 'Никто не сделал ставку на GAME'}
`.trim();
            await bot.telegram.sendPhoto(chatId, { source: fs.createReadStream(imgPath('choice.png')) }, {
              caption: message, reply_markup: keyboard, parse_mode: 'HTML',
            });
          }
          (await markDoubleNotificationSent(key, hash)); // помечаем и чаты без GAME-ставок, чтобы не слать повторно
        } catch (e) {
          console.error(`[DoubleGame] Кнопки GAME в ${chatId} не удались:`, e.message);
        }
      }));
      if (this.round && this.round.hash === hash) {
        this.round.gameButtonActive = true;
        (await this._persist());
      }
    });
  }

  // === СТАВКИ ===
  handleBet = createDoubleBetGateway({getRound:()=>this.round,place:placeDoubleBet});

  // === ВЫБОР ЯЧЕЙКИ ===
  isGameChoiceAllowed(userId, chatId) {
    if (!this.round) return false;
    if (this.state !== ROUND_STATE.GAME_CHOICE) return false;
    if (!this.round.gameButtonActive) return false;
    return !this.gameChoices[`${chatId}_${userId}`];
  }

  async recordGameChoice(userId, chatId, choice) {
    const key = `${chatId}_${userId}`;
    const gKey = `global_choice_${userId}`;
    if (this.globalChoices[gKey]) choice = this.globalChoices[gKey];
    if (usesSettlement) {
      if (!this.isGameChoiceAllowed(userId, chatId)) return false;
      const roundId = this.round.hash;
      const saved = await recordDoubleGameChoice({roundId,userId,chatId,choice});
      if (!saved || this.round?.hash !== roundId) return false;
      Object.assign(this.gameChoices, saved.gameChoices);
      Object.assign(this.globalChoices, saved.globalChoices);
      return true;
    }
    if (this.isGameChoiceAllowed(userId, chatId)) {
      this.gameChoices[key] = choice;
      this.globalChoices[gKey] = choice;
      (await this._persist());
      return true;
    }
    return false;
  }

  // === ЗАВЕРШЕНИЕ РАУНДА ===
  _resolveRound = async (bot) => {
    if (this._resolving) return;
    this._resolving = true;
    const roundHash = this.round?.hash || 'unknown';
    try {
      // 1. Дожидаемся доотправки уведомлений — итоги придут строго после них
      await this._queue;
      if (!this.round) return;
      if (usesSettlement) {
        await this._resolvePersistedRound(bot);
        return;
      }

      // 2. Финальные множители GAME
      if (this.round.result === 'GAME' && !this.round.finalMultipliers) {
        this.round.finalMultipliers = this.selectFinalMultipliers(this.round.cellContents);
        (await this._persist());
      }
      const { hash, result, salt, finalMultipliers } = this.round;

      // 3. Паспорт раунда
      try { (await finishDoubleRoundLog(hash, { endTs: Date.now(), resultMultiplier: result, salt, status: 'finished' })); }
      catch (e) { console.error('[DoubleGame] finishRound:', e.message); }

      // 4. Расчёты и выплаты по чатам (сообщения), строки ставок помечаются исходом
      const allBets = (await getDoubleBetsByRound(hash));
      const activeChats = [...new Set(allBets.map((b) => String(b.chat_id)))];
      const deliveries = [];
      for (const chatId of activeChats) {
        if ((this.round.processedChats || []).includes(chatId)) continue;
        const d = (await this._buildChatResult(chatId, allBets, result, finalMultipliers, hash, salt));
        if (d) deliveries.push(d);
        this.round.processedChats.push(chatId);
        (await this._persist()); // чат помечен обработанным ДО отправки: повторных выплат не будет
      }

      // 5. Глобальная статистика: ОДИН раз на игрока за раунд, по всем чатам сразу
      (await this._applyRoundStatistics(allBets, hash));

      // 6. Отправка итогов через очередь, дедупликация по каждому чату
      await this._enqueue(async () => {
        await Promise.allSettled(deliveries.map(async (d) => {
          const key = `results_${hash}_${d.chatId}`;
          if ((await getDoubleNotification(key))) return;
          try {
            if (d.img && fs.existsSync(d.img)) {
              await bot.telegram.sendPhoto(d.chatId, { source: fs.createReadStream(d.img) }, { caption: d.text, parse_mode: 'HTML', ...gameCopy.resultButtons(hash) });
            } else {
              await bot.telegram.sendMessage(d.chatId, d.text, { parse_mode: 'HTML', ...gameCopy.resultButtons(hash) });
            }
            (await markDoubleNotificationSent(key, hash));
          } catch (e) {
            console.error(`[DoubleGame] Итоги в ${d.chatId} не удались:`, e.message);
          }
        }));
      });

      // 7. Страховка и новый раунд
      try { const n = (await markRoundBetsFailed(hash)); if (n > 0) console.log(`[DoubleGame] markFailed: ${n}`); } catch (e) {}
      this.round = null;
      (await this._createNewRound(bot));
    } catch (error) {
      if (usesSettlement) {
        this._resolveRetryAt = Date.now() + 5000;
        console.error('[DoubleGame] settlement:', error.code || error.name);
        return;
      }
      console.error('[DoubleGame] resolve critical:', error.message);
      try { const n = (await refundBetsForRound(roundHash)); if (n > 0) console.log(`[DoubleGame] Возвращено ставок: ${n}`); } catch (e) {}
      this.round = null;
      (await this._createNewRound(bot));
    } finally {
      this._resolving = false;
    }
  };

  async _resolvePersistedRound(bot) {
    const round = this.round;
    let resolution;
    try {
      resolution = await settleDoubleRound(round.hash);
    } catch (error) {
      if (error.code !== 'DOUBLE_ROUND_REFUNDED' && error.code !== 'DOUBLE_LEGACY_ROUND') throw error;
    }
    if (resolution) {
      for (const delivery of buildDoubleResults(resolution)) {
        const key = `results_${round.hash}_${delivery.chatId}`;
        if (await getDoubleNotification(key)) continue;
        const image = imgPath(delivery.image);
        try {
          if (fs.existsSync(image)) {
            await bot.telegram.sendPhoto(delivery.chatId, {source:fs.createReadStream(image)}, {caption:delivery.text,parse_mode:'HTML',...gameCopy.resultButtons(round.hash)});
          } else {
            await bot.telegram.sendMessage(delivery.chatId, delivery.text, {parse_mode:'HTML',...gameCopy.resultButtons(round.hash)});
          }
        } catch (error) {
          const telegramCode = error.response?.error_code;
          if (telegramCode !== 400 && telegramCode !== 403) throw error;
          console.error('[DoubleGame] result delivery:', error.code || error.name);
          continue;
        }
        await markDoubleNotificationSent(key, round.hash);
      }
    }
    await this._createNewRound(bot);
  }

  // Расчёт ОДНОГО чата: выплаты в БД + готовое сообщение. Исходы пишутся в строки ставок (и в память).
  async _buildChatResult(chatId, allBets, result, finalMultipliers, hash, salt) {
    const chatBets = allBets.filter((b) => b.chat_id === chatId);
    if (!chatBets.length) return null;

    const grouped = {};
    for (const bet of chatBets) {
      if (!grouped[bet.user_id]) {
        const u = (await getUserById(bet.user_id));
        grouped[bet.user_id] = { username: u?.username || 'Неизвестный', bets: {} };
      }
      if (!grouped[bet.user_id].bets[bet.multiplier]) grouped[bet.user_id].bets[bet.multiplier] = { amount: 0, details: [] };
      grouped[bet.user_id].bets[bet.multiplier].amount += bet.amount;
      grouped[bet.user_id].bets[bet.multiplier].details.push(bet); // ссылки на строки allBets
    }

    let msg = `<b>Итоговые результаты:</b>\n\n`;
    for (const [userId, userData] of Object.entries(grouped)) {
      for (const [multiplier, group] of Object.entries(userData.bets)) {
        let isWin = false, winAmount = 0, selectedMult = null;
        if (result === 'GAME') {
          if (multiplier === 'GAME') {
            let choice = this.gameChoices[`${chatId}_${userId}`] || this.globalChoices[`global_choice_${userId}`];
            if (!choice) choice = Math.random() < 0.5 ? 'left' : 'right';
            this.gameChoices[`${chatId}_${userId}`] = choice;
            this.globalUserChoices[userId] = choice;
            selectedMult = choice === 'left' ? finalMultipliers.left : finalMultipliers.right;
            winAmount = group.amount * parseInt(selectedMult.replace('x', ''), 10);
            isWin = true;
          }
        } else {
          isWin = multiplier === result;
          if (isWin) winAmount = group.amount * parseInt(result.replace('x', ''), 10);
        }

        // Исход по каждой одиночной ставке (строки) + в память для глобального прохода
        for (const d of group.details) {
          const detailWin = isWin ? Math.floor(winAmount * (d.amount / group.amount)) : 0;
          d.is_win = isWin ? 1 : 0;
          d.win_amount = detailWin;
          try { (await updateDoubleBetOutcome(d.id, isWin, detailWin)); } catch (e) {}
        }

        const userLink = createUserLink(userId, userData.username);
        if (isWin && winAmount > 0) {
          if (multiplier === 'GAME') {
            msg += `${icon('win')} ${userLink} ставка ${group.amount.toLocaleString('ru-RU')} PF на GAME [${selectedMult}] → приз ${winAmount.toLocaleString('ru-RU')} PF\n`;
          } else {
            msg += `${icon('win')} ${userLink} ставка ${group.amount.toLocaleString('ru-RU')} PF на ${multiplier} → приз ${winAmount.toLocaleString('ru-RU')} PF\n`;
          }
          for (const d of group.details) {
            if (d.amount >= 100000 && Math.random() < 0.25) {
              const candy = Math.floor(Math.random() * 6) + 1;
              try { (await giveCandy(userId, candy)); msg += `🍬 +${candy} конфет\n`; } catch (e) {}
            }
          }
          try { (await updateUserBalance(userId, winAmount)); } catch (e) { console.error(`[DoubleGame] Выплата ${userId}:`, e.message); }

          // === БАНК РЕФЕРОВОДА: начисляем % от победы реферала ===
          try {
            const referrerId = (await getReferrerId(userId));
            if (referrerId) {
              const bankResult = (await addToReferrerBank(referrerId, winAmount));
              if (bankResult.added > 0) {
                console.log(`[DoubleGame] Банк реферовода ${referrerId}: +${bankResult.added} PF (сожжено: ${bankResult.burned}, итого: ${bankResult.newBank})`);
              }
            }
          } catch (bankErr) {
            console.error('[DoubleGame] Ошибка банка реферовода:', bankErr.message);
          }
          // === КОНЕЦ БАНКА РЕФЕРОВОДА ===

        } else {
          msg += `${icon('loss')} ${userLink} ставка ${group.amount.toLocaleString('ru-RU')} PF на ${multiplier} проиграла\n`;
        }
      }
    }

    if (result === 'GAME') msg += `\n<b>${icon('success')} Результаты GAME:</b> L:${finalMultipliers.left} R:${finalMultipliers.right}\n`;
    msg += `\n${icon('hash')} Хеш: ${hash} | Проверка: ${result.replace('x', '')}|${salt}`;

    const img = result === 'GAME'
      ? imgPath(`${finalMultipliers.left.replace('x', '')}l_${finalMultipliers.right.replace('x', '')}p.png`)
      : imgPath(`${result}.jpg`);
    return { chatId, text: msg.trim(), img };
  }

  // Глобальная статистика раунда: игрок = 1 участие, независимо от числа чатов.
  // Группы (игрок+множитель) объединяют ставки из всех чатов: x2 в чате A и x2 в чате B = одна группа.
  async _applyRoundStatistics(allBets, hash) {
    const perUser = {};
    for (const b of allBets) {
      if (b.status !== 'accepted') continue;
      if (!perUser[b.user_id]) perUser[b.user_id] = { groups: {}, rows: [], won: false };
      const u = perUser[b.user_id];
      u.rows.push(b);
      if (!u.groups[b.multiplier]) u.groups[b.multiplier] = { amount: 0, win: 0, isWin: false };
      const g = u.groups[b.multiplier];
      g.amount += b.amount;
      if (b.is_win === 1) { g.isWin = true; g.win += (b.win_amount || 0); u.won = true; }
    }

    for (const [userId, u] of Object.entries(perUser)) {
      const mults = Object.keys(u.groups);
      let totalWinnings = 0, totalLosses = 0, wins = 0, losses = 0;

      for (const m of mults) {
        const g = u.groups[m];
        if (g.isWin) { wins++; totalWinnings += g.win; } else { losses++; totalLosses += g.amount; }
        // Любимый множитель: 1 отметка на (раунд + множитель), не на каждую ставку/чат
        try { (await incrementMultiplierCount(userId, m)); } catch (e) {}
        // bet_history: 1 строка на (раунд + множитель) с суммами по всем чатам
        try { (await saveBetDetails(userId, [{ roundHash: hash, multiplier: m, amount: g.amount, isWin: g.isWin ? 1 : 0, winAmount: g.win }])); } catch (e) {}
      }

      // Макс. выигрыш — по одиночной ставке (строке)
      for (const b of u.rows) {
        if (b.is_win === 1 && (b.win_amount || 0) > 0) {
          try { (await updateMaxWinIfGreater(userId, b.win_amount)); } catch (e) {}
        }
      }

      // Выигранный GAME — один раз за раунд
      if (u.groups['GAME'] && u.groups['GAME'].isWin) {
        try { (await incrementGameWins(userId)); } catch (e) {}
      }

      // Серия: ровно один множитель во ВСЕХ чатах раунда + победа → +1, иначе обрыв
      const wonSingle = mults.length === 1 && u.won;
      try { (await updateWinStreak(userId, wonSingle)); } catch (e) {}

      // Раунд-статистика — один раз на игрока за раунд
      try {
        (await updateRoundStatistics(userId, {
          totalRounds: 1, roundWins: u.won ? 1 : 0, roundLosses: u.won ? 0 : 1,
          doubleTotalBets: mults.length,
          doubleWins: wins, doubleLosses: losses,
          doubleTotalWinnings: totalWinnings, doubleTotalLosses: totalLosses,
        }));
      } catch (e) {}
    }
  }

  // === СОСТОЯНИЕ ===
  async _persist() {
    if (!this.round) return;
    try {
      const save = usesSettlement ? updateOpenDoubleRoundState : setDoubleRoundState;
      await save({
        ...this.round,
        state: this.state,
        gameChoices: this.gameChoices,
        globalChoices: this.globalChoices,
      });
    } catch (e) {
      if (usesSettlement) throw e;
      console.error('[DoubleGame] persist:', e.message);
    }
  }

  _sendLogMessage(bot, message) {
    try {
      if (process.env.LOG_CHAT_ID && bot?.telegram) bot.telegram.sendMessage(process.env.LOG_CHAT_ID, message, { parse_mode: 'HTML' });
    } catch (e) {}
  }
}

module.exports = { doubleGame: new DoubleGame(), createUserLink };
