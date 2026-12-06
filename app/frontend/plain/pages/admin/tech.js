const TechDetail = (() => {
  let trigger;
  let activeBody;
  function open(title, message = '') {
    const drawer = $('tech-detail');
    if (drawer.classList.contains('hidden')) trigger = document.activeElement;
    $('tech-detail-title').textContent = title;
    activeBody = document.createElement('div');
    activeBody.textContent = message;
    $('tech-detail-body').replaceChildren(activeBody);
    $('tech-detail-footer').replaceChildren();
    drawer.classList.remove('hidden');
    drawer.closest('main').classList.add('detail-open');
    $('tech-detail-close').focus({ preventScroll: true });
    return activeBody;
  }
  function close({ restore = true } = {}) {
    const drawer = $('tech-detail');
    drawer.classList.add('hidden');
    drawer.closest('main').classList.remove('detail-open');
    $('tech-detail-body').replaceChildren();
    $('tech-detail-footer').replaceChildren();
    if (restore) (trigger?.isConnected ? trigger : $('tech-section-title')).focus();
    activeBody = undefined;
    trigger = undefined;
  }
  return { open, close, current: () => activeBody };
})();

(() => {
  const sessionKey = 'fbot-tech-session';
  const prizes = [
    ['balance', 'PF'], ['df_balance', 'DF'], ['npf_shares', 'NPF'],
    ['container_type_3', 'GOLD-контейнер'], ['tickets', 'Билеты'],
  ];
  const promoRoles = [
    ['0', 'Любой'], ['1', 'Администратор'], ['2', 'Тех администратор'], ['3', 'Модератор'],
    ['4', 'DIAMOND'], ['5', 'PLATINUM'], ['6', 'GOLD'], ['7', 'Beto-tester'],
  ];
  const capabilities = {
    'Главный админ': 'Журналы, репорты, ЧС, промокоды.',
    'Тех администратор': 'Журналы, репорты, ЧС, промокоды.',
    'Администратор': 'В боте: список репортов, ответить, бан, разбан, ЧС, /id, /prof.',
    'Модератор': 'В боте: мут, размут, мутлист.',
    'Руководитель партнёрки': 'В боте: меню партнёрства.',
  };
  let active;
  let canEditWheels = false;
  let overviewRequest;
  let viewRequest = 0;

  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function button(label, action, className = 'btn-mini ghost') {
    const node = element('button', label, className);
    node.type = 'button';
    if (action) node.addEventListener('click', action);
    return node;
  }

  const status = text => { $('tech-status').textContent = text; };

  function lock(message = '') {
    ++viewRequest;
    AdminLogs.clear();
    active = undefined;
    sessionStorage.removeItem(sessionKey);
    $('tech-login').classList.toggle('hidden', !telegramInitData());
    $('tech-nav').classList.add('hidden');
    $('tech-content').classList.add('hidden');
    $('tech-logs').classList.add('hidden');
    $('tech-content').replaceChildren();
    $('logs-body').replaceChildren();

    $('tech-layout').classList.add('hidden');
    TechDetail.close({ restore: false });
    status(telegramInitData() ? message : 'Откройте F Bot из Telegram.');
  }

  async function request(path, options, responseType = 'json') {
    const response = await fetch('/api/admin/tech/' + path, options);
    if (response.status === 401) lock('Введите пароль заново.');
    if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status });
    return response[responseType]();
  }

  const post = (path, values, responseType) => request(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
  }, responseType);

  function reportError(error) {
    const labels = { 400: 'Проверьте введённые данные.', 403: 'Действие недоступно.', 404: 'Игрок не найден.',
      409: 'Операция уже выполнена или запись изменилась.', 503: 'Сервис временно недоступен.' };
    if (error.status !== 401) status(labels[error.status] || 'Не удалось выполнить запрос.');
  }

  function card(title) {
    const node = element('section', '', 'tech-card glass-card');
    if (title) node.append(element('h2', title));
    return node;
  }

  function field(label, name, options = {}) {
    const row = element('label', label);
    const input = element(options.choices ? 'select' : options.multiline ? 'textarea' : 'input', null, 'input');
    input.name = name;
    if (options.choices) input.append(...options.choices.map(([value, text]) => new Option(text, value)));
    input.required = !options.optional;
    if (options.max) input.maxLength = options.max;
    if (options.numeric) {
      input.inputMode = 'numeric';
      input.pattern = '[1-9][0-9]*';
    }
    row.append(input);
    return row;
  }

  function form(fields, label, submit) {
    const node = element('form', '', 'tech-form');
    const submitButton = button(label, null, 'btn-mini');
    submitButton.type = 'submit';
    node.append(...fields, submitButton);
    node.addEventListener('submit', async event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(node));
      submitButton.disabled = true;
      status('');
      try { await submit(values, node); } catch (error) { reportError(error); }
      finally { submitButton.disabled = false; }
    });
    return node;
  }

  function confirmed(title, description, submit, image) {
    const active = TechDetail.current();
    const body = active ?? TechDetail.open(title);
    const footer = $('tech-detail-footer');
    const saved = Array.from(body.childNodes);
    const preview = element('p', description);
    const problem = element('p', '', 'tech-inline-error');
    problem.setAttribute('role', 'alert');
    body.replaceChildren(preview, ...(image ? [image] : []), problem);
    const cancel = () => {
      if (!active) return TechDetail.close();
      body.replaceChildren(...saved);
      footer.replaceChildren();
      body.querySelector('input,textarea,button')?.focus();
    };
    const confirmButton = button('Подтвердить', async () => {
      confirmButton.disabled = cancelButton.disabled = $('tech-detail-close').disabled = true;
      problem.textContent = '';
      try {
        await submit();
        if (TechDetail.current() === body) TechDetail.close();
      } catch (error) {
        problem.textContent = error.status === 409
          ? 'Данные изменились. Откройте форму заново.' : 'Не удалось выполнить действие. Повторите попытку.';
      } finally {
        confirmButton.disabled = cancelButton.disabled = $('tech-detail-close').disabled = false;
      }
    }, 'btn-mini');
    const cancelButton = button(active ? 'Назад к форме' : 'Отмена', cancel);
    footer.replaceChildren(confirmButton, cancelButton);
    confirmButton.focus();
  }

  function writeOverview(data, target) {
    const overview = card('Статистика');
    const money = value => BigInt(value ?? 0).toLocaleString('ru-RU');
    const total = (asset, bucket) => money(data.balances.find(row => row.asset === asset && row.bucket === bucket)?.amount);
    for (const [label, value] of [
      ['Игроки', money(data.players)], ['На основном балансе', total('PF', 'main') + ' PF'],
      ['На картах', total('PF', 'card') + ' PF'], ['Донатная валюта', total('DF', 'main') + ' DF'],
      ['Память API', (data.apiMemoryBytes / 1048576).toFixed(1) + ' МБ'],
    ]) {
      overview.append(element('p', label + ' · ' + value));
    }
    target.append(overview);
  }

  function writeAdmins(rows, target) {
    const section = card('Администраторы');
    if (!rows.length) section.append(element('p', 'Список пуст.'));
    for (const admin of rows) {
      const row = element('article', '', 'tech-entry');
      row.append(element('strong', admin.username || 'Игрок'), element('p', 'ID ' + (admin.numeric_id ?? '—') + ' · Telegram ' + admin.id));
      for (const role of admin.roles) {
        const details = element('details');
        details.append(element('summary', role), element('p', capabilities[role] || 'См. команды в боте.'));
        row.append(details);
      }
      section.append(row);
    }
    target.append(section);
  }

  async function writePaged(target, path, writeRow) {
    const sequence = ++viewRequest;
    const [endpoint, filters] = path.split('?');
    const cursors = [undefined];
    let index = 0;
    const records = element('div', '', 'tech-card glass-card');
    target.append(records);

    async function load() {
      const query = new URLSearchParams(filters);
      if (cursors[index]) query.set('cursor', cursors[index]);
      const data = await request(endpoint + '?' + query);
      if (sequence !== viewRequest) return;
      records.replaceChildren();
      if (!data.items.length) records.append(element('p', 'Записей нет.'));
      for (const row of data.items) records.append(writeRow(row));
      const pager = element('div', '', 'tech-pager');
      const prev = button('←', () => { index--; load().catch(reportError); });
      const next = button('→', () => { cursors[++index] = data.next; load().catch(reportError); });
      prev.disabled = !index;
      next.disabled = !data.next;
      pager.append(prev, element('span', 'Страница ' + (index + 1)), next);
      records.append(pager);
    }
    await load();
    return load;
  }

  function reports(target) {
    const controls = card('Репорты');
    const holder = element('div', '', 'tech-content');
    target.append(controls, holder);
    const pending = element('input');
    pending.type = 'checkbox';
    pending.checked = true;
    const label = element('label', ' Только без ответа');
    label.prepend(pending);
    controls.append(label);
    const refresh = () => {
      holder.replaceChildren();
      return writePaged(holder, 'reports?pending=' + pending.checked, row => {
        const entry = element('article', '', 'tech-entry');
        entry.append(element('strong', '#' + row.id + ' · ' + (row.username || 'Игрок') + ' · ID ' + (row.numeric_id ?? '—')),
          element('p', row.report_text));
        if (row.status === 'answered') {
          const answer = element('details');
          answer.append(element('summary', 'Посмотреть ответ'), element('p', (row.admin_username || '') + '\n' + row.admin_response));
          entry.append(answer);
        } else {
          entry.append(button('Ответить', () => {
            const detail = TechDetail.open('Репорт №' + row.id);
            detail.append(element('p', row.report_text),
              form([field('Ответ', 'answer', { multiline: true, max: 2000 })], 'Проверить ответ', ({ answer }) => {
                confirmed('Отправить ответ', answer, async () => {
                  const result = await post('reports/' + row.id, { answer });
                  entry.querySelector('button')?.remove();
                  if (pending.checked) entry.remove();
                  else entry.append(element('p', answer));
                  status(result.delivered ? 'Ответ отправлен.' : 'Ответ сохранён. Telegram не доставил сообщение.');
                });
              }));
          }));
        }
        return entry;
      });
    };
    pending.addEventListener('change', () => refresh().catch(reportError));
    return refresh();
  }

  function blacklist(target) {
    const controls = card('Чёрный список');
    const holder = element('div', '', 'tech-content');
    let search = '';
    target.append(controls, holder);
    controls.append(
      form([field('Поиск по ID игрока', 'numericId', { numeric: true, optional: true })], 'Найти', ({ numericId }) => {
        search = numericId;
        return refresh();
      }),
      button('Заблокировать игрока', () => {
        const detail = TechDetail.open('Заблокировать игрока');
        detail.append(form([
          field('ID игрока', 'numericId', { numeric: true, max: 16 }), field('Причина', 'reason', { max: 500 }),
          field('Срок в часах', 'hours', { numeric: true, max: 4 }),
        ], 'Проверить блокировку', values => {
          confirmed('Заблокировать игрока', 'ID ' + values.numericId + ' · ' + values.hours + ' ч\n' + values.reason, async () => {
            const result = await post('bans', { action: 'ban', ...values });
            status('Блокировка до ' + new Date(result.until * 1000).toLocaleString('ru-RU') + (result.delivered ? '.' : '. Уведомление не доставлено.'));
            refreshCurrentPage?.().catch(() => {});
          });
        }));
      }),
    );
    let refreshCurrentPage;
    const refresh = () => {
      holder.replaceChildren();
      return writePaged(holder, 'bans' + (search ? '?numericId=' + encodeURIComponent(search) : ''), row => {
        const entry = element('article', '', 'tech-entry');
        const expiry = Number(row.banned_until) ? new Date(Number(row.banned_until) * 1000).toLocaleString('ru-RU') : 'Бессрочно';
        entry.append(element('strong', (row.username || 'Игрок') + ' · ID ' + (row.numeric_id ?? '—')),
          element('p', row.reason || 'Причина не указана'), element('p', 'Администратор: ' + (row.admin_name || '—')),
          element('p', 'Срок: ' + expiry));
        if (row.numeric_id != null) entry.append(button('Разблокировать', () => {
          confirmed('Снять блокировку', 'ID ' + row.numeric_id, async () => {
            const result = await post('bans', { action: 'unban', numericId: String(row.numeric_id) });
            entry.remove();
            status(result.delivered ? 'Блокировка снята.' : 'Блокировка снята. Уведомление не доставлено.');
          });
        }));
        return entry;
      }).then(load => { refreshCurrentPage = load; });
    };
    return refresh();
  }

  function promo(target) {
    const section = card('Создание промокода');
    const templates = [['auto', 'Авто'], ['default', 'Обычный'], ['fat', 'Жирный']];
    section.append(form([
      field('Название', 'name', { max: 100 }), field('Активаций', 'count', { numeric: true, max: 19 }),
      field('Тип приза', 'prize', { choices: prizes }), field('Размер приза', 'amount', { numeric: true, max: 19 }),
      field('Статус получателя', 'role', { choices: promoRoles }),
      field('Шаблон изображения', 'template', { choices: templates }),
    ], 'Проверить промокод', async (values, node) => {
      const png = await post('promos/preview', values, 'blob');
      if (TechDetail.current() !== target) return;
      const image = element('img', null, 'tech-promo-image');
      image.alt = 'Предпросмотр промокода';
      const url = URL.createObjectURL(png);
      image.src = url;
      try { await image.decode(); }
      finally { URL.revokeObjectURL(url); }
      if (TechDetail.current() !== target) return;
      const label = (choices, value) => choices.find(([key]) => key === value)?.[1];
      confirmed('Создать промокод', values.name + '\nАктиваций: ' + values.count + '\nПриз: ' + values.amount + ' ' + label(prizes, values.prize) +
        '\nСтатус: ' + label(promoRoles, values.role), async () => {
        await post('promos', values);
        node.reset();
        status('Промокод создан.');
      }, image);
    }));
    target.append(section);
  }

  async function editDreamOdds(savedSettings=null,notice="") {
    const detail=TechDetail.open('Dream Catcher — шансы', 'Загрузка…');
    try {
      const settings=(Array.isArray(savedSettings?.weights)?savedSettings:null)||await request('dream-odds',{cache:'no-store'});
      if(TechDetail.current()!==detail)return;
      detail.replaceChildren();
      const toggle=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=settings.enabled;toggle.append(check,document.createTextNode(' Тестовые вероятности'));
      detail.append(toggle);
      if(notice)detail.append(element('p',notice,'dream-odds-notice'));
      const labels=['1x','2x — число','5x','10x','20x','40x','2x — серебряный бонус','7x — золотой бонус'];
      const fields=settings.weights.map((v,i)=>{const row=field(labels[i]+', %','chance'+i,{max:6});const input=row.querySelector('input');input.type='text';input.inputMode='decimal';input.pattern='[0-9]+([.,][0-9]{1,2})?';input.value=(v/100).toFixed(2);return row;});
      const total=element('p',null,'dream-odds-total');total.setAttribute('aria-live','polite');
      const totalText=element('span'),totalIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');totalIcon.classList.add('dream-odds-check');totalIcon.setAttribute('viewBox','0 0 20 20');totalIcon.setAttribute('aria-hidden','true');totalIcon.innerHTML='<circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m6 10 2.5 2.5L14 7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>';total.append(totalText,totalIcon);
      const problem=element('p','','tech-inline-error');problem.setAttribute('role','alert');
      let locked=null,plan=null;
      const inputs=fields.map(f=>f.querySelector('input')),hints=[],choices=[];
      const values=()=>inputs.map(input=>DreamOddsUI.parse(input.value));
      const format=n=>(n/100).toFixed(2);
      const applyAll=button('Выровнять остальные до 100%',()=>{if(!plan)return;inputs.forEach((input,i)=>input.value=format(plan[i]));showTotal(true);});
      fields.forEach((row,i)=>{const hint=element('span','','dream-odds-ghost'),choice=button('Принять',()=>{if(!plan)return;inputs[i].value=format(plan[i]);showTotal(true);},'btn-mini ghost dream-odds-accept');hint.hidden=choice.hidden=true;row.classList.add('dream-odds-field');row.append(hint,choice);hints.push(hint);choices.push(choice);inputs[i].addEventListener('input',()=>{locked=i;showTotal();});});
      function showTotal(keepPlan=false){
        const weights=values(),valid=weights.every(v=>v!==null),sum=weights.reduce((n,v)=>n+(v||0),0);
        totalText.textContent=valid?'Сумма: '+format(sum)+'%'+(sum===10000?'':sum>10000?' — выше 100%':' — ниже 100%'):'Введите шансы от 0 до 100%, не более двух знаков после запятой.';
        totalIcon.classList.toggle('hidden',!valid||sum!==10000);total.classList.toggle('is-valid',valid&&sum===10000);
        total.classList.toggle('is-invalid',!valid||sum!==10000);total.classList.toggle('is-excess',valid&&sum>10000);
        if(!keepPlan)plan=valid?DreamOddsUI.recommend(weights,locked):null;
        if(valid&&sum===10000)plan=null;
        fields.forEach((row,i)=>{const visible=!!plan&&i!==locked&&plan[i]!==weights[i];hints[i].hidden=choices[i].hidden=!visible;row.classList.toggle('is-locked',i===locked);hints[i].textContent=visible?'Предлагаем '+format(plan[i])+'% ('+(plan[i]>weights[i]?'+':'−')+format(Math.abs(plan[i]-weights[i]))+' п.п.)':'';choices[i].setAttribute('aria-label','Принять '+labels[i]+' '+(plan?format(plan[i]):'')+'%');});
        applyAll.hidden=!plan;problem.textContent='';
      }
      const help=element('details',null,'dream-odds-help');help.append(element('summary','Как выравниваются шансы'),element('p','Последнее изменённое поле сохраняем. Остальные поправки распределяем по числу секторов: это только рекомендации. При малом шансе остаток распределяется между остальными.'));
      detail.append(total,help,applyAll,problem);
      const oddsForm=form(fields,'Сохранить',()=>{
        const weights=values();
        if(weights.some(v=>v===null)||weights.reduce((a,b)=>a+b,0)!==10000||weights.slice(0,6).reduce((a,b)=>a+b,0)===0){showTotal();problem.textContent='Нужно ровно 100% и ненулевая вероятность хотя бы одного числового сектора.';problem.scrollIntoView({block:'nearest'});return;}
        const payload={version:settings.version,enabled:check.checked,weights};
        confirmed('Изменить тестовые шансы Dream', 'Применятся к следующему раунду. '+(payload.enabled?'Тестовые вероятности включены.':'Тестовые вероятности выключены: игра использует обычные шансы.'),async()=>{const saved=await request('dream-odds',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});status('Шансы сохранены.');await editDreamOdds(saved,'Шансы сохранены. Версия '+saved.version+'. '+(saved.enabled?'Включатся со следующего раунда.':'Тестовые вероятности выключены.'));});
      });oddsForm.noValidate=true;detail.append(oddsForm);showTotal();
      detail.append(button('Вернуть обычную модель',()=>confirmed('Выключить тестовые вероятности','Со следующего раунда.',async()=>{await request('dream-odds',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...settings,enabled:false})});await editDreamOdds();})));
    } catch {detail.textContent='Не удалось загрузить или сохранить шансы. Откройте настройки заново.';}
  }

  async function editWalletLimits() {
    const detail = TechDetail.open('Лимиты кошелька PF', 'Загрузка…');
    try {
      const settings = await request('wallet-limits');
      if (TechDetail.current() !== detail) return;
      detail.replaceChildren(element('p', 'Общие лимиты всех режимов. Выплата сверх лимита сгорает. Снижение лимита не списывает имеющийся баланс.'));
      const labels = ['Уровни карты 1–9', 'Уровни карты 10–14', 'Уровни карты 15–19', 'Уровень карты 20'];
      const fields = settings.limits.map((amount, index) => {
        const row = field(labels[index] + ', PF', 'limit' + index, { numeric: true, max: 18 });
        row.querySelector('input').value = amount;
        return row;
      });
      detail.append(form(fields, 'Сохранить', values => confirmed('Изменить общие лимиты кошелька', '', async () => {
        await request('wallet-limits', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: settings.version, limits: settings.limits.map((_, i) => values['limit' + i]) }) });
        status('Лимиты сохранены.');
        await editWalletLimits();
      })));
    } catch { detail.textContent = 'Не удалось загрузить или сохранить лимиты.'; }
  }

  async function editWheels() {
    const detail = TechDetail.open('Бонусные колёса', 'Загрузка…');
    try {
      const settings = await request('wheel-settings');
      if (TechDetail.current() !== detail) return;
      detail.replaceChildren();
      const fields = ['normal', 'mega'].map(key => {
        const group = element('fieldset', '', 'tech-wheel-fields');
        group.append(element('legend', key === 'normal' ? 'Обычное колесо' : 'Мегаколесо'));
        settings[key].forEach((amount, index) => {
          const row = field('Сектор ' + (index + 1) + ', PF', key + index, { numeric: true, max: 19 });
          row.querySelector('input').value = amount;
          group.append(row);
        });
        return group;
      });
      detail.append(form(fields, 'Предпросмотр', values => {
        const normal = settings.normal.map((_, index) => values['normal' + index]);
        const mega = settings.mega.map((_, index) => values['mega' + index]);
        confirmed('Сохранить суммы', '', async () => {
          await request('wheel-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ normal, mega, version: settings.version }) });
          status('Суммы сохранены.');
        });
        const preview = element('div', '', 'tech-wheel-preview');
        for (const [amounts, isMega] of [[normal, false], [mega, true]]) {
          const wheel = element('div');
          drawBonusDisc(wheel, amounts, isMega);
          preview.append(wheel);
        }
        detail.prepend(preview);
      }));
    } catch {
      detail.textContent = 'Не удалось загрузить настройки.';
    }
  }

  function manage(target) {
    const menu = card('');
    menu.classList.add('tech-actions');
    const content = element('div', '', 'tech-content');
    const open = (title, view) => {
      ++viewRequest;
      TechDetail.close({ restore: false });
      $('tech-section-path').textContent = 'Управление / ' + title;
      $('tech-section-title').textContent = title;
      content.replaceChildren();
      status('');
      Promise.resolve(view(content)).catch(reportError);
    };
    menu.append(button('Репорты', () => open('Репорты', reports)), button('Чёрный список', () => open('Чёрный список', blacklist)),
      button('Создать промокод', () => promo(TechDetail.open('Создать промокод'))));
    if (canEditWheels) menu.append(button('Бонусные колёса', editWheels),button('Dream Catcher — шансы',editDreamOdds));
    target.append(menu, content);
  }

  async function select(view) {
    active = view;
    TechDetail.close({ restore: false });
    $('tech-nav-toggle').setAttribute('aria-expanded', 'false');
    const name = $('tech-nav').querySelector('[data-tech="' + view + '"]').textContent;
    $('tech-section-title').textContent = $('tech-section-path').textContent = name;
    const sequence = ++viewRequest;
    status('');
    for (const item of $('tech-nav').querySelectorAll('[data-tech]')) {
      if (item.dataset.tech === view) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
    const target = $('tech-content');
    target.replaceChildren();
    target.classList.toggle('hidden', view === 'logs');
    $('tech-logs').classList.toggle('hidden', view !== 'logs');
    if (view === 'logs') return AdminLogs.init();
    if (view === 'skin-market') {
      try { await SkinMarketAdmin.mount(target,{request,status}); } catch(error) {reportError(error);}
      return;
    }
    if (view === 'skins') {
      try { await SkinAdmin.mount(target,{request,status}); } catch(error) {reportError(error);}
      return;
    }
    if (view === 'manage') {
      target.append(card('Загрузка…'));
      await overviewRequest.catch(() => {});
      if (sequence !== viewRequest) return;
      target.replaceChildren();
      return manage(target);
    }
    target.append(card('Загрузка…'));
    try {
      const data = await (view === 'overview' ? overviewRequest : request(view));
      if (sequence !== viewRequest) return;
      target.replaceChildren();
      if (view === 'overview') writeOverview(data, target);
      else writeAdmins(data, target);
    } catch (error) {
      if (sequence !== viewRequest) return;
      target.replaceChildren(button('Повторить', () => view === 'overview' ? unlock() : select(view)));
      reportError(error);
    }
  }

  function unlock() {
    canEditWheels = false;
    overviewRequest = request('overview').then(data => {
      canEditWheels = data.canEditWheels === true;
      return data;
    });
    $('tech-login').classList.add('hidden');
    $('tech-layout').classList.remove('hidden');
    $('tech-nav').classList.remove('hidden');
    select('overview');
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (new URLSearchParams(location.search).get('from') === 'profile') $('admin-back').href = '../profile/';
    $('tech-section-title').tabIndex = -1;
    $('tech-detail-close').addEventListener('click', () => TechDetail.close());
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && TechDetail.current() && !$('tech-detail-close').disabled) TechDetail.close();
    });
    const toggle = $('tech-nav-toggle');
    toggle.addEventListener('click', () => toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true')));
    window.addEventListener('tech-session-expired', () => lock('Введите пароль заново.'));
    for (const item of $('tech-nav').querySelectorAll('[data-tech]')) item.addEventListener('click', () => select(item.dataset.tech));
    $('tech-logout').addEventListener('click', async () => {
      try {
        const response = await fetch('/api/admin/session', { method: 'DELETE' });
        if (response.ok || response.status === 401 || response.status === 403) lock('Вы вышли.');
        else status('Выход не подтверждён. Повторите.');
      } catch { status('Выход не подтверждён. Повторите.'); }
    });
    $('tech-login').addEventListener('submit', async event => {
      event.preventDefault();
      const input = $('tech-password');
      const submit = $('tech-login').querySelector('button');
      submit.disabled = true;
      status('');
      try {
        const response = await fetch('/api/admin/session', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: input.value }),
        });
        if (response.ok) {
          sessionStorage.setItem(sessionKey, (await response.json()).token);
          unlock();
        } else {
          const messages = { 401: 'Не удалось войти. Проверьте пароль и откройте приложение заново при необходимости.',
            403: 'Нет доступа к техпанели.', 429: 'Слишком много попыток. Подождите 15 минут.', 503: 'Личный пароль пока не настроен или сервис недоступен.' };
          status(messages[response.status] || 'Введите личный пароль.');
        }
      } catch { status('Не удалось связаться с сервером.'); }
      finally { input.value = ''; submit.disabled = false; }
    });
    if (telegramInitData() && sessionStorage.getItem(sessionKey)) unlock();
    else lock();
  });
})();
