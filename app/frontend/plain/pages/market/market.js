'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const element = (tag, text) => {const node = document.createElement(tag); node.textContent = text || ''; return node;};
  const assetUrl = file => '/skin-assets/' + encodeURIComponent(file);
  const demo = new URLSearchParams(location.search).has('demo');
  const rarityNames = {ORDINARY:'Обычная',EPIC:'Эпическая',LEGENDARY:'Легендарная',EXCLUSIVE:'Эксклюзивная','EXCLUSIVE+':'Эксклюзивная+'};
  const paint = (node, rarity) => {node.dataset.rarity=rarity; return node;};
  const examples = ['ORDINARY','EPIC','LEGENDARY','EXCLUSIVE'].map((rarity,i)=>({id:String(i+1),side:'sell',skin_id:String(i+1),instance_id:String(i+1),name:['Голубая тян','Токио','Тестовая карта','Коллекционная карта'][i],rarity,file_name:i===0?'blue_t.png':i===1?'map_chan_tokyo.png':'card.jpg',asset:i%2?'DF':'PF',price:String([15000,200,45000,500][i]),owner_name:['Дизайнер','Коллекционер','Игрок','Продавец'][i],owner_game_id:'пример',serial_number:'DEMO-000'+i,own:i===0,state:'open',remaining:1,filled:0,created_ms:Date.now()-i*3600000,description:'Тестовое объявление для оценки интерфейса.',issue_limit:'100',issued_count:'25'}));
  function demoApi(path, body) {
    const [route,search]=path.split('?'), query=new URLSearchParams(search);
    if(route==='catalog')return {skins:examples,rarities:Object.keys(rarityNames).map(rarity=>({rarity}))};
    if(route==='offers'){let items=examples.filter(o=>(query.get('mine')!=='1'||o.own)&&(!query.get('rarity')||o.rarity===query.get('rarity'))&&(!query.get('skinId')||o.skin_id===query.get('skinId'))&&(!query.get('asset')||o.asset===query.get('asset'))&&(!query.get('min')||BigInt(o.price)>=BigInt(query.get('min')))&&(!query.get('max')||BigInt(o.price)<=BigInt(query.get('max')))); const sort=query.get('sort');items.sort((a,b)=>sort==='cheap'?Number(a.price)-Number(b.price):sort==='expensive'?Number(b.price)-Number(a.price):sort==='old'?a.created_ms-b.created_ms:b.created_ms-a.created_ms);return {items,hasMore:false,control:{paused:0}};}
    if(route.startsWith('offers/')){const offer=examples.find(o=>o.id===route.split('/')[1]);return {...offer,skin:offer,serial:offer.serial_number,owner:{id:'пример',name:offer.owner_name},sellerSales:'12'};}
    if(route==='instances')return examples.map(o=>({...o,instance_id:o.id,state:o.own?'reserved':'owned',market_enabled:1}));
    if(route==='account')return {reserves:[],trades:[],appeals:[]};
    if(route==='quote'){const offer=examples.find(o=>o.id===body.offerId)||examples[0];return {...offer,id:'demo',fee:String(Math.floor(Number(offer.price)*(offer.asset==='PF'?.05:.03))),proceeds:String(Number(offer.price)-Math.floor(Number(offer.price)*(offer.asset==='PF'?.05:.03))),quantity:1};}
    if(route==='commit')return {demo:true};
    throw new Error('В примере изменения не сохраняются.');
  }
  let mode = 'buy', page = 0, mine = false, catalog = [], instances = [];
  let requestSequence = 0;
  const status = text => {$('market-status').textContent = text;};
  const errors = {MARKET_PAUSED: 'Рынок временно приостановлен.', QUOTE_CHANGED: 'Условия изменились. Откройте актуальное предложение.', OFFER_CLOSED: 'Предложение уже закрыто.', MARKET_BLOCKED: 'Для вас действует ограничение рынка.', INSUFFICIENT_FUNDS: 'Недостаточно свободной валюты.', SKIN_RESERVED: 'Этот экземпляр уже зарезервирован.', SELF_TRADE: 'Сделка с собой недоступна.', PRICE_OUTSIDE_LIMIT: 'Цена выходит за разрешённые пороги редкости.', DESTINATION_LIMIT: 'Баланс продавца не позволяет зачислить всю сумму.', OFFER_ALREADY_FILLED: 'После первого исполнения условия заявки изменить нельзя.', PLAYER_BLOCKED: 'Действуют ограничения аккаунта или переводов.'};
  async function api(path, body) {
    if(demo)return demoApi(path,body);
    const response = await fetch('/api/v2/skin-market/' + path, body === undefined ? undefined : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const data = await response.json();
    if (!response.ok) throw new Error(errors[data.error] || 'Операция недоступна. Обновите страницу и проверьте данные.');
    return data;
  }
  const button = (text, work) => {const node = element('button', text); node.type = 'button'; node.onclick = async () => {node.disabled = true; try {await work();} catch (error) {status(error.message); alert(error.message);} finally {node.disabled = false;}}; return node;};
  function close() {$('market-detail').hidden = true; $('market-detail').replaceChildren(); document.body.classList.remove('market-detail-open');}
  function detail(title) {
    const body = $('market-detail'); body.replaceChildren(button('Назад', close), element('h2', title)); body.hidden = false; document.body.classList.add('market-detail-open'); return body;
  }
  function option(select, value, text) {const node = element('option', text); node.value = value; select.append(node);}
  function field(form, label, value = '', choices) {
    const row = element('label', label), input = element(choices ? 'select' : 'input');
    if (choices) for (const [id, text] of choices) option(input, id, text);
    input.value = value; row.append(input); form.append(row); return input;
  }
  async function quote(input) {
    const terms = await api('quote', input);
    const body = detail('Подтверждение');
    if (terms.file_name) {const image = element('img'); image.src = assetUrl(terms.file_name); image.alt = terms.name; body.append(image);}
    body.append(element('p', terms.name + (terms.serial ? ' · ' + terms.serial : '')));
    if (input.action === 'cancel') body.append(element('p', 'Снять предложение и освободить резерв?'));
    else {
      body.append(element('p', 'Цена за экземпляр — ' + terms.price + ' ' + terms.asset));
      body.append(element('p', 'Комиссия продавца — ' + terms.fee + ' ' + terms.asset + '. Выручка — ' + terms.proceeds + ' ' + terms.asset));
      body.append(element('p', terms.asset === 'PF' ? 'Комиссия 5% поступает в банк кредитов и вкладов.' : 'Комиссия 3% сгорает.'));
    }
    body.append(button('Подтвердить', async () => {
      const result = await api('commit', {quoteId: terms.id});
      close(); status(result.demo ? '??? ???????? ??????. ???????? ?????? ???.' : result.tradeId ? 'Сделка №' + result.tradeId + ' завершена.' : 'Предложение сохранено.');
      await load();
    }));
  }
  async function offerView(id) {
    const offer = await api('offers/' + id), body = detail(offer.skin.name);
    body.append(paint(element('p',rarityNames[offer.skin.rarity]||offer.skin.rarity),offer.skin.rarity));
    const image = element('img'); image.src = assetUrl(offer.skin.file_name); image.alt = offer.skin.name; body.append(image);
    body.append(button('Увеличить изображение', () => image.classList.toggle('market-zoom')));
    for (const text of ['Опубликовано — '+new Date(Number(offer.created_ms)).toLocaleString('ru-RU'),'Завершённых продаж продавца — '+offer.sellerSales, 'Серийный номер — ' + offer.serial, 'Выпущено ' + offer.skin.issued_count + ' из ' + offer.skin.issue_limit,
      offer.skin.description || '', 'Участник — ' + offer.owner.name + ' (id: ' + offer.owner.id + ')', 'Цена — ' + offer.price + ' ' + offer.asset, 'Остаток — ' + offer.remaining]) body.append(element('p', text));
    if (offer.state !== 'open') {body.append(element('p', 'Предложение закрыто')); return;}
    if (offer.own) {
      const actions = element('div'); actions.className = 'market-row';
      if (!Number(offer.filled)) actions.append(button('Редактировать', () => createForm(offer)));
      actions.append(button('Снять с рынка', () => quote({action: 'cancel', offerId: id}))); body.append(actions);
    } else if (offer.side === 'sell') body.append(button('Купить', () => quote({action: 'accept', offerId: id})));

  }

  async function createForm(existing) {
    instances = await api('instances');
    const side = 'sell';
    const body = detail(existing ? 'Редактировать объявление' : 'Создать объявление');
    const form = element('form'); body.append(form);
    const available = instances.filter(item => item.state === 'owned' && Number(item.market_enabled) && !Number(item.market_frozen));
    const choose = available.map(item => [String(item.instance_id), item.name + ' #' + item.serial_number]);
    if (existing?.side === 'sell') choose.unshift([String(existing.instance_id), existing.skin.name + ' #' + existing.serial]);
    const selected = field(form, 'Экземпляр', existing ? String(existing.instance_id) : choose[0]?.[0] || '', choose);
    if (existing) selected.disabled = true;
    const asset = field(form, 'Валюта', existing?.asset || 'PF', [['PF', 'PF'], ['DF', 'DF']]);
    const price = field(form, 'Цена за экземпляр', existing?.price || ''); price.inputMode = 'numeric'; price.required = true;
    form.append(element('p','После подтверждения скин резервируется. Использовать его можно будет после снятия объявления.'));
    const submit = element('button', 'Предпросмотр условий'); submit.type = 'submit'; submit.disabled = !choose.length; form.append(submit);
    form.onsubmit = async event => {
      event.preventDefault(); submit.disabled = true;
      try {
        const instance = side === 'sell' ? instances.find(item => String(item.instance_id) === selected.value) : null;
        await quote({action: existing ? 'edit' : 'create', offerId: existing?.id, side, skinId: existing?.skin_id || instance?.id || selected.value,
          instanceId: selected.value, asset: asset.value, price: price.value});
      } catch (error) {alert(error.message);}
      finally {submit.disabled = false;}
    };
  }
  async function load() {
    const sequence = ++requestSequence;
    const query = new URLSearchParams({page: String(page)});
    query.set('side', 'sell'); if (mode === 'sell') {query.set('mine', '1');query.set('state','open');}
    for (const [id, key] of [['type', 'skinId'], ['rarity', 'rarity'], ['asset', 'asset'], ['min', 'min'], ['max', 'max'], ['sort', 'sort'], ['serial', 'serial']]) if ($('market-' + id).value) query.set(key, $('market-' + id).value);
    const data = await api('offers?' + query);
    if (sequence !== requestSequence) return;
    $('market-list').replaceChildren();
    if (Number(data.control?.paused)) status('Рынок временно приостановлен. Можно просматривать и снимать свои предложения.');
    for (const offer of data.items) {
      const row = element('article'); row.className = 'market-offer';
      paint(row,offer.rarity);
      const image = element('img'); image.src = assetUrl(offer.file_name); image.alt = offer.name;
      const content = element('div');
      content.append(element('p', offer.name), paint(element('p', (rarityNames[offer.rarity]||offer.rarity) + ' · ' + offer.serial_number),offer.rarity),
        element('p', offer.owner_name + ' · id ' + offer.owner_game_id), element('p', offer.price + ' ' + offer.asset + ' · ' + offer.remaining + ' шт.'), button('Открыть', () => offerView(offer.id)));
      row.append(image, content); $('market-list').append(row);
    }
    if (!data.items.length) $('market-list').append(element('p', 'Предложений нет'));
    $('market-pages').replaceChildren();
    if (page) $('market-pages').append(button('Назад', async () => {page--; await load();}));
    if (data.hasMore) $('market-pages').append(button('Далее', async () => {page++; await load();}));
  }
  async function inventory() {
    const items=await api('instances'), body=detail('Мои скины');
    for(const item of items){const row=paint(element('article'),item.rarity);row.className='market-trade';const image=element('img');image.src=assetUrl(item.file_name);image.alt=item.name;row.append(image,element('p',item.name+' · '+(rarityNames[item.rarity]||item.rarity)),element('p',item.serial_number),element('p',item.state==='reserved'?'Выставлен на продажу — использование заблокировано':'Доступен'));const apply=button('Применить к карте',async()=>{await api('instances/activate',{instanceId:item.instance_id});status('Скин применён');close();});apply.disabled=item.state!=='owned';row.append(apply);body.append(row);}
    if(!items.length)body.append(element('p','У вас пока нет скинов.'));
  }
  async function account(before, appealsBefore, salesOnly = false) {
    page = 0;
    const query = new URLSearchParams(); if (before) query.set('before', before); if (appealsBefore) query.set('appealsBefore', appealsBefore);
    const data = await api('account?' + query);
    const body = detail(salesOnly ? 'История продаж' : 'Мои сделки и обращения');
    body.append(button('Вернуться к рынку', close),button('Мои скины',inventory));
    for (const appeal of data.appeals || []) body.append(element('p', 'Обращение №' + appeal.id + ' · ' + (appeal.state === 'open' ? 'Открыто' : 'Решение — ' + appeal.resolution)));
    if (data.appeals?.length === 50) body.append(button('Ранние обращения', () => account(before, data.appeals.at(-1).id)));
    for (const trade of data.trades.filter(trade => !salesOnly || !Number(trade.is_buyer))) {
      const row = element('article'); row.className = 'market-trade';
      const snapshot = typeof trade.snapshot === 'string' ? JSON.parse(trade.snapshot) : trade.snapshot;
      row.append(element('p', 'Сделка №' + trade.id + ' · ' + snapshot.name + ' #' + snapshot.serial), element('p', (Number(trade.is_buyer) ? 'Покупка — ' : 'Продажа — ') + trade.price + ' ' + trade.asset));
      if (!Number(trade.is_buyer)) row.append(element('p', 'Комиссия — ' + trade.fee + ' ' + trade.asset));
      row.append(button('Обратиться к администратору', () => appeal(trade.id)));
      body.append(row);
    }
    if (data.trades.length === 50) body.append(button('Ранние сделки', () => account(data.trades.at(-1).id, appealsBefore, salesOnly)));
  }
  async function appeal(tradeId) {
    const body = detail('Обращение по сделке №' + tradeId), form = element('form'), text = element('textarea');
    text.required = true; text.maxLength = 4000; text.placeholder = 'Опишите проблему';
    const files = element('input'); files.type = 'file'; files.accept = 'image/png,image/jpeg,image/webp'; files.multiple = true;
    const submit = element('button', 'Отправить обращение'); submit.type = 'submit';
    form.append(text, files, submit); body.append(form);
    form.onsubmit = async event => {
      event.preventDefault(); submit.disabled = true;
      try {
        const images = [];
        for (const file of [...files.files].slice(0, 5)) {
          const response = await fetch('/api/v2/skin-market/evidence', {method: 'POST', headers: {'Content-Type': file.type}, body: file});
          if (!response.ok) throw new Error('Не удалось загрузить изображение');
          images.push((await response.json()).id);
        }
        await api('appeals', {tradeId, message: text.value, images, operationKey: crypto.randomUUID()});
        close(); status('Обращение отправлено');
      } catch (error) {alert(error.message);} finally {submit.disabled = false;}
    };
  }
  document.addEventListener('DOMContentLoaded', async () => {
    function setMode(next) {mode=next; page=0; close(); $('market-buy').setAttribute('aria-pressed',String(mode==='buy')); $('market-sell').setAttribute('aria-pressed',String(mode==='sell')); $('market-create').hidden=mode!=='sell'; $('market-sales').hidden=mode!=='sell'; load().catch(error=>status(error.message));}
    $('market-buy').onclick=()=>setMode('buy');
    $('market-sell').onclick=()=>setMode('sell');
    $('market-sales').onclick=()=>account(undefined,undefined,true).catch(error=>status(error.message));
    $('market-menu-toggle').onclick=()=>{const menu=$('market-menu');menu.hidden=!menu.hidden;$('market-menu-toggle').setAttribute('aria-expanded',String(!menu.hidden));};
    $('market-inventory').onclick=()=>inventory().catch(error=>status(error.message));
    $('market-demo').onclick=()=>{location.search='?demo=1';};
    $('market-filters').onsubmit = event => {event.preventDefault(); page = 0; load().catch(error => status(error.message));};
    $('market-create').onclick = () => createForm().catch(error => status(error.message));
    $('market-mine').onclick = () => account().catch(error => status(error.message));
    try {
      const data = await api('catalog'); catalog = data.skins;
      for (const skin of catalog) option($('market-type'), skin.id, skin.name);
      for (const rarity of data.rarities) option($('market-rarity'), rarity.rarity, rarityNames[rarity.rarity]||rarity.rarity);
      await load();
      if(demo)status('Пример расположения: объявления тестовые, скины и деньги не изменяются.');
      const offer = new URLSearchParams(location.search).get('offer'); if (offer) await offerView(offer);
      if (new URLSearchParams(location.search).get('account') === '1') await account();
    } catch (error) {status(error.message);}
  });
})();
