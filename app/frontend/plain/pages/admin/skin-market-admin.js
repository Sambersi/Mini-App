'use strict';

window.SkinMarketAdmin = (() => {
  const node = (tag, text, cls = '') => {const element = document.createElement(tag); element.textContent = text || ''; element.className = cls; if (tag === 'form') element.onsubmit = event => event.preventDefault(); return element;};
  const labels = {id:'Номер записи',player_id:'Telegram ID игрока',buy_blocked:'Покупка запрещена',sell_blocked:'Продажа запрещена',expires_ms:'Действует до',reason:'Причина',actor_id:'Telegram ID администратора',updated_ms:'Обновлено',created_ms:'Создано',finished_ms:'Завершено',ts:'Дата',owner_id:'Telegram ID владельца',side:'Предложение',skin_id:'ID шаблона',instance_id:'ID экземпляра',asset:'Валюта',price:'Цена',quantity:'Количество',remaining:'Осталось',filled:'Исполнено',reserved_amount:'Сумма в резерве',state:'Состояние',revision:'Версия условий',offer_id:'Номер предложения',buyer_id:'Telegram ID покупателя',seller_id:'Telegram ID продавца',fee:'Комиссия',trade_id:'Номер сделки',message:'Обращение',resolution:'Решение',paused:'Рынок приостановлен',amount:'Сумма',trades:'Количество сделок',turnover:'Оборот',fees:'Комиссии',action:'Действие',entity_type:'Объект',entity_id:'ID объекта',details:'Подробности',snapshot:'Условия сделки',name:'Название',display_name:'Имя игрока',numeric_id:'Игровой ID',telegram_id:'Telegram ID',serial_number:'Серийный номер',user_id:'Telegram ID владельца',market_frozen:'Торговля экземпляром запрещена',destroyed_ms:'Уничтожен',archived_at_ms:'Профиль архивирован',entry_type:'Операция',bucket:'Счёт',cash_delta:'Изменение средств банка',reserved_delta:'Изменение резерва',type:'Тип операции',attempts:'Попыток доставки',next_ms:'Следующая попытка',kind:'Уведомление',appeal_id:'Номер обращения',reserved_by:'Номер резерва',balance:'Баланс',cash:'Средства банка',reserved:'В резерве',before:'До изменения',after:'После изменения',source:'Источник',frozen:'Заморожен',playerId:'Telegram ID игрока',instanceId:'ID экземпляра',skinId:'ID шаблона',tradeId:'Номер сделки',offerId:'Номер предложения',gross:'Сумма сделки',serial:'Серия',buyer:'Telegram ID покупателя',seller:'Telegram ID продавца',proceeds:'Выручка',reserve:'Резерв',quantity:'Количество'};
  const words = {open:'Открыто',filled:'Исполнено',cancelled:'Снято',pending:'Ожидает обработки',completed:'Завершено',resolved:'Решение принято',sending:'Отправляется',sent:'Доставлено',failed:'Не доставлено',unknown:'Результат неизвестен',owned:'У владельца',reserved:'В резерве',destroyed:'Уничтожен',buy:'Покупка',sell:'Продажа',main:'Основной',trade:'Сделка',instance:'Экземпляр',offer:'Предложение',skin:'Шаблон скина',player:'Игрок',appeal:'Обращение',market:'Рынок',rarity:'Редкость',operation:'Операция',quote:'Предпросмотр',image:'Изображение',evidence:'Вложение',activate:'Применение скина',mint:'Выпуск экземпляра',destroy:'Уничтожение экземпляра',offer_create:'Создание предложения',offer_edit:'Редактирование предложения',offer_cancel:'Снятие предложения',trade_df_burn:'Сделка с комиссией DF',trade_pf_bank:'Сделка с комиссией PF',transfer:'Передача экземпляра',market_restriction:'Изменение ограничений',market_pause:'Изменение доступности рынка',instance_freeze:'Ограничение торговли экземпляром',appeal_create:'Создание обращения',appeal_resolve:'Решение по обращению',trade_compensation:'Компенсация по сделке',operation_failed:'Операция отклонена',type_edit:'Изменение шаблона',type_create:'Создание шаблона',rarity_edit:'Изменение редкости',image_upload:'Загрузка изображения',evidence_upload:'Загрузка вложения',market_buy:'Покупка скина',market_sell:'Продажа скина',market_refund:'Возврат резерва',market_reserve:'Резервирование средств',market_fee:'Комиссия рынка',market_compensation:'Компенсация рынка'};
  const hidden = new Set(['operation_key','event_key','token','lease_ms','request_hash','fingerprint','images_json','source_run_id','file_name','fileName','hash','originalHash']);
  function value(input, key = '') {
    if (input == null) return key === 'expires_ms' ? 'Бессрочно' : '—';
    if (key.endsWith('_ms') || key === 'ts') return Number(input) ? new Date(Number(input)).toLocaleString('ru-RU') : '—';
    if (['buy_blocked','sell_blocked','market_frozen','paused','frozen'].includes(key)) return Number(input) ? 'Да' : 'Нет';
    if (typeof input === 'boolean') return input ? 'Да' : 'Нет';
    if (typeof input === 'object') return Array.isArray(input) ? input.map(item => value(item)).join('\n\n') || 'Записей нет' : Object.entries(input).filter(([field]) => !hidden.has(field)).map(([field, item]) => (labels[field] || 'Дополнительные сведения') + ' — ' + value(item, field)).join('\n');
    if (['details','snapshot'].includes(key)) {try {return value(JSON.parse(input));} catch {return 'Сведения недоступны';}}
    return words[input] || String(input);
  }
  async function mount(target, {request, status}) {
    target.replaceChildren();
    const toolbar = node('nav', '', 'logs-row skin-market-toolbar'), body = node('section', '', 'skin-market-body');
    target.append(toolbar, body);
    const examples={
      offers:[{id:'Пример',owner_id:'Демо-продавец',side:'sell',skin_id:'Пример шаблона',asset:'PF',price:'15000',state:'open',created_ms:Date.now()}],
      trades:[{id:'Пример',buyer_id:'Демо-покупатель',seller_id:'Демо-продавец',asset:'DF',price:'100',fee:'3',created_ms:Date.now()}],
      restrictions:[{id:'Пример',player_id:'Демо-игрок',buy_blocked:1,sell_blocked:0,expires_ms:Date.now()+86400000,reason:'Пример временного ограничения',actor_id:'Демо-администратор',updated_ms:Date.now()}],
      appeals:[{id:'Пример',trade_id:'Пример сделки',message:'Пример обращения: прошу проверить результат покупки.',state:'open',created_ms:Date.now()}],
      jobs:[{id:'Пример',state:'completed',created_ms:Date.now()-60000,finished_ms:Date.now()}],
      notifications:[{id:'Пример',kind:'trade',state:'sent',player_id:'Демо-игрок',attempts:1}],
    };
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
      const pre = node('p', value(data)); section.append(pre); parent.append(section);
    };
    async function overview() {
      const data = await request('skins/market/overview'); body.replaceChildren();
      body.append(node('p', Number(data.control.paused) ? 'Рынок приостановлен' : 'Рынок открыт'));
      body.append(act(Number(data.control.paused) ? 'Открыть рынок' : 'Приостановить рынок', async () => {
        if (!confirm('Изменить состояние рынка?')) return;
        await post('pause', {operationKey: crypto.randomUUID(), paused: !Number(data.control.paused)}); await overview();
      }));
      dump(body, 'Оборот и комиссии'+(!data.totals.length?' · тестовый пример':''), data.totals.length?data.totals:[{asset:'PF',trades:12,turnover:'150000',fees:'7500'}]);
      dump(body, 'Фоновые снятия предложений'+(!data.jobs.length?' · тестовый пример':''), data.jobs.length?data.jobs:examples.jobs);
    }
    async function table(view, before) {
      let data = await request('skins/market/' + view + (before ? '?before=' + before : ''));
      body.replaceChildren();
      const demonstration=!before&&!data.length&&examples[view];
      if(demonstration){data=examples[view];body.append(node('p','Тестовый пример оформления. Реальных операций и ограничений здесь нет.','logs-cell-sub'));}
      for (const row of data) {
        const card = node('article', '', 'tech-card glass-card');
        card.append(node('h3', (view === 'restrictions' ? 'Ограничения игрока ' : 'Запись №') + (row.name || row.id || row.player_id)), node('p', value(row)));
        card.style.whiteSpace = 'pre-wrap';
        if(demonstration)card.append(act('Посмотреть пример',()=>{const panel=TechDetail.open('Тестовый пример');dump(panel,'Пример записи',row);}));
        else if (view === 'trades') card.append(act('Открыть сделку', () => tradeDetail(row.id)));
        else if (view === 'appeals') card.append(act('Разобрать обращение', () => appealDetail(row)));
        else card.append(act('Подробности', () => {const panel = TechDetail.open('Подробности записи'); dump(panel, 'Сведения', row);}));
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
      if(!data.length&&!before){body.append(node('p','Тестовый пример журнала. Реального события не было.','logs-cell-sub'));data.push({id:'Пример',action:'offer_create',entity_type:'offer',entity_id:'Пример объявления',ts:Date.now(),details:JSON.stringify({asset:'PF',price:'15000'})});}
      const filters = node('div', '', 'logs-row'), entity = node('select', '', 'input'), id = input(filters, 'Номер объекта');
      for (const [code, title] of [['','Все объекты'],['trade','Сделки'],['instance','Экземпляры'],['offer','Предложения'],['skin','Шаблоны'],['player','Игроки'],['appeal','Обращения'],['rarity','Редкости']]) {const option = node('option', title); option.value = code; entity.append(option);} filters.prepend(entity);
      filters.append(act('Найти', async () => {
        const rows = await request('skins/audit?' + new URLSearchParams({entity: entity.value, id: id.value})); render(rows);
      })); body.append(filters);
      function render(rows) {
        for (const old of body.querySelectorAll('.skin-audit-results')) old.remove();
        const results = node('div', '', 'skin-audit-results'); body.append(results);
        for (const row of rows) dump(results, 'Событие №' + row.id + ' · ' + value(row.action) + ' · ' + value(row.ts, 'ts'), row);
        results.append(act('Скачать эту страницу JSON', () => {
          const blob = new Blob([JSON.stringify(rows, null, 2)], {type: 'application/json'}), url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'skin-market-audit.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        }));
        if (rows.length === 100) results.append(act('Следующие', () => audit(rows.at(-1).id)));
      }
      render(data);
    }
    for (const [label, work] of [['Обзор', overview], ['Допущенные скины и пороги', () => SkinAdmin.mount(body, {request, status, market: true})], ['\u041e\u0431\u044a\u044f\u0432\u043b\u0435\u043d\u0438\u044f', () => table('offers')], ['Сделки', () => table('trades')], ['Ограничения', restrictions], ['Обращения', () => table('appeals')], ['Журнал', () => audit()], ['Фоновые задачи', () => table('jobs')], ['Уведомления', () => table('notifications')]]) toolbar.append(act(label, work));
    await overview();
  }
  return {mount};
})();
