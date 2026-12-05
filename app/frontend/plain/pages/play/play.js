(() => {
 'use strict';
 const colors={1:'#ffe071',2:'#62baff',5:'#dc76f4',10:'#62ffc1',20:'#ffac50',40:'#ff638f',m2:'#d4d0df',m7:'#ffce42'};
 const root=document.createElement('section');root.id='dream';root.hidden=true;
 root.innerHTML=`<div class="dc-inner"><header class="dc-head"><button class="dc-back" aria-label="Назад"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15 10H5m0 0 5-5m-5 5 5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><h1>Dream Catcher</h1><button class="dc-help" aria-label="Правила"><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7.3 6.7a1.8 1.8 0 0 1 3.5.5c0 1.3-1.8 1.5-1.8 2.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="9" cy="12.4" r=".65" fill="currentColor"/></svg></button><div class="dc-balance dc-glass"><img src="../../icons/PF.svg" alt="PF"><span id="dc-balance">—</span></div></header><div class="dc-history dc-glass"><b>История</b><div id="dc-history" style="display:flex;gap:5px"></div></div><div class="dc-stage"><div class="dc-wheel"><div class="dc-disc"></div><svg class="dc-rim" viewBox="0 0 1000 1000" aria-hidden="true"></svg><div class="dc-hub"><img src="../../img/dream-logo.png" alt="F Bot"></div><svg class="dc-pointer" viewBox="0 0 60 105" aria-hidden="true"><defs><linearGradient id="dc-pin" x2="1" y2="1"><stop stop-color="#fff4a8"/><stop offset=".45" stop-color="#ffa916"/><stop offset="1" stop-color="#fff5a2"/></linearGradient></defs><path d="M30 3C-4 3 2 45 30 100 58 45 64 3 30 3Z" fill="#121217" stroke="url(#dc-pin)" stroke-width="4"/><circle cx="30" cy="25" r="9" fill="url(#dc-pin)"/></svg></div><div class="dc-mult dc-glass">Множитель<br>не активирован</div><div class="dc-legend dc-glass">⚪ 2x Множитель<br>🟡 7x Множитель</div></div><div class="dc-status dc-glass"><strong id="dc-title">Подключение…</strong><small id="dc-subtitle"></small></div><div class="dc-sectors">${[1,2,5,10,20,40].map(x=>`<button class="dc-sector" data-sector="${x}" style="--dc:${colors[x]}" aria-pressed="${x===1}"><strong>${x}x</strong><small>Выплата x${x+1}</small><em></em></button>`).join('')}</div><div class="dc-controls dc-glass"><div class="dc-amount"><button data-change="minus" aria-label="Уменьшить">−</button><input id="dc-amount" type="text" inputmode="numeric" aria-label="Сумма ставки PF" value="1000"><button data-change="plus" aria-label="Увеличить">+</button></div><div class="dc-actions"><button data-change="double">X2</button><button data-change="half">Разделить</button><button data-change="min">Мин</button><button data-change="max">Макс</button></div><button class="dc-submit" disabled>Поставить</button><div class="dc-message" role="status"></div></div></div><div class="dc-rules" hidden><article><h2>Как играть</h2><ol class="dc-steps"><li><b>Выберите число и сумму.</b><br>Ставка — от 100 до 500 000 PF. Нажмите «Поставить».</li><li><b>Успейте за 15 секунд.</b><br>Таймер начинается с первой ставки. Можно ставить на несколько чисел и добавлять ставки. Отмены нет.</li><li><b>Дождитесь результата.</b><br>Выпало ваше число — вы выиграли. Остальные ставки проигрывают.</li></ol><div class="dc-rule-example"><b>Пример</b><br>100 PF на 5x → выплата 600 PF.<br>Если перед ним выпал бонус 7x → 3 600 PF.</div><p><b>Серебро 2x и золото 7x — бонусы.</b> Они перемножаются и запускают повторное вращение. Ставки сохраняются, новые временно закрыты.</p><p class="dc-rule-note">Выплата включает выигравшую ставку. Сумма сверх общего лимита кошелька сгорает. Можно закрыть приложение — сервер сохранит результат и начислит выплату.</p><p id="dc-odds-note" class="dc-rule-note" hidden>В этом раунде действуют тестовые вероятности. Число нарисованных ячеек не отражает шанс; обычные показатели RTP ниже не применяются.</p><details><summary>Сектора, вероятности и расчёт</summary><p>54 равных сектора: 1x — 23; 2x — 15; 5x — 7; 10x — 4; 20x — 2; 40x — 1. Ещё по одному бонусу 2x и 7x. Вероятность каждой ячейки — 1/54.</p><p>Выплата = ставка × (число × накопленный бонус + 1). Без бонуса множитель равен 1. Вращение — 8 с, пауза бонуса — 3,5 с.</p><p>RTP до лимита кошелька: 1x — 95,34%; 2x — 95,51%; 5x — 91,24%; 10x — 96,58%; 20x — 92,74%; 40x — 90,81%.</p></details><button>Понятно</button></article></div>`;
 document.body.append(root);
 const resizeWheel=()=>{const stage=root.querySelector('.dc-stage');root.querySelector('.dc-wheel').style.width=Math.max(0,Math.min(stage.clientWidth*1.16,(stage.clientHeight-20)/0.69))+'px';};
 new ResizeObserver(resizeWheel).observe(root.querySelector('.dc-stage'));
 const $=s=>root.querySelector(s),fmt=x=>BigInt(x).toLocaleString('ru-RU');
 let connected=false,current=null,sector=1,pending=null,busy=false,timer=null,offset=0,animation=null,lastSpin=null,lastPhase=null,pollSession=0;
 const character=window.DreamCharacter.create($('.dc-wheel'),()=>animation?.currentTime);
 const amount=()=>Math.min(500000,Math.max(100,Math.floor(Number($('#dc-amount').value.replace(/\s/g,''))||100)));
 const message=text=>$('.dc-message').textContent=text;
 const errors={DREAM_CLOSED:'Ставки закрыты или раунд изменился.',INSUFFICIENT_FUNDS:'Недостаточно PF.',PLAYER_BANNED:'Игровой доступ ограничен.',DREAM_INVALID:'Проверьте сумму ставки.'};
 async function request(path,options){const r=await fetch('/api/v2/dream/'+path,options);const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.error),{code:data.error});return data;}
 function clock(){if(!current)return;const left=Math.max(0,Math.ceil((current.deadline-Date.now()-offset)/1000));const labels={WAITING:['Ожидание игроков','Сделайте первую ставку, чтобы начать раунд'],BETTING:['Ставки: '+left+' сек.','Выберите сектор и сумму PF'],SPINNING:['Колесо вращается','Ставки закрыты'],MULTIPLIER:['Множитель активирован','Следующее вращение через '+left+' сек.'],SETTLEMENT:['Расчёт выплат','Ставки закрыты']};const l=labels[current.phase];$('#dc-title').textContent=l[0];$('#dc-subtitle').textContent=(current.testOdds?'Тестовые шансы · ':'')+l[1];$('.dc-submit').disabled=!connected||busy||pending!==null||!['WAITING','BETTING'].includes(current.phase)||current.phase==='BETTING'&&!left;}
 function render(s){
 if(root.hidden)return;
 window.DreamWheel.mount($('.dc-wheel'),s.sectors);
 $('#dc-odds-note').hidden=!s.testOdds;connected=true;current=s;offset=s.serverNow-Date.now();$('#dc-balance').textContent=fmt(s.balance);
 const mult=BigInt(s.multiplier);$('.dc-mult').textContent=mult===1n?'Множитель не активирован':'Множитель ×'+fmt(mult);
 for(const b of root.querySelectorAll('[data-sector]')){const x=Number(b.dataset.sector);b.querySelector('small').textContent='Выплата x'+fmt(BigInt(x)*mult+1n);const total=s.bets.filter(v=>Number(v.sector)===x).reduce((n,v)=>n+BigInt(v.amount),0n);b.classList.toggle('has-bet',total>0n);b.querySelector('em').textContent=total?'Ваша ставка: '+fmt(total)+' PF':'';}
 $('#dc-history').replaceChildren(...s.history.map(h=>{const el=document.createElement('span');el.style.setProperty('--dc',colors[h.value]);el.textContent=String(h.value).replace('m','')+'x';el.title=String(h.value).startsWith('m')?'Множитель':'Числовой сектор';return el;}));
 if(s.spinId!==lastSpin||s.phase!==lastPhase){
  animation?.cancel();const disc=$('.dc-disc'),visual=window.DreamWheel.angles(s);
  if(s.phase==='SPINNING'){
   const progress=Math.max(0,Math.min(1,1-(s.deadline-s.serverNow)/8000));
   animation=disc.animate([{transform:'rotate('+visual.from+'deg)'},{transform:'rotate('+visual.to+'deg)'}],{duration:8000,easing:'cubic-bezier(.22,.05,.18,1)',fill:'forwards'});animation.currentTime=progress*8000;
  }else{disc.style.transform='rotate('+visual.to+'deg)';}
  lastSpin=s.spinId;lastPhase=s.phase;
 }
 if(s.phase==='WAITING'&&s.lastBets?.length){const paid=s.lastBets.reduce((n,b)=>n+BigInt(b.payout||0),0n),burned=s.lastBets.reduce((n,b)=>n+BigInt(b.burned||0),0n);message('Выплата: '+fmt(paid)+' PF'+(burned?'. Сгорело сверх лимита: '+fmt(burned)+' PF':''));}
 character.sync(s);
 clock();
 }
 async function poll(session=pollSession){if(root.hidden||session!==pollSession)return;try{const s=await request('state');if(session===pollSession)render(s);}catch{if(session!==pollSession||root.hidden)return;connected=false;message('??? ??????????. ????????????????');$('.dc-submit').disabled=true;}finally{if(session===pollSession&&!root.hidden){const remaining=current?current.deadline-Date.now()-offset:0;const delay=current&&['BETTING','MULTIPLIER'].includes(current.phase)&&remaining<1500?120:1000;timer=setTimeout(()=>poll(session),delay);}}}
 $('#dc-amount').addEventListener('blur',()=>$('#dc-amount').value=amount());
 root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.sector){sector=Number(b.dataset.sector);for(const el of root.querySelectorAll('[data-sector]'))el.setAttribute('aria-pressed',String(el===b));}
  if(b.dataset.change){const n=amount(),actions={minus:n-100,plus:n+100,double:n*2,half:Math.floor(n/2),min:100,max:Math.min(500000,Number(current?.balance||0))};$('#dc-amount').value=Math.min(500000,Math.max(100,actions[b.dataset.change]));}
  if(b.classList.contains('dc-help'))$('.dc-rules').hidden=false;
  if(b.closest('.dc-rules'))$('.dc-rules').hidden=true;
  if(b.classList.contains('dc-back')){root.hidden=true;pollSession++;clearTimeout(timer);animation?.cancel();character.stop();return;}
  if(b.classList.contains('dc-submit')){
   if(busy||!current)return;busy=true;clock();
   pending={roundId:current.roundId,sector,amount:String(amount()),attempt:crypto.randomUUID()};
   sessionStorage.setItem('dream-pending',JSON.stringify(pending));
   try{await request('bets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});pending=null;sessionStorage.removeItem('dream-pending');message('Ставка принята');render(await request('state'));}
   catch(err){message(errors[err.code]||'Ответ не получен. Проверяем принятие ставки…');if(err.code&&err.code!=='UNAVAILABLE'){pending=null;sessionStorage.removeItem('dream-pending');}}
   finally{busy=false;if(pending)recoverBet();clock();}
  }
 });
 async function recoverBet(){if(!pending)return;try{await request('bets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});pending=null;sessionStorage.removeItem('dream-pending');message('Ставка принята');}catch(e){if(e.code&&e.code!=='UNAVAILABLE'){pending=null;sessionStorage.removeItem('dream-pending');message(errors[e.code]||'Ставка не принята');}}if(pending)setTimeout(recoverBet,2000);clock();}
 try{pending=JSON.parse(sessionStorage.getItem('dream-pending'));}catch{}
 if(pending)recoverBet();
 document.getElementById('dream-open').addEventListener('click',()=>{root.hidden=false;pollSession++;resizeWheel();lastPhase=null;poll();});
 setInterval(()=>{if(!root.hidden)clock();},200);
})();
