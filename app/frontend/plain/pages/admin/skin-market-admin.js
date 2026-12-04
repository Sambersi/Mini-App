'use strict';

window.SkinMarketAdmin = (() => {
  const node = (tag, text, cls = '') => {const element = document.createElement(tag); element.textContent = text || ''; element.className = cls; if (tag === 'form') element.onsubmit = event => event.preventDefault(); return element;};
  const value = input => input == null ? '—' : typeof input === 'object' ? JSON.stringify(input) : String(input);
  async function mount(target, {request, status}) {
    target.replaceChildren();
    const toolbar = node('nav', '', 'logs-row skin-market-toolbar'), body = node('section', '', 'skin-market-body');
    target.append(toolbar, body);
    const act = (label, work) => {
      const button = node('button', label, 'btn-mini ghost'); button.type = 'button';
      button.onclick = async () => {button.disabled = true; try {await work();} catch {status('Не удалось выполнить операцию. Обновите данные и проверьте параметры.');} finally {button.disabled = false;}};
      return button;
    };
    const post = (path, data) => request('skins/market/' + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
    const input = (form, label, initial = '', type = 'text') => {
      const row = node('label', label), field = node(type === 'textarea' ? 'textarea' : 'input', '', 'input');
      if (type !== 'textarea') field.type = type;
      if (type === 'checkbox') field.checked = Boolean(initial); else field.value = initial;
      row.append(field); form.append(row); return field;
    };
    const dump = (parent, title, data) => {
      const section = node('section', '', 'tech-card glass-card'); section.append(node('h3', title));
      const pre = node('pre', JSON.stringify(data, null, 2)); pre.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px'; section.append(pre); parent.append(section);
    };
    async function overview() {
      const data = await request('skins/market/overview'); body.replaceChildren();
      body.append(node('p', Number(data.control.paused) ? 'Рынок приостановлен' : 'Рынок открыт'));
      body.append(act(Number(data.control.paused) ? 'Открыть рынок' : 'Приостановить рынок', async () => {
        if (!confirm('Изменить состояние рынка?')) return;
        await post('pause', {operationKey: crypto.randomUUID(), paused: !Number(data.control.paused)}); await overview();
      }));
      dump(body, 'Резервы заявок', data.reserves); dump(body, 'Оборот и комиссии', data.totals); dump(body, 'Фоновые снятия предложений', data.jobs);
    }
    async function table(view, before) {
      const data = await request('skins/market/' + view + (before ? '?before=' + before : ''));
      body.replaceChildren();
      for (const row of data) {
        const card = node('article', '', 'tech-card glass-card');
        card.append(node('h3', (row.name || row.id || row.player_id) + ' · ' + (row.state || row.asset || '')), node('p', Object.entries(row).filter(([key]) => !['snapshot', 'images_json', 'message', 'resolution'].includes(key)).map(([key, field]) => key + ' — ' + value(field)).join('\n')));
        card.style.whiteSpace = 'pre-wrap';
        if (view === 'trades') card.append(act('Открыть сделку', () => tradeDetail(row.id)));
        else if (view === 'appeals') card.append(act('Разобрать обращение', () => appealDetail(row)));
        else card.append(act('Подробности', () => {const panel = TechDetail.open(view + ' · ' + (row.id || row.player_id)); dump(panel, 'Запись', row);}));
        body.append(card);
      }
      if (!data.length) body.append(node('p', 'Записей нет'));
      if (data.length === 50 && data.at(-1).id) body.append(act('Следующие', () => table(view, data.at(-1).id)));
    }
    async function tradeDetail(id) {
      const data = await request('skins/market/trade/' + id), panel = TechDetail.open('Сделка №' + id);
      for (const [title, entry] of [['Сделка', data.trade], ['Участники', data.parties], ['Текущий экземпляр', data.instance], ['Объявление / заявка', data.offer], ['Проводки кошельков', data.walletEntries], ['Проводки банка', data.bankEntries], ['История экземпляра и условий', data.audit]]) dump(panel, title, entry);
      const freeze = node('section', '', 'tech-card glass-card'); freeze.append(node('h3', 'Торговля экземпляром'));
      const reason = input(freeze, 'Причина', '', 'textarea');
      freeze.append(act(Number(data.instance?.market_frozen) ? 'Разморозить экземпляр' : 'Заморозить экземпляр', async () => {
        if (!reason.value.trim() || !confirm('Изменить доступность экземпляра для рынка?')) return;
        await post('freeze', {instanceId: data.trade.instance_id, frozen: !Number(data.instance?.market_frozen), reason: reason.value, operationKey: crypto.randomUUID()}); await tradeDetail(id);
      })); panel.append(freeze);
      const compensation = node('form', '', 'tech-card glass-card'); compensation.append(node('h3', 'Компенсация по сделке'));
      const recipient = node('select', '', 'input');
      for (const playerId of [data.trade.buyer_id, data.trade.seller_id]) {
        const player = data.parties.find(party => party.telegram_id === playerId);
        const option = node('option', (player?.display_name || playerId) + ' · ID ' + (player?.numeric_id || '—')); option.value = playerId; recipient.append(option);
      }
      compensation.append(recipient);
      const asset = node('select', '', 'input'); for (const currency of ['PF', 'DF']) {const option = node('option', currency); option.value = currency; asset.append(option);} compensation.append(asset);
      const amount = input(compensation, 'Сумма'), explanation = input(compensation, 'Причина', '', 'textarea');
      const operationKey = crypto.randomUUID();
      compensation.append(act('Подтвердить компенсацию', async () => {
        if (!explanation.value.trim() || !confirm(asset.value === 'PF' ? 'PF будут списаны из свободного резерва банка. Продолжить?' : 'DF будут списаны с вашего личного игрового баланса. Продолжить?')) return;
        await post('compensate', {tradeId: id, playerId: recipient.value, asset: asset.value, amount: amount.value, reason: explanation.value, operationKey}); await tradeDetail(id); status('Компенсация проведена');
      })); panel.append(compensation);
      for (const appeal of data.appeals) panel.append(act('Обращение №' + appeal.id, () => appealDetail(appeal)));
    }
    async function appealDetail(appeal) {
      const panel = TechDetail.open('Обращение №' + appeal.id); dump(panel, 'Обращение', appeal);
      const images = typeof appeal.images_json === 'string' ? JSON.parse(appeal.images_json) : appeal.images_json;
      for (const id of images || []) {
        const response = await fetch('/api/admin/tech/skins/evidence/' + id); if (!response.ok) continue;
        const image = node('img'); image.style.width = '100%';
        const url = URL.createObjectURL(await response.blob()); image.src = url; image.onload = () => URL.revokeObjectURL(url); panel.append(image);
      }
      panel.append(act('Сделка №' + appeal.trade_id, () => tradeDetail(appeal.trade_id)));
      if (appeal.state === 'open') {
        const resolution = input(panel, 'Решение', '', 'textarea'), operationKey = crypto.randomUUID();
        panel.append(act('Закрыть обращение', async () => {
          if (!resolution.value.trim() || !confirm('Сохранить решение и закрыть обращение?')) return;
          await post('resolve', {appealId: appeal.id, resolution: resolution.value, operationKey}); TechDetail.close(); await table('appeals');
        }));
      }
    }
    async function restrictions() {
      await table('restrictions');
      const form = node('form', '', 'tech-card glass-card'); form.append(node('h3', 'Ограничения игрока'));
      const id = input(form, 'Игровой или Telegram ID'), buy = input(form, 'Запретить покупку', false, 'checkbox'), sell = input(form, 'Запретить продажу', false, 'checkbox');
      const expires = input(form, 'До указанного времени, пусто — бессрочно', '', 'datetime-local'), reason = input(form, 'Причина', '', 'textarea');
      form.append(act('Сохранить ограничение', async () => {
        const player = await request('skins/market/player/' + encodeURIComponent(id.value.trim()));
        if (!reason.value.trim() || !confirm('Изменить ограничения игрока ' + player.name + ' (id: ' + player.numeric_id + ')? Затронутые предложения будут сняты.')) return;
        await post('restriction', {operationKey: crypto.randomUUID(), playerId: player.id, buyBlocked: buy.checked, sellBlocked: sell.checked, expiresMs: expires.value ? new Date(expires.value).getTime() : null, reason: reason.value}); await restrictions();
      })); body.prepend(form);
    }
    async function audit(before) {
      const query = new URLSearchParams(); if (before) query.set('before', before);
      const data = await request('skins/audit?' + query); body.replaceChildren();
      const filters = node('div', '', 'logs-row'), entity = input(filters, 'Сущность (trade / instance / offer / skin)'), id = input(filters, 'ID');
      filters.append(act('Найти', async () => {
        const rows = await request('skins/audit?' + new URLSearchParams({entity: entity.value, id: id.value})); render(rows);
      })); body.append(filters);
      function render(rows) {
        for (const old of body.querySelectorAll('.skin-audit-results')) old.remove();
        const results = node('div', '', 'skin-audit-results'); body.append(results);
        for (const row of rows) dump(results, row.id + ' · ' + row.action + ' · ' + new Date(Number(row.ts)).toLocaleString('ru-RU'), row);
        results.append(act('Скачать эту страницу JSON', () => {
          const blob = new Blob([JSON.stringify(rows, null, 2)], {type: 'application/json'}), url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'skin-market-audit.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        }));
        if (rows.length === 100) results.append(act('Следующие', () => audit(rows.at(-1).id)));
      }
      render(data);
    }
    for (const [label, work] of [['Обзор', overview], ['Допущенные скины и пороги', () => SkinAdmin.mount(body, {request, status, market: true})], ['Объявления и заявки', () => table('offers')], ['Сделки', () => table('trades')], ['Ограничения', restrictions], ['Обращения', () => table('appeals')], ['Журнал', () => audit()], ['Фоновые задачи', () => table('jobs')], ['Уведомления', () => table('notifications')]]) toolbar.append(act(label, work));
    await overview();
  }
  return {mount};
})();
