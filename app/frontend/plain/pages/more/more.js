document.addEventListener('DOMContentLoaded', () => {
  const sound = $('wheel-sound-enabled');
  const syncSound = () => { sound.checked = wheelSound.isEnabled(); };
  syncSound();
  sound.addEventListener('change', () => wheelSound.setEnabled(sound.checked));
  window.addEventListener('pageshow', syncSound);
  const privacy = $('privacy-link');
  const loadPrivacy = fetch('/api/v2/links').then(async response => {
    if (!response.ok) throw new Error('Privacy link unavailable');
    const { privacyPolicy } = await response.json();
    if (!privacyPolicy) throw new Error('Privacy link unavailable');
    privacy.href = privacyPolicy;
    privacy.removeAttribute('aria-disabled');
    privacy.addEventListener('click', event => {
      if (!TG?.openLink) return;
      try {
        TG.openLink(privacyPolicy, { try_instant_view: false });
        event.preventDefault();
      } catch { /* Keep the new-tab link available in older clients. */ }
    });
  }).catch(() => { privacy.title = 'Ссылка пока недоступна.'; });

  async function revealMenu() {
    const retry = $('more-retry');
    retry.disabled = true;
    try {
      $('more-tech').classList.toggle('hidden', !await preloadTechAccess());
      retry.classList.add('hidden');
    } catch {
      retry.classList.remove('hidden');
    } finally {
      await loadPrivacy;
      retry.disabled = false;
      $('more-loading').classList.add('hidden');
      $('more-links').classList.remove('hidden');
    }
  }
  $('more-retry').addEventListener('click', revealMenu);
  revealMenu();

  const form = $('promo-form');
  const input = $('promo-code');
  const result = $('promo-result');
  const button = $('promo-submit');
  let request;
  let submitting = false;
  const updateButton = () => {
    const hasCode = Boolean(input.value.trim());
    button.classList.toggle('promo-submit--ready', hasCode);
    button.disabled = submitting || !hasCode;
  };

  function openLinkedItem() {
    const item = document.getElementById(location.hash.slice(1));
    if (item?.matches('details.more-item')) item.open = true;
  }
  window.addEventListener('hashchange', openLinkedItem);
  openLinkedItem();
  updateButton();
  input.addEventListener('input', () => { request = undefined; updateButton(); });
  window.addEventListener('pageshow', updateButton);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!telegramInitData()) {
      result.textContent = 'Откройте F Bot из Telegram.';
      return;
    }
    const name = input.value.trim();
    if (!name || submitting) return;
    submitting = input.disabled = true;
    updateButton();
    try {
      request ??= { name, attempt: crypto.randomUUID() };
      const response = await fetch('/api/v2/promo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
      });
      if (!response.ok) {
        const error = response.status === 409 ? (await response.json()).error : null;
        const reasons = {
          PROMO_NOT_FOUND: 'Промокод не найден.', PROMO_ALREADY_ACTIVATED: 'Вы уже активировали этот код.',
          PROMO_EXPIRED: 'Срок действия истёк.', PROMO_EXHAUSTED: 'Активации закончились.',
          PROMO_ROLE_DENIED: 'Нужен другой статус.', PROMO_AUDIENCE_DENIED: 'Промокод недоступен для вашего аккаунта.',
        };
        result.textContent = reasons[error] || (response.status === 403 ? 'Активация недоступна для вашего аккаунта.' : 'Не удалось активировать код.');
        return;
      }
      const { prizeAmount, prizeType } = await response.json();
      const labels = { balance: 'PF', df_balance: 'DF', npf_shares: 'NPF', tickets: 'билетов',
        container_type_1: 'контейнеров', container_type_2: 'контейнеров', container_type_3: 'GOLD-контейнеров', card_balance: 'PF на карту' };
      result.textContent = `Начислено ${BigInt(prizeAmount).toLocaleString('ru-RU')} ${labels[prizeType] || prizeType}`;
      input.value = '';
      request = undefined;
    } catch {
      result.textContent = 'Связь прервалась. Повторите попытку.';
    } finally {
      submitting = input.disabled = false;
      updateButton();
    }
  });
});
