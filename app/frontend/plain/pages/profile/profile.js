document.addEventListener('DOMContentLoaded', () => {
  bindProfileUI();
  $('profile-retry').addEventListener('click', loadProfile);
  loadProfile();
  loadBonus();
  $('bonus-btn').addEventListener('click', claimBonus);
});

const profileAmount = value => value == null ? '—' : BigInt(value).toLocaleString('ru-RU');

function profileFeedback(message, retry = false) {
  $('profile-message').textContent = message;
  $('profile-feedback').classList.toggle('hidden', !message);
  $('profile-retry').classList.toggle('hidden', !retry);
}

async function loadProfile() {
  if (!userId || !telegramInitData()) {
    profileFeedback('Откройте F Bot из Telegram.');
    return;
  }

  profileFeedback('Загрузка профиля…');
  try {
    const response = await fetch(`${API}/api/v2/user/${encodeURIComponent(userId)}`);
    if (response.status === 404) {
      profileFeedback('Зарегистрируйтесь в F Bot командой «рег».');
      return;
    }
    if (response.status === 401) {
      profileFeedback('Закройте приложение и откройте его снова из F Bot.');
      return;
    }
    if (response.status === 403) {
      profileFeedback('Профиль недоступен для этого аккаунта.');
      return;
    }
    if (!response.ok) throw new Error('Profile unavailable');
    const profile = await response.json();
    $('nickname').textContent = profile.username || '—';
    $('id-value').textContent = profile.numeric_id ?? '—';
    $('status-value').textContent = profile.topStatus || '—';
    $('account-level').textContent = profile.account_level == null ? '' : `Ур. ${profile.account_level}`;
    $('pf-amount').textContent = profileAmount(profile.balance);
    $('df-amount').textContent = profileAmount(profile.df_balance);
    $('card-amount').textContent = profileAmount(profile.card_balance);

    const results = await Promise.allSettled([
      fetch(`${API}/api/fortune/tickets/${userId}`).then(async result => {
        if (!result.ok) throw new Error('Tickets unavailable');
        $('ticket-count').textContent = profileAmount((await result.json()).tickets);
      }),
      fetch(`${API}/api/admin/check/${userId}`).then(async result => {
        if (!result.ok) throw new Error('Role unavailable');
        $('admin-enter').classList.toggle('hidden', !(await result.json()).isAdmin);
      }),
    ]);
    const partial = results.some(result => result.status === 'rejected');
    profileFeedback(partial ? 'Часть данных недоступна.' : '', partial);
  } catch {
    profileFeedback('Не удалось загрузить профиль.', true);
  }
}

function bindProfileUI() {
  document.querySelectorAll('[data-buy]').forEach(button => button.addEventListener('click', () => showModal('Покупка валюты в боте через команду «донат».')));
  document.querySelectorAll('[data-help]').forEach(button => button.addEventListener('click', () => showModal('Справка в боте по команде «помощь».')));
  $('channel-open').addEventListener('click', () => {
    const url = 'https://t.me/FBot42';
    if (TG?.openTelegramLink) TG.openTelegramLink(url);
    else window.open(url, '_blank', 'noopener');
  });
}

let currentSpin = null;
let bonusReadyAt = 0;
let bonusTimer;
let claimingBonus = false;

function renderBonus(status) {
  currentSpin = status.spin;
  bonusReadyAt = Date.now() + status.availableIn * 1000;
  const progress = $('bonus-progress');
  progress.replaceChildren(...Array.from({ length: status.megaEvery }, (_, i) => {
    const mark = document.createElement('span');
    mark.className = 'bonus-card__progress-bar';
    mark.classList.toggle('bonus-card__progress-bar--filled', i < status.progress);
    return mark;
  }));
  progress.setAttribute('aria-label', `${status.progress} из ${status.megaEvery} до двойного бонуса`);
  clearInterval(bonusTimer);
  updateBonusTimer();
  if (status.availableIn > 0) bonusTimer = setInterval(updateBonusTimer, 250);
}

function updateBonusTimer() {
  const remaining = Math.max(0, Math.ceil((bonusReadyAt - Date.now()) / 1000));
  const button = $('bonus-btn');
  if (remaining === 0) {
    clearInterval(bonusTimer);
    button.textContent = 'Забрать бонус';
  } else {
    const time = [Math.floor(remaining / 3600), Math.floor(remaining / 60) % 60, remaining % 60];
    button.textContent = 'Через ' + time.map(part => String(part).padStart(2, '0')).join(':');
  }
  button.disabled = remaining > 0 || claimingBonus;
}

async function loadBonus() {
  const button = $('bonus-btn');
  if (!userId || !telegramInitData()) {
    button.textContent = 'Откройте из Telegram';
    return;
  }
  try {
    const response = await fetch(`${API}/api/v2/bonus/status/${userId}`);
    if (!response.ok) throw new Error('Bonus unavailable');
    renderBonus(await response.json());
  } catch {
    button.textContent = 'Обновить бонус';
    button.disabled = false;
  }
}

async function claimBonus() {
  if (currentSpin === null) return loadBonus();
  if (claimingBonus || Date.now() < bonusReadyAt) return;
  claimingBonus = true;
  updateBonusTimer();
  try {
    const response = await fetch('/api/v2/bonus/spin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spin: currentSpin }),
    });
    if (!response.ok && response.status !== 425 && response.status !== 409) throw new Error('Bonus unavailable');
    const result = await response.json();
    renderBonus(result);
    if (response.ok) {
      showModal(BigInt(result.amount) ? `Начислено ${profileAmount(result.amount)} PF` : 'На основном балансе достигнут лимит.');
      await loadProfile();
    }
  } catch {
    showModal('Не удалось получить результат. Нажмите «Забрать бонус» ещё раз.');
  } finally {
    claimingBonus = false;
    updateBonusTimer();
  }
}
