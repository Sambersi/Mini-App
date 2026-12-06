'use strict';

window.SkinAdmin = (() => {
  const rarityNames = ['ORDINARY', 'EPIC', 'LEGENDARY', 'EXCLUSIVE', 'EXCLUSIVE+'];
  const node = (tag, text, cls = '') => {const element = document.createElement(tag); element.textContent = text || ''; element.className = cls; return element;};
  const action = (label, work) => {const element = node('button', label, 'btn-mini ghost'); element.type = 'button'; element.onclick = work; return element;};
  async function mount(target, {request, status, market = false}) {
    const data = await request('skins/catalog');
    target.replaceChildren();
    const toolbar = node('div', '', 'logs-row skin-catalog-toolbar');
    const search = node('input', '', 'input'); search.placeholder = 'Поиск по названию или ID';
    const filter = node('select', '', 'input');
    for (const name of ['', ...rarityNames]) {const option = node('option', name || 'Все редкости'); option.value = name; filter.append(option);}
    toolbar.append(search, filter);
    let eligibility;
    if (market) {
      eligibility = node('select', '', 'input');
      for (const [value, label] of [['1', 'Допущены к рынку'], ['0', 'Не допущены'], ['', 'Все типы']]) {const item = node('option', label); item.value = value; eligibility.append(item);}
      toolbar.append(eligibility);
    }
    if (!market) toolbar.append(action('Добавить скин', () => edit({})));
    target.append(node('p', 'Всего шаблонов скинов — ' + data.skins.length, 'logs-cell-sub'), toolbar);
    const list = node('div'); target.append(list);
    const render = () => {
      list.replaceChildren();
      const needle = search.value.toLowerCase();
      for (const skin of data.skins.filter(skin => (!filter.value || skin.rarity === filter.value) && (!eligibility || !eligibility.value || String(Number(skin.market_enabled)) === eligibility.value) && (skin.name.toLowerCase().includes(needle) || String(skin.id) === needle))) {
        const row = node('section', '', 'tech-card glass-card');
        const image = node('img'); image.src = '/skin-assets/' + encodeURIComponent(skin.file_name); image.alt = skin.name; image.style.cssText = 'width:120px;max-height:80px;object-fit:contain';
        row.append(image, node('h3', skin.name + ' · ' + skin.rarity), node('p', 'ID ' + skin.id + ' · Выпущено ' + skin.issued_count + '/' + skin.issue_limit + ' · У игроков ' + skin.circulating + ' · В резерве ' + skin.reserved));
        row.append(action('Редактировать', () => edit(skin)));
        list.append(row);
      }
    };
    search.oninput = filter.onchange = render; render();
    if (eligibility) eligibility.onchange = render;
    if (market) for (const rarity of data.rarities) {
      const form = node('form', '', 'tech-card glass-card');
      form.append(node('h3', rarity.rarity));
      const inputs = {};
      for (const [key, label] of [['compensation_pf', 'PF-компенсация контейнера'], ['pf_min', 'Минимум PF'], ['pf_max', 'Максимум PF'], ['df_min', 'Минимум DF'], ['df_max', 'Максимум DF']]) {
        const row = node('label', label), input = node('input', '', 'input'); input.value = rarity[key]; input.inputMode = 'numeric'; row.append(input); form.append(row); inputs[key] = input;
      }
      const operationKey = crypto.randomUUID();
      const save = node('button', 'Сохранить пороги', 'btn-mini'); save.type = 'submit'; form.append(save);
      form.onsubmit = async event => {
        event.preventDefault();
        if (!confirm('Изменить пороги? Предложения за пределами новых цен будут сняты.')) return;
        save.disabled = true;
        try {await request('skins/rarities/' + encodeURIComponent(rarity.rarity), {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value])), revision: rarity.revision, operationKey})}); await mount(target, {request, status, market}); status('Сохранено');}
        catch {status('Не удалось сохранить. Обновите страницу и проверьте значения.');}
        finally {save.disabled = false;}
      };
      target.append(form);
    }
    async function edit(skin) {
      const operationKey = crypto.randomUUID();
      const body = TechDetail.open(skin.id ? 'Изменить скин' : 'Новый скин');
      const form = node('form', '', 'skin-type-form tech-form'), fields = {};
      const field = (key, label, value, options) => {
        const row = node('label', label), input = node(options ? 'select' : 'input', '', 'input');
        if (options) for (const option of options) {const item = node('option', option); item.value = option; input.append(item);}
        input.value = value ?? ''; fields[key] = input; row.append(input); form.append(row); return input;
      };
      field('name', 'Название', skin.name);
      field('description', 'Описание', skin.description);
      field('rarity', 'Редкость', skin.rarity || 'ORDINARY', rarityNames);
      field('issue_limit', 'Предельный тираж за всё время', skin.issue_limit || '0');
      field('price', 'Цена магазина', skin.price || '0');
      field('currency_type', 'Валюта магазина', skin.currency_type || 'PF', ['PF', 'DF']);
      const switches = {};
      for (const [key, label] of [['is_visible_in_shop', 'Показывать в магазине'], ['shop_enabled', 'Разрешить покупку в магазине'], ['market_enabled', 'Разрешить рынок'], ['other_sources', 'Другие источники выдачи']]) {
        const row = node('label', label), input = document.createElement('input'); input.type = 'checkbox'; input.checked = Number(skin[key]) === 1; switches[key] = input; row.append(input); form.append(row);
      }
      const sources = field('drop_sources', 'Контейнеры — номера через запятую (1,2,3)', skin.drop_sources || '');
      const upload = node('input', '', 'input'); upload.type = 'file'; upload.accept = 'image/png,image/jpeg,image/webp';
      form.append(node('label', 'Файл дизайнера, до 10 МБ'), upload);
      let filename = skin.file_name;
      const image = new Image(), canvas = document.createElement('canvas'); canvas.width = 1920; canvas.height = 1080; canvas.style.width = '100%';
      const layout = skin.layout_json ? (typeof skin.layout_json === 'string' ? JSON.parse(skin.layout_json) : skin.layout_json) : {card: {x: 361, y: 191, width: 1198, height: 698}, name: {x: 415, y: 300}, number: {x: 415, y: 808}, fontSize: 60};
      const draw = () => {
        const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, 1920, 1080);
        if (image.complete && image.naturalWidth) ctx.drawImage(image, 0, 0, 1920, 1080);
        ctx.strokeStyle = '#eeeeee'; ctx.lineWidth = 3; ctx.strokeRect(layout.card.x, layout.card.y, layout.card.width, layout.card.height);
        ctx.fillStyle = '#000000'; ctx.font = 'bold ' + layout.fontSize + 'px monospace'; ctx.fillText('Player preview', layout.name.x, layout.name.y); ctx.fillText('0000 0000 0000 0000', layout.number.x, layout.number.y);
      };
      image.onload = draw;
      if (filename) image.src = '/skin-assets/' + encodeURIComponent(filename);
      for (const [group, keys] of [['card', ['x', 'y', 'width', 'height']], ['name', ['x', 'y']], ['number', ['x', 'y']]]) {
        for (const key of keys) {
          const input = field(group + '_' + key, ({card: 'Область карты', name: 'Имя', number: 'Номер'})[group] + ' ' + key, layout[group][key]);
          input.type = 'number'; input.oninput = () => {layout[group][key] = Number(input.value); draw();};
        }
      }
      const font = field('fontSize', 'Размер шрифта', layout.fontSize); font.type = 'number'; font.oninput = () => {layout.fontSize = Number(font.value); draw();};
      form.append(canvas);
      const save = node('button', 'Сохранить', 'btn-mini'); save.type = 'submit'; form.append(save); body.append(form);
      if(skin.id){
        const remove=action('Удалить шаблон скина',async()=>{
          remove.disabled=true;
          try{
            const preview=await request('skins/catalog/'+skin.id+'/removal');
            if(!confirm('Удалить шаблон «'+preview.name+'»? Он исчезнет из каталога, магазина и рынка.'))return;
            if(Number(preview.copies)&&!confirm('Этот шаблон есть у '+preview.owners+' игроков ('+preview.copies+' экземпляров). Удалить его у ВСЕХ владельцев? Объявления будут сняты. Это действие необратимо.'))return;
            await request('skins/catalog/'+skin.id+'/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operationKey:crypto.randomUUID(),revision:preview.revision,copies:preview.copies,confirmed:true,confirmAll:Number(preview.copies)>0})});
            TechDetail.close();await mount(target,{request,status,market});status('Шаблон удалён');
          }catch{status('Не удалось удалить шаблон. Обновите данные и повторите подтверждение.');}finally{remove.disabled=false;}
        });
        remove.classList.add('skin-danger');form.append(remove);
      }
      upload.onchange = async () => {
        const file = upload.files[0]; if (!file) return;
        if (file.size > 10 * 1024 * 1024) {status('Максимальный размер — 10 МБ'); return;}
        save.disabled = true;
        try {const result = await request('skins/upload', {method: 'POST', headers: {'Content-Type': file.type}, body: file}); filename = result.file_name; image.src = result.url; status('Файл загружен');}
        catch {status('Не удалось загрузить изображение');}
        finally {save.disabled = false;}
      };
      form.onsubmit = async event => {
        event.preventDefault();
        if (!filename) {status('Загрузите изображение'); return;}
        if (!confirm('Сохранить параметры скина и тираж?')) return;
        save.disabled = true;
        try {
          await request('skins/catalog', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...skin, ...Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value])), ...Object.fromEntries(Object.entries(switches).map(([key, input]) => [key, input.checked])), drop_sources: sources.value, file_name: filename, layout, operationKey})});
          TechDetail.close(); await mount(target, {request, status, market}); status('Скин сохранён');
        } catch {status('Не удалось сохранить. Проверьте тираж и обновите данные.');}
        finally {save.disabled = false;}
      };
    }
  }
  return {mount};
})();
