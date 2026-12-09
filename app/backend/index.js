// app/backend/index.js
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { getRuntimeInfo } = require('../../src/runtimeInfo');
const { createPlainFrontendRouter } = require('../../src/http/plainFrontend');
const runtimeInfo = getRuntimeInfo(path.join(__dirname, '../..'));

// === 1. Импорт функций из базы данных ===
const {
  getTickets,
  takeTickets,
  getUserById,
  isAccountArchived,
  isUserBanned,
  logFinance,
  getPhysicsPlayers,
  awardPrizeToUser,
  fortuneAvailable,
  getFinanceLogPage,
  resolveLogSearchIds,
  getDoubleRoundsPage,
  getDoubleBetsPage,
  getDoubleRoundDetails,
  getUserStatuses,
  listAdminJournals,
  getAdminJournalPage
} = require('../../db');
const {telegramAuth,ownPlayer}=require('../../src/api/telegramAuth');

// === 2. Настройка путей и инициализация БД ===
const frontendBuildPath = path.join(__dirname, '../frontend/react/dist');

if (!fs.existsSync(frontendBuildPath)) {
  console.warn(`[BACKEND] ⚠️ Папка фронтенда не найдена: ${frontendBuildPath}`);
  console.warn(`[BACKEND] Выполните: cd app/frontend/react && npm run build`);
}

// === 3. Инициализация Express ===
const app = express();
const PORT = process.env.PORT || 25067;

app.use(cors());
app.use('/dream-lab-api',require('../../src/http/dreamLabLibrary').createDreamLabLibraryRouter({directory:path.join(__dirname,'../../data/dream-lab-projects')}));
app.use(express.json());
const authenticate=telegramAuth({botToken:process.env.BOT_TOKEN});
const publicApi=(req)=>req.method==='GET'&&['/health','/v2/links'].includes(req.path);
app.use('/api',(req,res,next)=>publicApi(req)?next():authenticate(req,res,next));
if(isAccountArchived){
  app.use('/api',async (req,res,next)=>{
    try{
      if(publicApi(req)||!await isAccountArchived(req.auth.userId))return next();
      return res.status(403).json({error:'Account archived'});
    }catch(error){next(error);}
  });
}
const { createTechAccess } = require('../../src/api/techAccess');
const { sendTelegramMessage } = require('../../src/api/sendTelegramMessage');
const notify = (id, text, options) => sendTelegramMessage(process.env.BOT_TOKEN, id, text, options);
const mainAdmin = process.env.MAIN_ADMIN;
const adminRoles = ['Тех администратор', 'Главный админ'];
async function canAccessTechPanel(id) {
  const allowed = require('../../src/services/techAccounts').isTechAdmin(id) || id === mainAdmin || (await getUserStatuses(id)).some(name => adminRoles.includes(name));
  return allowed && !await isUserBanned(id);
}
const techAccess = createTechAccess({
  env: process.env,
  canAccess: canAccessTechPanel,
  async audit({ id, foreign, outcome, success }) {
    const action = { own: 'Вход по своему паролю', foreign: 'Попытка входа по чужому паролю', invalid: 'Неверный пароль' }[outcome];
    const record = await logFinance({ type: 'tech_panel_login', actorUserId: id, targetUserId: foreign, action, success });
    if (!record.success) throw new Error('TECH_AUDIT_FAILED');
  },
  notify: (id, owner) => notify(mainAdmin, `Техпанель F Bot: Telegram ID ${id} использовал пароль, выданный Telegram ID ${owner}. Доступ отклонён.`),
});

app.post('/api/admin/session', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { status, token } = await techAccess.login(req.auth.userId, req.body?.password);
    return res.status(status).json(token ? { token } : {});
  } catch {
    return res.status(503).json({});
  }
});
app.delete('/api/admin/session', techAccess.authorize, (req, res) => {
  techAccess.logout(req.auth.userId);
  res.sendStatus(204);
});
app.use('/api/admin/logs', techAccess.authorize);
app.use('/api/v2/dream', require('./dreamRoutes')(require('../../db')));
app.use('/api/crash', require('./crashRoutes')(require('../../db')));
let crashTick=false;
setInterval(async()=>{if(crashTick)return;crashTick=true;try{await require('../../db').advanceCrash();}catch(e){console.error('[CRASH]',e.code||'FAILED');}finally{crashTick=false;}},100).unref();
let dreamTick=false;
setInterval(async()=>{if(dreamTick)return;dreamTick=true;try{await require('../../db').advanceDream();}catch(e){console.error('[DREAM]',e.code||'FAILED');}finally{dreamTick=false;}},250).unref();
app.use('/api/v2/skin-market', require('./skinRoutes').createSkinMarketRouter(require('../../db')));
app.use('/api/admin/tech/skins', techAccess.authorize, require('./skinRoutes').createSkinAdminRouter(require('../../db')));
app.get('/skin-assets/:file', (req,res)=>{
  const file=req.params.file;
  if(!/^[\p{L}\p{N}_.-]+\.(png|jpe?g|webp)$/iu.test(file))return res.sendStatus(404);
  res.set('X-Content-Type-Options','nosniff');
  res.sendFile(path.join(require('./skinRoutes').assetDirectory,file));
});
app.use('/api/admin/tech', techAccess.authorize, require('./techPanel')({ notify, mainAdmin }));

// === 4. API маршруты ===
app.get('/api/user/:id', ownPlayer('id'), async (req, res) => {
  const userId = req.params.id.toString();
  try {
    const user = await getUserById(userId);
    if (user) {
      const {id,numeric_id,username,balance,df_balance,npf_shares}=user;
      res.json({id,numeric_id,username,balance,df_balance,npf_shares});
    } else {
      res.status(404).json({ error: 'User not found' });
    }
  } catch (err) {
    console.error(`[BACKEND] Ошибка при получении пользователя ${userId}:`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString(), release: runtimeInfo });
});

app.get('/api/online', (req, res) => {
  const hour = new Date().getHours();
  const base = 40 + Math.round(60 * Math.pow(Math.sin(((hour - 6) / 24) * Math.PI * 2), 2));
  const jitter = Math.floor(Math.random() * 15);
  res.json({ online: base + jitter });
});

let lastRequestTime = Date.now();
app.use((req, res, next) => {
  lastRequestTime = Date.now();
  next();
});

app.get('/api/tunnel-status', (req, res) => {
  const now = Date.now();
  const diffSeconds = Math.floor((now - lastRequestTime) / 1000);
  let status = '🟢 ONLINE';
  if (diffSeconds > 60) status = '🟡 IDLE (Нет запросов > 1 мин)';
  if (diffSeconds > 180) status = ' OFFLINE (Нет запросов > 3 мин)';
  res.json({
    status: status,
    lastActivitySecondsAgo: diffSeconds,
    serverTime: new Date().toISOString()
  });
});

app.get('/api/admin/check/:userId', ownPlayer(), async (req, res) => {
  try{
    res.set('Cache-Control', 'no-store');
    res.json({isAdmin: await canAccessTechPanel(req.auth.userId)});
  }catch{res.status(503).json({error:'Authorization unavailable'});}
});

app.get('/api/fortune/tickets/:userId', ownPlayer(), async (req, res) => {
  try {
    const user = (await getUserById(req.params.userId.toString()));
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ tickets: (await getTickets(req.params.userId.toString())) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const PRIZES = [
  { title: '1 000 000 PF', weight: 50, type: 'pf', amount: 1000000 },
  { title: '50 ⭐️ звёзд', weight: 20, type: 'stars', amount: 5000 },
  { title: 'Админ статус', weight: 1, type: 'status', id: 1 },
  { title: 'DIAMOND', weight: 2, type: 'status', id: 4 },
  { title: 'Уникальная карта', weight: 5000, type: 'card' },
  { title: '20 GOLD контов', weight: 10, type: 'containers', amount: 20 },
  { title: 'Префикс 🍀', weight: 2, type: 'prefix' },
  { title: 'СЕКРЕТНЫЙ ПРИЗ', weight: 10, type: 'secret' },
];

function selectWeightedPrize() {
  const total = PRIZES.reduce((s, p) => s + p.weight, 0);
  let r = Math.random() * total;
  for (const p of PRIZES) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return PRIZES[0];
}


app.post('/api/fortune/spin', async (req, res) => {
  if(fortuneAvailable===false)return res.status(503).json({error:'FORTUNE_TEMPORARILY_UNAVAILABLE'});
  const userId = req.auth.userId;
  if(req.body.userId!==undefined&&String(req.body.userId)!==userId)return res.status(403).json({error:'FORBIDDEN'});
  if (!userId) return res.status(400).json({ error: 'userId required' });
  try {
    const tickets = (await getTickets(userId));
    if (tickets < 1) return res.status(402).json({ error: 'No tickets' });
    const takeResult = (await takeTickets(userId, 1));
    if (!takeResult.success) return res.status(500).json({ error: takeResult.message });
    const prize = selectWeightedPrize();
    (await awardPrizeToUser(userId, prize));
    res.json({ prize: { title: prize.title, type: prize.type }, ticketsLeft: tickets - 1 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const LOGS_PAGE_SIZE = 42;

async function parseLogsQuery(req) {
  const rawTs = parseInt(req.query.targetTs, 10);
  return {
    targetTs: Number.isNaN(rawTs) ? null : rawTs,
    searchIds: (await resolveLogSearchIds(String(req.query.search || ''))),
    page: Math.max(1, parseInt(req.query.page, 10) || 1),
  };
}

app.get('/api/admin/logs/journals', (req, res) => {
  res.json(listAdminJournals?.() ?? []);
});

app.get('/api/admin/logs/journals/:source', async (req, res) => {
  if (!getAdminJournalPage) return res.status(503).json({ error: 'Journal unavailable' });
  try {
    res.json(await getAdminJournalPage(req.params.source, req.query));
  } catch (error) {
    if (error.code === 'INVALID_JOURNAL_QUERY') return res.status(400).json({ error: error.message });
    console.error('[BACKEND] Journal query failed:', error.code || error.name);
    res.status(500).json({ error: 'Journal unavailable' });
  }
});

app.get('/api/admin/logs/finance', async (req, res) => {
  try {
    const { targetTs, searchIds, page } = (await parseLogsQuery(req));
    const types = req.query.types ? String(req.query.types).split(',').filter(Boolean) : null;
    const result = await getFinanceLogPage({
      ...require('../../src/api/logsQuery').parseFinanceFilters(req.query),
      targetTs,
      types,
      searchIds,
      limit: LOGS_PAGE_SIZE,
      offset: (page - 1) * LOGS_PAGE_SIZE,
    });
    res.json({
      rows: result.rows,
      total: result.total,
      page: Math.floor(result.offset / LOGS_PAGE_SIZE) + 1,
      pages: Math.max(1, Math.ceil(result.total / LOGS_PAGE_SIZE)),
      ...(result.nextCursor !== undefined ? { nextCursor: result.nextCursor } : {}),
    });
  } catch (e) {
    if (e instanceof TypeError) return res.status(400).json({ error: 'Invalid log query' });
    console.error('[BACKEND] Error finance logs:', e.code || e.name);
    res.status(500).json({ error: 'Journal unavailable' });
  }
});

app.get('/api/admin/logs/double', async (req, res) => {
  try {
    const { targetTs, searchIds, page } = (await parseLogsQuery(req));
    const { fromTs, toTs } = require('../../src/api/logsQuery').parseFinanceFilters(req.query);
    const view = req.query.view === 'bets' ? 'bets' : 'rounds';
    const searchRaw = String(req.query.search || '').trim();
    let result;
    if (view === 'bets') {
      result = await getDoubleBetsPage({
        targetTs, fromTs, toTs,
        searchIds,
        hash: searchRaw || null,
        limit: LOGS_PAGE_SIZE,
        offset: (page - 1) * LOGS_PAGE_SIZE,
      });
    } else {
      result = await getDoubleRoundsPage({
        targetTs, fromTs, toTs,
        hash: searchRaw || null,
        limit: LOGS_PAGE_SIZE,
        offset: (page - 1) * LOGS_PAGE_SIZE,
      });
    }
    res.json({
      rows: result.rows,
      total: result.total,
      page: Math.floor(result.offset / LOGS_PAGE_SIZE) + 1,
      pages: Math.max(1, Math.ceil(result.total / LOGS_PAGE_SIZE)),
    });
  } catch (e) {
    if (e instanceof TypeError) return res.status(400).json({ error: 'Invalid log query' });
    console.error('[BACKEND] Error double logs:', e.code || e.name);
    res.status(500).json({ error: 'Journal unavailable' });
  }
});

app.get('/api/admin/logs/double/round/:roundId', async (req, res) => {
  try {
    const details = (await getDoubleRoundDetails(req.params.roundId));
    if (!details.success) return res.status(404).json({ error: details.error });
    res.json(details);
  } catch (e) {
    console.error('[BACKEND] Round details error:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/physics/users', async (req, res) => {
  try {
    res.json(await getPhysicsPlayers());
  } catch (err) {
    console.error('[BACKEND] Ошибка физики:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// === 4.9 API нового фронтенда (дизайн) ===
app.use('/api/v2', require('./plainApi'));
// === 4.10 Статика нового фронтенда на /v2, параллельно старому ===
const plainFrontendPath = path.join(__dirname, '../frontend/plain');
if (fs.existsSync(plainFrontendPath)) {
  app.use('/v2', createPlainFrontendRouter(plainFrontendPath));
} else {
  console.warn('[BACKEND] Новый фронтенд не найден: ' + plainFrontendPath);
}

// === 5. Статика и роутинг фронтенда ===
if (fs.existsSync(frontendBuildPath)) {
  app.use(express.static(frontendBuildPath, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
  }));
  
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    res.sendFile(path.join(frontendBuildPath, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.send(`<h1>Mini App Backend</h1><p>Фронтенд не найден в ${frontendBuildPath}. Запустите npm run build в папке react.</p>`);
  });
}

// === 6. Запуск сервера ===
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[BACKEND] Сервер запущен на порту ${PORT}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[BACKEND] Порт ${PORT} занят!`);
  } else {
    console.error('[BACKEND] Критическая ошибка сервера:', err);
  }
});

server.keepAliveTimeout = 60000;
server.headersTimeout = 65000;

setInterval(() => {
  http.get(`http://127.0.0.1:${PORT}/api/health`, (res) => {
    res.on('data', () => {});
  }).on('error', () => {});
}, 15000);

// === WebSocket для онлайна ===
const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ noServer: true });

// Счетчик подключенных клиентов мини-аппа
let miniAppClients = 0;

// Обработка upgrade для WebSocket
server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url, `http://${request.headers.host}`).pathname;
  if (pathname === '/ws/online') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

wss.on('connection', (ws) => {
  miniAppClients++;
  // Отправляем текущий онлайн новому клиенту
  ws.send(JSON.stringify({ type: 'online_count', count: miniAppClients }));
  
  // Рассылаем обновленный онлайн всем клиентам
  const broadcast = () => {
    wss.clients.forEach(client => {
      if (client.readyState === 1) { // OPEN
        client.send(JSON.stringify({ type: 'online_count', count: miniAppClients }));
      }
    });
  };
  
  ws.on('close', () => {
    miniAppClients--;
    broadcast();
  });
  
  ws.on('error', () => {
    miniAppClients--;
    broadcast();
  });
});
