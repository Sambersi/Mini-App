(() => {
 'use strict';
 const colors={1:'#ffe071',2:'#62baff',5:'#dc76f4',10:'#62ffc1',20:'#ffac50',40:'#ff638f',m2:'#d4d0df',m7:'#ffce42'};
 const root=document.createElement('section');root.id='dream';root.hidden=true;
 root.innerHTML=`<div class="dc-inner"><header class="dc-head"><button class="dc-back" aria-label="Назад"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15 10H5m0 0 5-5m-5 5 5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><h1>Dream Catcher</h1><button class="dc-help" aria-label="Правила"><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7.3 6.7a1.8 1.8 0 0 1 3.5.5c0 1.3-1.8 1.5-1.8 2.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="9" cy="12.4" r=".65" fill="currentColor"/></svg></button><div class="dc-balance dc-glass"><img src="../../icons/PF.svg" alt="PF"><span id="dc-balance">—</span></div></header><div class="dc-history dc-glass"><b>История</b><div id="dc-history" style="display:flex;gap:5px"></div></div><div class="dc-stage"><div class="dc-wheel"><div class="dc-disc"></div><svg class="dc-rim" viewBox="0 0 1000 1000" aria-hidden="true"></svg><div class="dc-hub"><img src="../../img/dream-logo.png" alt="F Bot"></div><svg class="dc-pointer" viewBox="0 0 60 105" aria-hidden="true"><defs><linearGradient id="dc-pin" x2="1" y2="1"><stop stop-color="#fff4a8"/><stop offset=".45" stop-color="#ffa916"/><stop offset="1" stop-color="#fff5a2"/></linearGradient></defs><path d="M30 3C-4 3 2 45 30 100 58 45 64 3 30 3Z" fill="#121217" stroke="url(#dc-pin)" stroke-width="4"/><circle cx="30" cy="25" r="9" fill="url(#dc-pin)"/></svg></div><div class="dc-mult dc-glass">Множитель<br>не активирован</div><div class="dc-legend dc-glass">⚪ 2x Множитель<br>🟡 7x Множитель</div></div><div class="dc-status dc-glass"><strong id="dc-title">Подключение…</strong><small id="dc-subtitle"></small></div><div class="dc-sectors">${[1,2,5,10,20,40].map(x=>`<button class="dc-sector" data-sector="${x}" style="--dc:${colors[x]}" aria-pressed="${x===1}"><strong>${x}x</strong></button>`).join('')}</div><div class="dc-controls dc-glass"><div class="dc-amount"><button data-change="minus" aria-label="Уменьшить">−</button><input id="dc-amount" type="text" inputmode="numeric" aria-label="Сумма ставки PF" value="1000"><button data-change="plus" aria-label="Увеличить">+</button></div><div class="dc-actions"><button data-change="double">X2</button><button data-change="half">Разделить</button><button data-change="min">Мин</button><button data-change="max">Макс</button></div><div class="dc-message" role="status">Ставка по нажатию на число</div></div></div><div class="dc-rules" hidden><article><h2>Как играть</h2><ol class="dc-steps"><li><b>Введите сумму и нажмите на число.</b><br>От 100 до 500 000 PF за нажатие. Деньги списываются сразу; повторный клик добавляет ставку.</li><li><b>Успейте за 15 секунд.</b><br>Таймер начинается с первой ставки. Можно ставить на несколько чисел и добавлять ставки. Отмены нет.</li><li><b>Дождитесь результата.</b><br>Выпало ваше число — вы выиграли. Остальные ставки проигрывают.</li></ol><div class="dc-rule-example"><b>Пример</b><br>100 PF на 5x → выплата 600 PF.<br>Если перед ним выпал бонус 7x → 3 600 PF.</div><p><b>Серебро 2x и золото 7x — бонусы.</b> Они перемножаются и запускают повторное вращение. Ставки сохраняются, новые временно закрыты.</p><p class="dc-rule-note">Выплата включает выигравшую ставку. Сумма сверх общего лимита кошелька сгорает. Можно закрыть приложение — сервер сохранит результат и начислит выплату.</p><p id="dc-odds-note" class="dc-rule-note" hidden>В этом раунде действуют тестовые вероятности. Число нарисованных ячеек не отражает шанс; обычные показатели RTP ниже не применяются.</p><details><summary>Сектора, вероятности и расчёт</summary><p>54 равных сектора: 1x — 23; 2x — 15; 5x — 7; 10x — 4; 20x — 2; 40x — 1. Ещё по одному бонусу 2x и 7x. Вероятность каждой ячейки — 1/54.</p><p>Выплата = ставка × (число × накопленный бонус + 1). Без бонуса множитель равен 1. Вращение — 8 с, пауза бонуса — 3,5 с.</p><p>RTP до лимита кошелька: 1x — 95,34%; 2x — 95,51%; 5x — 91,24%; 10x — 96,58%; 20x — 92,74%; 40x — 90,81%.</p></details><button>Понятно</button></article></div>`;
 const panel=document.createElement('section');panel.className='dc-bets-panel';panel.innerHTML='<h2>Ставки</h2><div id="dc-own-bets"></div><nav class="dc-feed-tabs"><button data-feed="all" aria-pressed="true">Ставки</button><button data-feed="mine">Мои</button><button data-feed="wins">Выигрыши</button></nav><div id="dc-feed-list"></div><p id="dc-feed-empty">Ставок пока нет</p><button id="dc-feed-more" hidden>Ещё</button><footer class="dc-fairness"><small>Хэш текущего раунда · SHA-256</small><code id="dc-fair-hash"></code><details id="dc-proof" hidden><summary>Проверка прошлого раунда</summary><pre id="dc-proof-text"></pre></details></footer>';root.append(panel);
 panel.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.feed){feedFilter=b.dataset.feed;panel.querySelectorAll('[data-feed]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));feed();}if(b.id==='dc-feed-more')feed(true);});
 document.body.append(root);
 const resizeWheel=()=>{const stage=root.querySelector('.dc-stage');root.querySelector('.dc-wheel').style.width=Math.max(0,Math.min(stage.clientWidth*1.16,(stage.clientHeight-20)/0.69))+'px';};
 new ResizeObserver(resizeWheel).observe(root.querySelector('.dc-stage'));
 const $=s=>root.querySelector(s),fmt=x=>BigInt(x).toLocaleString('ru-RU');
 let connected=false,current=null,sector=1,pending=null,busy=false,timer=null,offset=0,animation=null,lastSpin=null,lastPhase=null,pollSession=0,stopFlapper=()=>{},feedFilter='all',feedCursor=null,feedRequest=0,lastFeed=0;
 const character=window.DreamCharacter.create($('.dc-wheel'),()=>animation?.currentTime);
 const amount=()=>Math.min(500000,Math.max(100,Math.floor(Number($('#dc-amount').value.replace(/\s/g,''))||100)));
 const message=text=>$('.dc-message').textContent=text;
 const errors={PLAYER_MISSING:'Завершите регистрацию в боте и откройте Mini App заново.',AUTH_REQUIRED:'Откройте Mini App заново для входа.',FORBIDDEN:'Игровой доступ ограничен.',REJECTED:'Ставка не принята. Обновите вход в приложение.',DREAM_CLOSED:'Ставки закрыты или раунд изменился.',INSUFFICIENT_FUNDS:'Недостаточно PF.',PLAYER_BANNED:'Игровой доступ ограничен.',DREAM_INVALID:'Проверьте сумму ставки.'};
 const owner=()=>String((typeof telegramLaunchUser==='function'?telegramLaunchUser()?.id:null)||'');
 const storePending=()=>{try{if(pending)sessionStorage.setItem('dream-pending',JSON.stringify(pending));else sessionStorage.removeItem('dream-pending');}catch{}};
 const operationId=()=>{if(crypto.randomUUID)return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;return [...b].map((v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('');};
 async function request(path,options={}){
  const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),8000);
  try{const r=await fetch('/api/v2/dream/'+path,{...options,signal:abort.signal});let data;try{data=JSON.parse(await r.text());}catch{throw Object.assign(new Error('Invalid response'),{code:r.status===401?'AUTH_REQUIRED':r.status===403?'FORBIDDEN':'UNAVAILABLE'});}
   if(!r.ok){const definitive=[400,401,403,404,409].includes(r.status);throw Object.assign(new Error('HTTP error'),{code:definitive?(data.error&&data.error!=='UNAVAILABLE'?data.error:r.status===401?'AUTH_REQUIRED':'REJECTED'):'UNAVAILABLE'});}return data;
  }finally{clearTimeout(timeout);}
 }
 function acceptReceipt(result){pending=null;storePending();if(current&&result.balance!==undefined){current.balance=result.balance;$('#dc-balance').textContent=fmt(result.balance);if(result.serverNow)current.serverNow=Math.max(current.serverNow,result.serverNow);}message('Ставка принята');request('state').then(render).catch(()=>{});}
 async function feed(more=false){
  const seq=++feedRequest;lastFeed=Date.now();
  try{const data=await request('bets?filter='+feedFilter+(more&&feedCursor?'&before='+feedCursor:''));if(seq!==feedRequest)return;
   if(!more)$('#dc-feed-list').replaceChildren();feedCursor=data.next;
   for(const bet of data.items){
    const key=(bet.playerRef||bet.name)+':'+(bet.roundId||'current');let row=[...$('#dc-feed-list').children].find(r=>r.dataset.group===key);
    if(!row){row=document.createElement('article');row.className='dc-bet-row';row.dataset.group=key;const title=document.createElement('strong');title.textContent=bet.name;const chips=document.createElement('div');chips.className='dc-player-bets';const total=document.createElement('span');total.className='dc-player-total';row.append(title,chips,total);$('#dc-feed-list').append(row);}
    if(row.querySelector('[data-bet-id="'+bet.id+'"]'))continue;
    const chip=document.createElement('div');chip.className='dc-bet-chip '+bet.status;chip.dataset.betId=bet.id;chip.dataset.net=bet.net||'0';chip.dataset.amount=bet.amount;chip.dataset.status=bet.status;
    const label=document.createElement('strong');label.textContent=bet.sector+'x · '+fmt(bet.amount)+' PF';const result=document.createElement('span');result.className='dc-bet-result';result.textContent=bet.status==='accepted'?'Текущая ставка':bet.status==='lost'?'Проигрыш −'+fmt(bet.amount)+' PF':'Выигрыш '+(BigInt(bet.net)>=0n?'+':'')+fmt(bet.net)+' PF';chip.append(label,result);row.querySelector('.dc-player-bets').append(chip);
    if(bet.mine)row.dataset.mine='true';
    const all=[...row.querySelectorAll('.dc-bet-chip')],active=all.some(c=>c.dataset.status==='accepted'),net=all.reduce((n,c)=>n+BigInt(c.dataset.net),0n),stake=all.reduce((n,c)=>n+BigInt(c.dataset.amount),0n),total=row.querySelector('.dc-player-total');
    total.textContent=active?'Текущие ставки: '+fmt(stake)+' PF':'Итого по показанным ставкам: '+(net>=0n?'+':'')+fmt(net)+' PF';row.classList.toggle('lost',!active&&net<0n);row.classList.toggle('won',!active&&net>=0n);
   }
   $('#dc-feed-empty').textContent='Ставок пока нет';$('#dc-feed-empty').hidden=!!$('#dc-feed-list').children.length;$('#dc-feed-more').hidden=!feedCursor;
  }catch{if(seq===feedRequest)$('#dc-feed-empty').textContent='Не удалось загрузить ставки. Обновим при восстановлении связи.';}
 }

 function clock(){if(!current)return;const left=Math.max(0,Math.ceil((current.deadline-Date.now()-offset)/1000));const labels={WAITING:['Ожидание игроков','Сделайте первую ставку, чтобы начать раунд'],BETTING:['Ставки: '+left+' сек.','Нажмите на число — сумма спишется сразу'],SPINNING:['Колесо вращается','Ставки закрыты'],MULTIPLIER:['Множитель активирован','Следующее вращение через '+left+' сек.'],SETTLEMENT:['Расчёт выплат','Ставки закрыты']};const l=labels[current.phase];$('#dc-title').textContent=l[0];$('#dc-subtitle').textContent=(current.testOdds?'Тестовые шансы · ':'')+l[1];for(const b of root.querySelectorAll('[data-sector]'))b.disabled=!connected||busy||pending!==null||!['WAITING','BETTING'].includes(current.phase)||current.phase==='BETTING'&&!left;}
 function render(s){
 if(root.hidden||current&&s.serverNow<current.serverNow)return;
 window.DreamWheel.mount($('.dc-wheel'),s.sectors);
 $('#dc-odds-note').hidden=!s.testOdds;connected=true;current=s;offset=s.serverNow-Date.now();$('#dc-balance').textContent=fmt(s.balance);
 const mult=BigInt(s.multiplier);$('.dc-mult').textContent=mult===1n?'Множитель не активирован':'Множитель ×'+fmt(mult);
 for(const b of root.querySelectorAll('[data-sector]')){const x=Number(b.dataset.sector),total=s.bets.filter(v=>Number(v.sector)===x).reduce((n,v)=>n+BigInt(v.amount),0n);b.classList.toggle('has-bet',total>0n);b.setAttribute('aria-label','Поставить '+amount()+' PF на '+x+'x');}
 $('#dc-fair-hash').textContent=s.fairness?.hash||'Хэш недоступен для старого раунда';
 $('#dc-proof').hidden=!s.lastProof;if(s.lastProof)$('#dc-proof-text').textContent=JSON.stringify(s.lastProof,null,2);
 const own=$('#dc-own-bets');own.replaceChildren();for(const x of [1,2,5,10,20,40]){const n=s.bets.filter(b=>Number(b.sector)===x).reduce((a,b)=>a+BigInt(b.amount),0n);if(n){const chip=document.createElement('span');chip.textContent=x+'x · '+fmt(n)+' PF';own.append(chip);}}
 $('#dc-history').replaceChildren(...s.history.map(h=>{const el=document.createElement('span');el.style.setProperty('--dc',colors[h.value]);el.textContent=String(h.value).replace('m','')+'x';el.title=String(h.value).startsWith('m')?'Множитель':'Числовой сектор';return el;}));
 if(s.spinId!==lastSpin||s.phase!==lastPhase){
  stopFlapper();animation?.cancel();const disc=$('.dc-disc'),visual=window.DreamWheel.angles(s);
  if(s.phase==='SPINNING'){
   const progress=Math.max(0,Math.min(1,1-(s.deadline-s.serverNow)/8000));
   animation=disc.animate([{transform:'rotate('+visual.from+'deg)'},{transform:'rotate('+visual.to+'deg)'}],{duration:8000,easing:'cubic-bezier(.22,.05,.18,1)',fill:'forwards'});animation.currentTime=progress*8000;stopFlapper=window.DreamWheel.animateFlapper($('.dc-wheel'),animation);
  }else{disc.style.transform='rotate('+visual.to+'deg)';}
  lastSpin=s.spinId;lastPhase=s.phase;
 }
 if(s.phase==='WAITING'&&s.lastBets?.length){const paid=s.lastBets.reduce((n,b)=>n+BigInt(b.payout||0),0n),burned=s.lastBets.reduce((n,b)=>n+BigInt(b.burned||0),0n);message('Выплата: '+fmt(paid)+' PF'+(burned?'. Сгорело сверх лимита: '+fmt(burned)+' PF':''));}
 if(Date.now()-lastFeed>2500)feed();
 character.sync(s);
 clock();
 }
 async function poll(session=pollSession){if(root.hidden||session!==pollSession)return;try{const s=await request('state');if(session===pollSession)render(s);}catch{if(session!==pollSession||root.hidden)return;connected=false;message('Нет соединения. Восстанавливаем…');for(const b of root.querySelectorAll('[data-sector]'))b.disabled=true;}finally{if(session===pollSession&&!root.hidden){const remaining=current?current.deadline-Date.now()-offset:0;const delay=current&&['BETTING','MULTIPLIER'].includes(current.phase)&&remaining<1500?500:1000;timer=setTimeout(()=>poll(session),delay);}}}
 $('#dc-amount').addEventListener('blur',()=>$('#dc-amount').value=amount());
 root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.sector){sector=Number(b.dataset.sector);for(const el of root.querySelectorAll('[data-sector]'))el.setAttribute('aria-pressed',String(el===b));}
  if(b.dataset.change){const n=amount(),actions={minus:n-100,plus:n+100,double:n*2,half:Math.floor(n/2),min:100,max:Math.min(500000,Number(current?.balance||0))};$('#dc-amount').value=Math.min(500000,Math.max(100,actions[b.dataset.change]));}
  if(b.classList.contains('dc-help'))$('.dc-rules').hidden=false;
  if(b.closest('.dc-rules'))$('.dc-rules').hidden=true;
  if(b.classList.contains('dc-back')){root.hidden=true;pollSession++;clearTimeout(timer);animation?.cancel();stopFlapper();character.stop();return;}
  if(b.dataset.sector){
   if(busy||pending||!connected||!current||!['WAITING','BETTING'].includes(current.phase))return;busy=true;clock();
   pending={owner:owner(),roundId:current.roundId,sector,amount:String(amount()),attempt:operationId()};
   storePending();message('Отправляем ставку…');
   try{const result=await request('bets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});acceptReceipt(result);}
   catch(err){message(err.code&&err.code!=='UNAVAILABLE'?(errors[err.code]||'Ставка не принята. Обновите вход в приложение.'):'Проверяем статус ставки. Повторного списания не будет.');if(err.code&&err.code!=='UNAVAILABLE'){pending=null;storePending();}}
   finally{busy=false;if(pending)recoverBet();clock();}
  }
 });
 async function recoverBet(){if(!pending)return;try{acceptReceipt(await request('bets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)}));}catch(e){if(e.code&&e.code!=='UNAVAILABLE'){pending=null;storePending();message(errors[e.code]||'Не удалось принять ставку. Обновите вход при необходимости.');}}if(pending)setTimeout(recoverBet,2000);clock();}

 try{pending=JSON.parse(sessionStorage.getItem('dream-pending'));if(pending&&pending.owner!==owner()){pending=null;storePending();message('Проверьте прошлые ставки в разделе «Мои».');}}catch{}
 if(pending)recoverBet();
 document.getElementById('dream-open').addEventListener('click',()=>{root.hidden=false;root.scrollTop=0;pollSession++;resizeWheel();lastPhase=null;poll();});
 setInterval(()=>{if(!root.hidden)clock();},200);
})();
