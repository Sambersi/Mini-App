document.addEventListener('DOMContentLoaded', () => {
  bindProfileUI();
  $('profile-retry').addEventListener('click', loadProfile);
  loadProfile();
  loadBonus();
  $('bonus-btn').addEventListener('click', openBonus);
  $('wheel-spin').addEventListener('click', claimBonus);
  for (const id of ['wheel-close', 'wheel-done']) $(id).addEventListener('click', () => $('bonus-dialog').close());
  $('bonus-dialog').addEventListener('cancel', event => { if (claimingBonus) event.preventDefault(); });
  $('bonus-dialog').addEventListener('close', () => {
    cancelAnimationFrame(idleFrame);
    resetContact();
    $('bonus-btn').focus();
  });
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
let idleFrame;
let wheelRotation = 0;
let wheelContact;
let displayedWheel;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');

function renderBonus(status, receivedAt = Date.now()) {
  bonusState = status;
  bonusReadyAt = receivedAt + status.availableIn * 1000;
  const progress = $('bonus-progress');
  const marks = 5;
  const spinsBeforeMega = status.megaEvery - 1;
  const filled = status.nextIsMega ? marks : Math.floor(status.progress * marks / spinsBeforeMega);
  progress.replaceChildren(...Array.from({ length: marks }, (_, i) => {
    const mark = document.createElement('span');
    mark.className = 'bonus-card__progress-bar';
    mark.classList.toggle('bonus-card__progress-bar--filled', i < filled);
    return mark;
  }));
  progress.setAttribute('aria-label', status.nextIsMega ? 'Следующий прокрут — мегабонус'
    : `${status.progress} из ${spinsBeforeMega} обычных прокрутов до мегабонуса`);
  drawBonusDisc($('bonus-preview'), status.sectors, status.nextIsMega);
  $('bonus-frame').src = frameFor(status.nextIsMega);
  const interval = status.intervalSeconds === 10 ? '10 секунд' : '2 часа';
  $('bonus-description').textContent = `Крути бонусное колесо каждые ${interval} и лутай PF! А на каждый ${status.megaEvery}-й прокрут забирай МЕГА бонус!`;
  clearInterval(bonusTimer);
  updateBonusTimer();
  if (status.availableIn > 0) bonusTimer = setInterval(updateBonusTimer, 250);
}

function updateBonusTimer() {
  const remaining = Math.max(0, Math.ceil((bonusReadyAt - Date.now()) / 1000));
  const button = $('bonus-btn');
  button.classList.toggle('bonus-card__btn--mega', Boolean(bonusState?.nextIsMega));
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
  resetContact();
  displayedWheel = { sectors, mega };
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
  wheelSound.unlock();
  wheelRotation = 0;
  setupWheel(bonusState.sectors, bonusState.nextIsMega);
  dialog.showModal();
  if (!motionPreference.matches) {
    let previous;
    function idle(timestamp) {
      if (!dialog.open) return;
      const elapsed = Math.min(32, timestamp - (previous ?? timestamp));
      previous = timestamp;
      turnWheel(wheelRotation + elapsed * 0.016, elapsed, displayedWheel.mega, false);
      idleFrame = requestAnimationFrame(idle);
    }
    idleFrame = requestAnimationFrame(idle);
  }
}

function resetContact() {
  wheelContact?.peg?.classList.remove('is-contact');
  $('wheel-arrow').style.removeProperty('transform');
  wheelContact = undefined;
}

function turnWheel(angle, elapsed, mega, spinning) {
  const disc = $('wheel-disc');
  const direction = angle < wheelRotation ? -1 : angle > wheelRotation ? 1 : (wheelContact?.direction ?? 1);
  const crossing = Math.floor(angle * direction / bonusSectorDegrees + 0.5);
  const state = wheelContact ??= { direction, crossing, tilt: 0, velocity: 0, glow: 0 };
  if (direction === state.direction && crossing !== state.crossing) {
    const strength = Math.min(1, Math.abs(angle - wheelRotation) / Math.max(elapsed, 1) / 0.5);
    if (!mega || spinning) wheelSound.tick(strength);
    if (!mega) {
      state.peg?.classList.remove('is-contact');
      const index = direction > 0 ? -crossing : crossing - 1;
      state.peg = disc.querySelectorAll('.wheel-peg')[(index % 8 + 8) % 8];
      state.peg?.classList.add('is-contact');
      state.glow = 75;
      state.velocity = -direction * (125 + 115 * strength);
    }
  }
  state.direction = direction;
  state.crossing = crossing;
  if (!mega) {
    // Integrate the damped spring in small steps so slow frames preserve the rebound.
    for (let remaining = elapsed; remaining > 0; remaining -= 8) {
      const dt = Math.min(8, remaining) / 1000;
      state.velocity += (-470 * state.tilt - 14 * state.velocity) * dt;
      state.tilt += state.velocity * dt;
    }
    state.glow -= elapsed;
    if (state.glow <= 0) state.peg?.classList.remove('is-contact');
    $('wheel-arrow').style.transform = `rotate(${state.tilt}deg)`;
  }
  wheelRotation = angle;
  disc.style.transform = `rotate(${angle}deg)`;
}

async function animateBonus(sector, mega, sectors) {
  const disc = $('wheel-disc');
  const reduce = motionPreference.matches;
  const angle = (360 - sector * bonusSectorDegrees) % 360;
  cancelAnimationFrame(idleFrame);
  $('bonus-dialog').classList.add('is-spin');
  if (!reduce) {
    const prizes = sectors.map(value => BigInt(value));
    const best = prizes.reduce((highest, prize) => prize > highest ? prize : highest);
    // When the best prize is adjacent, approach the real winning sector from that side.
    const direction = prizes[sector] < best && prizes[(sector + 7) % 8] === best &&
      prizes[(sector + 1) % 8] !== best ? -1 : 1;
    const initial = wheelRotation;
    const distance = ((angle - initial) * direction % 360 + 360) % 360;
    const target = initial + direction * (distance + (mega ? 6 : 5) * 360);
    await rotateToSector(initial, target, mega);
  } else {
    disc.style.transform = `rotate(${angle}deg)`;
  }
  resetContact();
  disc.querySelectorAll('.wheel-label')[sector]?.classList.add('wheel-label--winner');
  disc.style.setProperty('--wheel-highlight', `${(sector - 0.5) * bonusSectorDegrees}deg`);
  disc.classList.add('wheel-disc--winner');
  if (!reduce) await new Promise(resolve => setTimeout(resolve, 900));
}

function rotateToSector(initial, target, mega) {
  const lamps = $('wheel-lamps').children;
  const duration = mega ? 5600 : 4800;
  let started;
  let previous;
  let nextFlash = 0;

  return new Promise(resolve => {
    function frame(timestamp) {
      started ??= timestamp;
      const elapsed = Math.min(32, timestamp - (previous ?? timestamp));
      previous = timestamp;
      const progress = Math.min(1, (timestamp - started) / duration);
      const angle = initial + (target - initial) * (1 - (1 - progress) ** 3.5);
      turnWheel(angle, elapsed, mega, true);

      if (mega && timestamp >= nextFlash) {
        for (const lamp of lamps) lamp.classList.toggle('is-lit', Math.random() < 0.32);
        nextFlash = timestamp + 160;
      }

      if (progress < 1) requestAnimationFrame(frame);
      else {
        for (const lamp of lamps) lamp.classList.remove('is-lit');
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
  wheelSound.unlock();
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
    const receivedAt = Date.now();
    if (!response.ok) {
      renderBonus(result, receivedAt);
      setupWheel(result.sectors, result.nextIsMega);
      $('wheel-message').textContent = result.error === 'SETTINGS_CHANGED'
        ? 'Суммы обновились. Нажмите «Крутить» ещё раз.' : 'Бонус пока недоступен.';
      return;
    }
    try {
      if (Number.isInteger(result.sector)) {
        if (displayedWheel.mega !== result.isMega ||
            displayedWheel.sectors.join() !== result.resultSectors.join()) {
          setupWheel(result.resultSectors, result.isMega);
        }
        $('wheel-message').textContent = '';
        wheelSound.start();
        await animateBonus(result.sector, result.isMega, result.resultSectors);
      }
    } finally {
      renderBonus(result, receivedAt);
    }
    $('wheel-amount').textContent = profileAmount(result.amount);
    $('wheel-message').textContent = result.nominal && result.nominal !== result.amount ? 'Сработал лимит баланса.' : '';
    dialog.classList.add('is-result');
    spinButton.classList.add('hidden');
    $('wheel-reward').classList.remove('hidden');
    wheelSound.reward(result.isMega);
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
