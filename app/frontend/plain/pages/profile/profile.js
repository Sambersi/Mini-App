document.addEventListener('DOMContentLoaded', () => {
  bindProfileUI();
  $('profile-retry').addEventListener('click', loadProfile);
  loadProfile();
  loadBonus();
  $('bonus-btn').addEventListener('click', openBonus);
  $('wheel-spin').addEventListener('click', claimBonus);
  for (const id of ['wheel-close', 'wheel-done']) $(id).addEventListener('click', () => $('bonus-dialog').close());
  $('bonus-dialog').addEventListener('cancel', event => { if (claimingBonus) event.preventDefault(); });
  $('bonus-dialog').addEventListener('close', () => $('bonus-btn').focus());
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
    $('pf-amount').textContent = profileAmount(profile.balance);
    $('df-amount').textContent = profileAmount(profile.df_balance);

    const tickets = await fetch(`${API}/api/fortune/tickets/${userId}`).catch(() => null);
    const partial = !tickets?.ok;
    if (!partial) $('ticket-count').textContent = profileAmount((await tickets.json()).tickets);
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

let bonusState;
let bonusReadyAt = 0;
let bonusTimer;
let claimingBonus = false;

function renderBonus(status) {
  bonusState = status;
  bonusReadyAt = Date.now() + status.availableIn * 1000;
  const progress = $('bonus-progress');
  progress.replaceChildren(...Array.from({ length: status.megaEvery }, (_, i) => {
    const mark = document.createElement('span');
    mark.className = 'bonus-card__progress-bar';
    mark.classList.toggle('bonus-card__progress-bar--filled', i < status.progress);
    return mark;
  }));
  progress.setAttribute('aria-label', `${status.progress} из ${status.megaEvery} до мегабонуса`);
  drawBonusDisc($('bonus-preview'), status.sectors, status.nextIsMega);
  $('bonus-frame').src = frameFor(status.nextIsMega);
  const interval = status.intervalSeconds === 10 ? '10 секунд' : '2 часа';
  $('bonus-description').textContent = `Крути бонусное колесо каждые ${interval} и лутай PF! А на каждый 6-й прокрут забирай МЕГА бонус!`;
  clearInterval(bonusTimer);
  updateBonusTimer();
  if (status.availableIn > 0) bonusTimer = setInterval(updateBonusTimer, 250);
}

function updateBonusTimer() {
  const remaining = Math.max(0, Math.ceil((bonusReadyAt - Date.now()) / 1000));
  const button = $('bonus-btn');
  if (!remaining) {
    clearInterval(bonusTimer);
    button.textContent = bonusState?.nextIsMega ? 'Забрать мегабонус' : 'Забрать бонус';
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

function frameFor(mega) {
  return '/v2/img/' + (mega ? 'mega-frame.png' : 'bonus-frame.png');
}

function setupWheel(sectors, mega) {
  $('wheel-title').textContent = mega ? 'Мегаколесо' : 'Бонусное колесо';
  $('wheel-frame').src = frameFor(mega);
  $('wheel-arrow').classList.toggle('hidden', mega);
  drawBonusDisc($('wheel-disc'), sectors, mega, { pegs: true });
  // Centres of the lamps on the original 1280 × 1244 gold frame.
  const lampCentres = [[454, 138], [294, 234], [178, 390], [122, 610], [178, 850],
    [294, 1006], [454, 1102], [639, 1138], [826, 1102], [986, 1006], [1102, 850],
    [1158, 610], [1102, 390], [986, 234], [826, 138]];
  $('wheel-lamps').replaceChildren(...(mega ? lampCentres.map(([x, y]) => {
    const lamp = document.createElement('span');
    lamp.className = 'wheel-lamp';
    lamp.style.setProperty('--x', x / 1280 * 100 + '%');
    lamp.style.setProperty('--y', y / 1244 * 100 + '%');
    return lamp;
  }) : []));
}

function openBonus() {
  if (!bonusState) return loadBonus();
  if (claimingBonus || Date.now() < bonusReadyAt) return;
  const dialog = $('bonus-dialog');
  dialog.classList.remove('is-spin', 'is-result');
  $('wheel-spin').classList.remove('hidden');
  $('wheel-spin').disabled = false;
  $('wheel-reward').classList.add('hidden');
  $('wheel-message').textContent = 'Крути и выигрывай';
  setupWheel(bonusState.sectors, bonusState.nextIsMega);
  dialog.showModal();
}

async function animateBonus(sector, mega) {
  const disc = $('wheel-disc');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const angle = (360 - sector * bonusSectorDegrees) % 360;
  const cssRotation = getComputedStyle(disc).transform;
  $('bonus-dialog').classList.add('is-spin');
  if (!reduce) {
    const matrix = cssRotation === 'none' ? null : new DOMMatrixReadOnly(cssRotation);
    const initial = matrix ? (Math.atan2(matrix.b, matrix.a) * 180 / Math.PI + 360) % 360 : 0;
    const target = angle + (mega ? 6 : 5) * 360;
    await rotateToSector(disc, initial, target, mega);
  }
  disc.style.transform = `rotate(${angle}deg)`;
  disc.querySelectorAll('.wheel-label')[sector]?.classList.add('wheel-label--winner');
  disc.style.setProperty('--wheel-highlight', `${(sector - 0.5) * bonusSectorDegrees}deg`);
  disc.classList.add('wheel-disc--winner');
  if (!reduce) await new Promise(resolve => setTimeout(resolve, 900));
}

function rotateToSector(disc, initial, target, mega) {
  const arrow = $('wheel-arrow');
  const lamps = $('wheel-lamps').children;
  const duration = mega ? 4400 : 3600;
  let started;
  let previous;
  let tilt = 0;
  let velocity = 0;
  let nextFlash = 0;

  return new Promise(resolve => {
    function frame(timestamp) {
      started ??= timestamp;
      const elapsed = Math.min(0.032, (timestamp - (previous ?? timestamp)) / 1000);
      previous = timestamp;
      const progress = Math.min(1, (timestamp - started) / duration);
      const angle = initial + (target - initial) * (1 - (1 - progress) ** 5);
      disc.style.transform = `rotate(${angle}deg)`;

      if (mega && timestamp >= nextFlash) {
        for (const lamp of lamps) lamp.classList.toggle('is-lit', Math.random() < 0.32);
        nextFlash = timestamp + 160;
      } else if (!mega) {
        const phase = (angle / bonusSectorDegrees + 0.5) % 1;
        const springTarget = phase < 0.18 ? -11 * (1 - phase / 0.18) : 0;
        velocity += (320 * (springTarget - tilt) - 16 * velocity) * elapsed;
        tilt += velocity * elapsed;
        arrow.style.transform = `rotate(${tilt}deg)`;
      }

      if (progress < 1) requestAnimationFrame(frame);
      else {
        for (const lamp of lamps) lamp.classList.remove('is-lit');
        arrow.style.removeProperty('transform');
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

async function claimBonus() {
  if (claimingBonus || !bonusState) return;
  const dialog = $('bonus-dialog');
  const spinButton = $('wheel-spin');
  claimingBonus = true;
  spinButton.disabled = $('wheel-close').disabled = true;
  $('wheel-message').textContent = 'Получаем результат…';
  try {
    const response = await fetch('/api/v2/bonus/spin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spin: bonusState.spin, version: bonusState.version }),
    });
    if (!response.ok && response.status !== 425 && response.status !== 409) throw new Error('Bonus unavailable');
    const result = await response.json();
    renderBonus(result);
    if (!response.ok) {
      setupWheel(result.sectors, result.nextIsMega);
      $('wheel-message').textContent = result.error === 'SETTINGS_CHANGED'
        ? 'Суммы обновились. Нажмите «Крутить» ещё раз.' : 'Бонус пока недоступен.';
      return;
    }
    if (Number.isInteger(result.sector)) {
      setupWheel(result.resultSectors, result.isMega);
      $('wheel-message').textContent = '';
      await animateBonus(result.sector, result.isMega);
    }
    $('wheel-amount').textContent = profileAmount(result.amount);
    $('wheel-message').textContent = result.nominal && result.nominal !== result.amount ? 'Сработал лимит баланса.' : '';
    dialog.classList.add('is-result');
    spinButton.classList.add('hidden');
    $('wheel-reward').classList.remove('hidden');
    $('wheel-done').focus();
    loadProfile();
  } catch {
    $('wheel-message').textContent = 'Связь прервалась. Нажмите «Крутить» ещё раз.';
  } finally {
    claimingBonus = false;
    $('wheel-close').disabled = false;
    spinButton.disabled = Date.now() < bonusReadyAt && !dialog.classList.contains('is-result');
    updateBonusTimer();
  }
}
