document.addEventListener('DOMContentLoaded', () => {
  bindProfileUI();
  $('profile-retry').addEventListener('click', loadProfile);
  loadProfile();
});

const profileAmount = value => value == null ? '—' : BigInt(value).toLocaleString('ru-RU');

function profileFeedback(message, retry = false) {
  $('profile-message').textContent = message;
  $('profile-feedback').classList.toggle('hidden', !message);
  $('profile-retry').classList.toggle('hidden', !retry);
}

async function loadProfile() {
  if (!userId || !TG?.initData) {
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
  $('promo-open').addEventListener('click', () => showModal('Для активации отправьте боту «промо [код]».'));
  $('channel-open').addEventListener('click', () => {
    const url = 'https://t.me/FBot42';
    if (TG?.openTelegramLink) TG.openTelegramLink(url);
    else window.open(url, '_blank', 'noopener');
  });
}
