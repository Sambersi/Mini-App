const API = '';
const TG = window.Telegram?.WebApp;
const $ = (id) => document.getElementById(id);
let userId = null;
let ws = null;

document.addEventListener('DOMContentLoaded', () => {
  if (TG) {
    TG.ready?.();
    TG.expand?.();
    const photo = (TG.initDataUnsafe?.user ?? telegramLaunchUser())?.photo_url;
    if (photo) { const img = $('avatar-img'); if (img) { img.src = photo; img.style.display = 'block'; } }
  }
  const player = TG?.initDataUnsafe?.user ?? telegramLaunchUser();
  userId = player?.id ?? null;
  if (userId && telegramInitData() && !location.pathname.includes('/admin/')) preloadTechAccess().catch(() => {});
  bindModal();
  connectOnlineWS();
});

// --- Онлайн (WebSocket + фолбэк REST) ---
function updateOnlineText(count) {
  const el = $('online-text');
  if (el) el.textContent = `онлайн: ${count}`;
  document.querySelectorAll('.online-text-mirror').forEach(m => { m.textContent = `онлайн: ${count}`; });
}

function connectOnlineWS() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws/online`;
  try {
    ws = new WebSocket(wsUrl);
    ws.onopen = () => console.log('[WS] Подключено к серверу онлайна');
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'online_count') updateOnlineText(data.count);
      } catch (e) { console.error('[WS] Ошибка парсинга:', e); }
    };
    ws.onerror = (err) => console.error('[WS] Ошибка соединения:', err);
    ws.onclose = () => { console.log('[WS] Переподключение через 5 сек...'); setTimeout(connectOnlineWS, 5000); };
  } catch (e) {
    console.error('[WS] Не удалось создать WebSocket:', e);
    fallbackOnlinePolling();
  }
}

async function fallbackOnlinePolling() {
  try {
    const d = await (await fetch(`${API}/api/online`)).json();
    updateOnlineText(d.online);
  } catch (e) { console.error('[REST] Ошибка онлайна:', e); }
  setTimeout(fallbackOnlinePolling, 30000);
}

// === МОДАЛКА ДИЗАЙНЕРА (вместо alert) ===
function openModal() {
  const o = $('modalOverlay');
  if (o) o.classList.add('active');
}

function closeModal() {
  const o = $('modalOverlay');
  if (o) o.classList.remove('active');
}

function showModal(text, bodyHtml) {
  const t = $('modalText');
  if (t) t.textContent = text || '';
  const b = $('modalBody');
  if (b) {
    if (bodyHtml) { b.hidden = false; b.innerHTML = bodyHtml; }
    else { b.hidden = true; b.innerHTML = ''; }
  }
  openModal();
}

function bindModal() {
  const closeBtn = $('modalClose');
  const overlay = $('modalOverlay');
  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  if (overlay) overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
}
let pendingTechAccess;
function preloadTechAccess() {
  if (!userId || !telegramInitData()) return Promise.resolve(false);
  if (pendingTechAccess) return pendingTechAccess;
  const key = 'fbot-role:' + userId;
  try {
    const cached = JSON.parse(sessionStorage.getItem(key));
    if (cached && cached.expires > Date.now()) return Promise.resolve(cached.allowed);
  } catch {}
  pendingTechAccess = fetch('/api/admin/check/' + encodeURIComponent(userId), { signal: AbortSignal.timeout?.(5000) })
    .then(async response => {
      if (!response.ok) throw new Error('Role unavailable');
      const allowed = (await response.json()).isAdmin === true;
      try { sessionStorage.setItem(key, JSON.stringify({ allowed, expires: Date.now() + 30000 })); } catch {}
      return allowed;
    }).finally(() => { pendingTechAccess = undefined; });
  return pendingTechAccess;
}
