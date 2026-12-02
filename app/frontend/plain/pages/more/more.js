document.addEventListener('DOMContentLoaded', () => {
  fetch('/api/v2/links').then(async response => {
    if (!response.ok) return;
    const { privacyPolicy } = await response.json();
    if (privacyPolicy) $('privacy-link').href = privacyPolicy;
  }).catch(() => {});

  if (userId) fetch(`/api/admin/check/${userId}`).then(async response => {
    if (response.ok && (await response.json()).isAdmin) $('admin-enter').classList.remove('hidden');
  }).catch(() => {});

  const form = $('promo-form');
  const input = $('promo-code');
  const result = $('promo-result');
  let request;
  input.addEventListener('input', () => { request = undefined; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!telegramInitData()) {
      result.textContent = 'Откройте F Bot из Telegram.';
      return;
    }
    const name = input.value.trim();
    if (!name) return;
    const button = form.querySelector('button');
    input.disabled = button.disabled = true;
    request ??= { name, attempt: crypto.randomUUID() };
    try {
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
      input.disabled = button.disabled = false;
    }
  });
});
