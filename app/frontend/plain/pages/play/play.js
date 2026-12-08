(() => {
 'use strict';
 const colors={1:'#ffe071',2:'#62baff',5:'#dc76f4',10:'#62ffc1',20:'#ffac50',40:'#ff638f',m2:'#d4d0df',m7:'#ffce42'};
 const root=document.createElement('section');root.id='dream';root.hidden=true;
 root.innerHTML=`<div class="dc-inner"><header class="dc-head"><button class="dc-back" aria-label="Назад"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15 10H5m0 0 5-5m-5 5 5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><h1>Dream Catcher</h1><button class="dc-help" aria-label="Правила"><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7.3 6.7a1.8 1.8 0 0 1 3.5.5c0 1.3-1.8 1.5-1.8 2.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="9" cy="12.4" r=".65" fill="currentColor"/></svg></button><button class="dc-sound" aria-label="Выключить звук" aria-pressed="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4Z"/><path class="sound-waves" d="M16 8q5 4 0 8m3-11q8 7 0 14"/><path class="sound-muted" d="m17 9 5 6m0-6-5 6"/></svg></button><div class="dc-balance dc-glass"><img src="../../icons/PF.svg" alt="PF"><span id="dc-balance">-</span></div></header><div class="dc-history dc-glass"><b>История</b><div id="dc-history" style="display:flex;gap:5px"></div></div><div class="dc-stage"><div class="dc-wheel"><div class="dc-disc"></div><svg class="dc-rim" viewBox="0 0 1000 1000" aria-hidden="true"></svg><div class="dc-hub"><img src="../../img/dream-fallback.png?v=20261206-entry28" alt="F Bot"></div><svg class="dc-pointer" viewBox="0 0 60 105" aria-hidden="true"><defs><linearGradient id="dc-pin" x2="1" y2="1"><stop stop-color="#fff4a8"/><stop offset=".45" stop-color="#ffa916"/><stop offset="1" stop-color="#fff5a2"/></linearGradient></defs><path d="M30 3C-4 3 2 45 30 100 58 45 64 3 30 3Z" fill="#121217" stroke="url(#dc-pin)" stroke-width="4"/><circle cx="30" cy="25" r="9" fill="url(#dc-pin)"/></svg></div><div class="dc-mult dc-glass">Множитель<br>не активирован</div><div class="dc-legend dc-glass">⚪ 2x Множитель<br>🟡 7x Множитель</div></div><div class="dc-status dc-glass"><strong id="dc-title">Подключение…</strong><small id="dc-subtitle"></small></div><div class="dc-sectors">${[1,2,5,10,20,40].map(x=>`<button class="dc-sector" data-sector="${x}" style="--dc:${colors[x]}" aria-pressed="false"><strong>${x}x</strong></button>`).join('')}</div><div class="dc-controls dc-glass"><div class="dc-amount"><button data-change="minus" aria-label="Уменьшить">-</button><input id="dc-amount" type="text" inputmode="numeric" aria-label="Сумма ставки PF" value="1000"><button data-change="plus" aria-label="Увеличить">+</button></div><div class="dc-actions"><button id="dc-repeat" type="button" disabled>Повторить</button><button data-change="double" aria-label="Удвоить сумму в поле">X2</button><button data-change="half">Разделить</button><button data-change="min">Мин</button><button data-change="max">Макс</button></div><div class="dc-message" role="status">Ставка по нажатию на число</div></div></div><div class="dc-rules" hidden><article><button class="dc-rules-close" aria-label="Закрыть правила"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button><h2>Как играть</h2><ol class="dc-steps"><li><b>Введите сумму и нажмите на число.</b><br>От 100 до 500 000 PF за нажатие. Деньги списываются сразу; повторный клик добавляет ставку.</li><li><b>Успейте до конца таймера.</b><br>Можно ставить на несколько чисел. Принятые ставки отменить нельзя.</li><li><b>Дождитесь остановки.</b><br>Выпало ваше число - вы выиграли. Результат и ставки игроков находятся ниже колеса.</li></ol><p><b>Серебро 2x и золото 7x - бонусы.</b> После них колесо вращается повторно с теми же ставками. Новые ставки до следующего раунда закрыты.</p><p class="dc-rule-note">Выигрыш начисляется автоматически. Сумма сверх лимита кошелька сгорает. Можно закрыть приложение - сервер сохранит ставку и результат.</p><button>Понятно</button></article></div>`;
 const panel=document.createElement('section');panel.className='dc-bets-panel';panel.innerHTML='<h2>Ставки</h2><nav class="dc-feed-tabs"><button data-feed="current" aria-pressed="true">Ставки</button><button data-feed="wins">Мои выигрыши</button><button data-feed="all">История</button></nav><div id="dc-feed-list"></div><p id="dc-feed-empty">Ставок пока нет</p><button id="dc-feed-more" hidden>Ещё</button><footer class="dc-fairness"><small>Хэш текущего раунда · SHA-256</small><code id="dc-fair-hash"></code><details id="dc-proof" hidden><summary>Проверить раунд</summary><pre id="dc-proof-text"></pre></details></footer>';root.append(panel);
 panel.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.feed){feedFilter=b.dataset.feed;resetFeed();panel.querySelectorAll('[data-feed]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));feed();}if(b.id==='dc-feed-more')feed(true);});
 const backLabel=document.createElement('span');backLabel.textContent='Назад';root.querySelector('.dc-back').append(backLabel);
 for(const action of ['minus','plus']){
  const button=root.querySelector('[data-change="'+action+'"]');
  button.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10'+(action==='plus'?'M8 3v10':'')+'"/></svg>';
 }
 document.body.append(root);
 const resizeWheel=()=>{const stage=root.querySelector('.dc-stage');root.querySelector('.dc-wheel').style.width=Math.max(0,Math.min(stage.clientWidth*1.20,(stage.clientHeight-24)/0.67))+'px';root.querySelector('.dc-wheel').style.setProperty('--dc-timer-size',Math.max(10,Math.min(19,root.querySelector('.dc-wheel').clientWidth*.042))+'px');placeOutcome();};
 new ResizeObserver(resizeWheel).observe(root.querySelector('.dc-stage'));
 const $=s=>root.querySelector(s),fmt=x=>BigInt(x).toLocaleString('ru-RU');
 const wheelView=window.DreamWheel;
 const sectorColor=value=>root.dataset.theme==='matte'?wheelView.color(value,'matte'):colors[value];
 const sectorResult=window.DreamSectorResult.create($('.dc-stage'),wheelView,{onBonusEnter:value=>{sound?.bonus?.(value);shakeBonus();},onBonusExit:()=>sound?.whoosh?.()});
 let connected=false,current=null,pending=null,busy=false,timer=null,offset=0,animation=null,lastSpin=null,lastPhase=null,pollSession=0,stopFlapper=()=>{},feedFilter='current',feedRound=null,feedCursor=null,feedRequest=0,lastFeed=0;
 const owner=()=>String((typeof telegramLaunchUser==='function'?telegramLaunchUser()?.id:null)||'');
 let prefill=true,notifiedRound='';const trackedRounds=new Set();try{for(const id of JSON.parse(sessionStorage.getItem('dream-rounds:'+owner())||'[]'))trackedRounds.add(String(id));notifiedRound=sessionStorage.getItem('dream-result:'+owner())||'';}catch{}
 const trackRound=id=>{if(!id)return;trackedRounds.add(String(id));while(trackedRounds.size>8)trackedRounds.delete(trackedRounds.values().next().value);try{sessionStorage.setItem('dream-rounds:'+owner(),JSON.stringify([...trackedRounds]));}catch{}};
 const sound=typeof wheelSound==='undefined'?null:wheelSound;
 const syncSound=()=>{const enabled=sound?.isEnabled()!==false;$('.dc-sound').classList.toggle('is-muted',!enabled);$('.dc-sound').setAttribute('aria-pressed',String(enabled));$('.dc-sound').setAttribute('aria-label',enabled?'Выключить звук':'Включить звук');};syncSound();root.addEventListener('pointerdown',()=>sound?.unlock());
 const character=window.DreamCharacter.create($('.dc-wheel'),()=>animation?.currentTime);
 let entryToken=0,entryWaiting=false;const entry=window.DreamEntry.create(root,()=>$('.dc-back').click(),()=>document.getElementById(root.dataset.theme==='matte'?'dream-matte-open':'dream-open').click());
 const maxStake=()=>Math.min(500000,Math.max(0,Number(current?.balance??500000)));
 const clampStake=value=>Math.min(maxStake(),Math.max(100,value));
 const readStake=()=>Number($('#dc-amount').value.replace(/\s/g,''));
 const amount=()=>clampStake(Math.floor(readStake())||100);
 function capStakeInput(){if(readStake()>maxStake())$('#dc-amount').value=fmt(maxStake());}
 let feedback='';
 const message=text=>{$('.dc-message').textContent=text;feedback=/^(Выплата:|Ставка принята|Ставка по нажатию)/.test(text)?'':text;if(current)clock();else $('#dc-subtitle').textContent=feedback;};
 const errors={PLAYER_MISSING:'Завершите регистрацию в боте и откройте Mini App заново.',AUTH_REQUIRED:'Откройте Mini App заново для входа.',FORBIDDEN:'Игровой доступ ограничен.',REJECTED:'Ставка не принята. Обновите вход в приложение.',DREAM_BETS_CHANGED:'Ставки изменились. Проверьте сумму и нажмите ещё раз.',DREAM_NO_PREVIOUS_BETS:'В прошлом раунде у вас не было ставок.',DREAM_CLOSED:'Ставки закрыты или раунд изменился.',INSUFFICIENT_FUNDS:'Недостаточно PF.',PLAYER_BANNED:'Игровой доступ ограничен.',DREAM_INVALID:'Проверьте сумму ставки.'};

 const storePending=()=>{try{if(pending)sessionStorage.setItem('dream-pending',JSON.stringify(pending));else sessionStorage.removeItem('dream-pending');}catch{}};
 const operationId=()=>{if(crypto.randomUUID)return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;return [...b].map((v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('');};
 const readRequests=new Map();
 function request(path,options={}){
  if(options.method&&options.method!=='GET')return performRequest(path,options);
  if(readRequests.has(path))return readRequests.get(path);
  const pendingRead=performRequest(path,options).finally(()=>{if(readRequests.get(path)===pendingRead)readRequests.delete(path);});
  readRequests.set(path,pendingRead);return pendingRead;
 }
 const liveBets=window.DreamLiveBets.create($('.dc-stage'),request);
 const historyDetails=window.DreamHistoryDetails.create(root,request,()=>current?.sectors||[]);
 async function performRequest(path,options={}){
  const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),8000);
  try{const r=await fetch('/api/v2/dream/'+path,{...options,signal:abort.signal});let data;try{data=JSON.parse(await r.text());}catch{throw Object.assign(new Error('Invalid response'),{code:r.status===401?'AUTH_REQUIRED':r.status===403?'FORBIDDEN':'UNAVAILABLE'});}
   if(!r.ok){const definitive=[400,401,403,404,409].includes(r.status);throw Object.assign(new Error('HTTP error'),{code:definitive?(data.error&&data.error!=='UNAVAILABLE'?data.error:r.status===401?'AUTH_REQUIRED':'REJECTED'):'UNAVAILABLE'});}return data;
  }finally{clearTimeout(timeout);}
 }
 const stakeFloats=new Map();
 function removeStakeFloat(node){clearTimeout(stakeFloats.get(node));stakeFloats.delete(node);node.remove();}
 function showStakeReceipt(result,accepted){
  if(root.hidden||result.roundId&&current?.roundId!==result.roundId)return;
  const bets=Array.isArray(result.bets)?result.bets:accepted.sector&&accepted.amount?[accepted]:[],totals=new Map();
  for(const bet of bets)totals.set(Number(bet.sector),(totals.get(Number(bet.sector))||0n)+BigInt(bet.amount));
  for(const [sector,total]of totals){
   const button=root.querySelector('.dc-sector[data-sector="'+sector+'"]');if(!button)continue;
   while(stakeFloats.size>=12)removeStakeFloat(stakeFloats.keys().next().value);
   const node=document.createElement('span');node.className='dc-stake-float';node.textContent=fmt(total)+' PF';node.setAttribute('aria-hidden','true');button.append(node);
   node.addEventListener('animationend',()=>removeStakeFloat(node),{once:true});stakeFloats.set(node,setTimeout(()=>removeStakeFloat(node),1800));
  }
 }
 function acceptReceipt(result){
  const accepted=pending;
  if(accepted){
   showStakeReceipt(result,accepted);
   trackRound(result.roundId||accepted.roundId);sound?.bet();
  }
  pending=null;storePending();
  if(current&&result.balance!==undefined){
   if(!result.serverNow||result.serverNow>=current.serverNow){
    current.balance=result.balance;$('#dc-balance').textContent=fmt(result.balance);capStakeInput();
    if(result.serverNow){current.serverNow=result.serverNow;current.snapshotAt=result.serverNow;}
   }
  }
  message(accepted?.mode==='repeat'?'Ставки повторены':accepted?.mode==='double'?'Ставки удвоены':'Ставка принята');
  request('state').then(render).catch(()=>{});
 }
 const feedItems=new Map();
 const series=document.createElement('p');series.className='dc-feed-series';series.hidden=true;$('#dc-feed-list').before(series);
 const feedColumns=document.createElement('div');feedColumns.className='dc-feed-columns';feedColumns.hidden=true;feedColumns.setAttribute('aria-hidden','true');feedColumns.innerHTML='<span></span><span>Ставка</span><span>Выигрыш</span>';$('#dc-feed-list').before(feedColumns);
 function resetFeed(){feedItems.clear();series.hidden=true;feedColumns.hidden=true;feedRequest++;feedCursor=null;lastFeed=0;$('#dc-feed-list').replaceChildren();$('#dc-feed-empty').hidden=false;$('#dc-feed-empty').textContent='Ставок пока нет';$('#dc-feed-more').hidden=true;}
 async function feed(more=false){
  const seq=++feedRequest,filter=feedFilter,roundId=current?.roundId;lastFeed=Date.now();
  try{const data=await request('bets?filter='+filter+(more&&feedCursor?'&before='+feedCursor:''));if(seq!==feedRequest||filter==='current'&&current?.roundId!==roundId)return;
   if(!more)feedItems.clear();feedCursor=data.next;
   for(const bet of data.items)if(filter!=='current'||bet.roundId===roundId)feedItems.set(String(bet.id),bet);
   const grouped=new Map();
   for(const bet of feedItems.values()){
    const key=filter==='current'?JSON.stringify([bet.playerRef||bet.name,bet.roundId,bet.sector]):'bet:'+bet.id;
    const previous=grouped.get(key);
    if(previous){previous.amount=String(BigInt(previous.amount)+BigInt(bet.amount));previous.net=String(BigInt(previous.net||0)+BigInt(bet.net||0));}
    else grouped.set(key,{...bet});
   }
   $('#dc-feed-list').replaceChildren();$('#dc-feed-list').dataset.feed=filter;
   feedColumns.dataset.feed=filter;feedColumns.hidden=filter==='current';feedColumns.lastElementChild.textContent=filter==='wins'?'Выигрыш':'Результат';
   series.dataset.bonuses=JSON.stringify([...feedItems.values()].find(b=>b.roundId===roundId&&b.bonuses?.length)?.bonuses||[]);
   for(const bet of grouped.values()){
    if(filter==='current'&&bet.roundId!==roundId)continue;
    let container=$('#dc-feed-list');
    if(filter!=='current'){
     let group=[...container.children].find(n=>n.dataset.round===bet.roundId);
     if(!group){group=document.createElement('section');group.className='dc-feed-round';group.dataset.round=bet.roundId;group.setAttribute('role','group');container.append(group);}
     container=group;
    }
    const key=filter==='current'?JSON.stringify([bet.playerRef||bet.name,bet.roundId]):'bet:'+bet.id;let row=[...container.children].find(r=>r.dataset.group===key);
    if(!row){row=document.createElement('article');row.className='dc-bet-row';row.dataset.group=key;const title=document.createElement('strong');title.textContent=bet.name;title.hidden=filter==='wins';if(filter!=='wins')historyDetails.avatar(title,bet);const chips=document.createElement('div');chips.className='dc-player-bets';const total=document.createElement('span');total.className='dc-player-total';const bonus=document.createElement('span');bonus.className='dc-round-bonuses';row.append(title,bonus,chips,total);container.append(row);}
    row.dataset.round=bet.roundId;row.dataset.multiplier=bet.multiplier||'1';
    if(row.querySelector('[data-bet-id="'+bet.id+'"]'))continue;
    const chip=document.createElement('div');chip.className='dc-bet-chip '+bet.status;chip.style.setProperty('--bet-color',sectorColor(bet.sector));chip.dataset.betId=bet.id;chip.dataset.sector=bet.sector;chip.dataset.net=bet.net||'0';chip.dataset.amount=bet.amount;chip.dataset.status=bet.status;
    const label=document.createElement('strong');label.className='dc-bet-sector';label.textContent=bet.sector+'x';const amountLabel=document.createElement('span');amountLabel.className='dc-bet-amount';amountLabel.textContent=DreamUI.compactStake(bet.amount)+' PF';amountLabel.title=fmt(bet.amount)+' PF';const result=document.createElement('span');result.className='dc-bet-result';result.textContent=bet.status==='accepted'?'':bet.status==='lost'?'-'+fmt(bet.amount)+' PF':(BigInt(bet.net)>=0n?'+':'')+fmt(bet.net)+' PF';result.hidden=bet.status==='accepted';result.title=result.textContent;chip.title=bet.status==='accepted'?'Ставка принята':bet.status==='lost'?'Проигрыш':'Выигрыш';chip.append(label,amountLabel,result);row.querySelector('.dc-player-bets').append(chip);
    if(bet.mine)row.dataset.mine='true';
    const all=[...row.querySelectorAll('.dc-bet-chip')],active=all.some(c=>c.dataset.status==='accepted'),net=all.reduce((n,c)=>n+BigInt(c.dataset.net),0n),stake=all.reduce((n,c)=>n+BigInt(c.dataset.amount),0n),total=row.querySelector('.dc-player-total');
    total.textContent=active?'Сумма ставок: '+fmt(stake)+' PF':'Итого: '+(net>=0n?'+':'')+fmt(net)+' PF';row.classList.toggle('lost',!active&&net<0n);row.classList.toggle('won',!active&&net>=0n);
   }
   updateMultipliers();
   $('#dc-feed-empty').textContent='Ставок пока нет';$('#dc-feed-empty').hidden=!!$('#dc-feed-list').children.length;$('#dc-feed-more').hidden=!feedCursor;
  }catch{if(seq===feedRequest)$('#dc-feed-empty').textContent='Не удалось загрузить ставки. Обновим при восстановлении связи.';}
 }

 function updateMultipliers(){
  const activeMultiplier=BigInt(current?.multiplier||'1');
  series.hidden=feedFilter!=='current'||activeMultiplier<=1n;
  const bonuses=JSON.parse(series.dataset.bonuses||'[]');
  const product=bonuses.reduce((n,x)=>n*BigInt(x),1n);
  series.textContent=product===activeMultiplier&&bonuses.length?'Множители: '+bonuses.map(x=>'×'+x).join(' → ')+' · итого ×'+fmt(activeMultiplier):'Множитель ×'+fmt(activeMultiplier);
  for(const row of $('#dc-feed-list').querySelectorAll('.dc-bet-row')){
   const live=row.dataset.round===current?.roundId;
   const multiplier=BigInt(live?current.multiplier:row.dataset.multiplier||'1');
   row.querySelector('.dc-round-bonuses').textContent=multiplier>1n?'Множители ×'+fmt(multiplier):'';
   row.querySelector('.dc-round-bonuses').hidden=feedFilter==='current'||multiplier<=1n;
   for(const chip of row.querySelectorAll('.dc-bet-chip')){
    const effective=BigInt(chip.dataset.sector)*multiplier;
    chip.querySelector('strong').textContent=fmt(effective)+'x';
    chip.querySelector('strong').title=chip.dataset.sector+'x × '+fmt(multiplier);
   }
  }
 }
 let celebrated='',effectTimer=0,shakeTimer=0,historySignature='';
 function placeOutcome(){
  const wheel=$('.dc-wheel'),figure=$('.dc-sector-result'),toast=wheel.querySelector('.dc-outcome');if(!toast)return;
  toast.style.top='50%';
  if(figure.hasAttribute('hidden'))return;
  const w=wheel.getBoundingClientRect(),f=figure.getBoundingClientRect(),t=toast.getBoundingClientRect();
  const center=Math.min(w.top+w.height/2,f.top-12-t.height/2);
  toast.style.top=((center-w.top)/w.height*100)+'%';
 }
 function showRoundSector(s,roundId){
  const proof=s.lastProof;
  if(!proof||proof.roundId!==roundId||!['WAITING','BETTING'].includes(s.phase))return;
  const sectorIndex=proof.spins[proof.spins.length-1];
  const finished=proof.finished||(s.lastResult?.roundId===roundId?s.lastResult.finished:null);
  if(!finished)return;
  const duration=4000-Math.max(0,s.serverNow-finished);
  sectorResult.show({sectors:s.sectors,sectorIndex,key:'round:'+roundId,duration});placeOutcome();
 }
 function shakeBonus(){if(document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches)return;clearTimeout(shakeTimer);root.classList.remove('dc-bonus-shake');void root.offsetWidth;root.classList.add('dc-bonus-shake');shakeTimer=setTimeout(()=>root.classList.remove('dc-bonus-shake'),1000);try{window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('light');}catch{}};
 function celebrate(s){
  if(root.hidden||!s.spinId||s.spinId==='0'||celebrated===s.spinId)return;
  celebrated=s.spinId;clearTimeout(effectTimer);const bonus=typeof s.sectors[s.sectorIndex]==='string';$('.dc-wheel').classList.toggle('dc-bonus-burst',bonus);$('.dc-disc').classList.add('is-result');root.querySelectorAll('.dc-cell').forEach(c=>c.classList.toggle('is-winner',Number(c.dataset.index)===Number(s.sectorIndex)));
  if(bonus)sectorResult.show({sectors:s.sectors,sectorIndex:s.sectorIndex,key:'spin:'+s.spinId});
  root.querySelectorAll('.dc-spark').forEach(n=>n.remove());
  const sparkCount=bonus?40:28;
  for(let i=0;i<sparkCount;i++){const n=document.createElement('i');n.className='dc-spark';if(bonus){const angle=i/sparkCount*Math.PI*2;n.style.left=(50+Math.sin(angle)*43)+'%';n.style.top=(50+Math.cos(angle)*43)+'%';}n.style.setProperty('--sx',(Math.random()*70-35)+'px');n.style.setProperty('--sy',(-18-Math.random()*(bonus?85:45))+'px');n.style.animationDelay=(Math.random()*.2)+'s';$('.dc-wheel').append(n);}
  effectTimer=setTimeout(()=>{$('.dc-disc').classList.remove('is-result');root.querySelectorAll('.is-winner,.dc-spark').forEach(n=>{if(n.classList.contains('dc-spark'))n.remove();else n.classList.remove('is-winner');});$('.dc-wheel').classList.remove('dc-bonus-burst');},2000);
 }
 function clock(){if(!current)return;const left=Math.max(0,Math.ceil((current.deadline-Date.now()-offset)/1000));const labels={WAITING:['Ожидание игроков','Сделайте первую ставку, чтобы начать раунд'],BETTING:['Приём ставок','Нажмите на число - сумма спишется сразу'],SPINNING:['Колесо вращается','Ставки закрыты'],MULTIPLIER:['Множитель активирован','Ждём следующее вращение · ставки закрыты'],SETTLEMENT:['Расчёт выплат','Ставки закрыты']};const l=labels[current.phase];$('#dc-title').textContent=l[0];$('#dc-subtitle').textContent=(current.testOdds?'Тестовые шансы · ':'')+(feedback||l[1]);
  const closed=!connected||busy||pending!==null||!['WAITING','BETTING'].includes(current.phase)||current.phase==='BETTING'&&!left;
  for(const b of root.querySelectorAll('.dc-sector[data-sector]'))b.disabled=closed||maxStake()<100;
  const repeat=$('#dc-repeat'),doubling=current.bets.length>0;
  repeat.textContent=doubling?'Удвоить':'Повторить';
  repeat.dataset.mode=doubling?'double':'repeat';
  const cost=doubling?current.bets.reduce((total,bet)=>total+BigInt(bet.amount),0n):BigInt(current.repeatCost||0);
  repeat.disabled=closed||cost===0n||cost>BigInt(current.balance);
 }
 function render(s){
 if(root.hidden||current&&(s.snapshotAt??s.serverNow)<(current.snapshotAt??current.serverNow))return;
 wheelView.mount($('.dc-wheel'),s.sectors);
 if(s.phase==='SPINNING'&&s.spinId!==current?.spinId)sectorResult.clear();
 if(s.phase==='MULTIPLIER'&&typeof s.sectors[s.sectorIndex]==='string'){
  sectorResult.show({sectors:s.sectors,sectorIndex:s.sectorIndex,key:'spin:'+s.spinId,duration:s.deadline-s.serverNow+500,silent:entryWaiting});
 }
 if(prefill){$('#dc-amount').value=fmt(DreamUI.suggestedStake(s.balance));prefill=false;}
 if(s.bets.length)trackRound(s.roundId);
 const res=s.lastResult;if(res&&trackedRounds.has(String(res.roundId))&&res.roundId!==notifiedRound){notifiedRound=res.roundId;try{sessionStorage.setItem('dream-result:'+owner(),notifiedRound);}catch{}const net=BigInt(res.payout)-BigInt(res.stake),toast=document.createElement('div');toast.className='dc-outcome '+(net<0n?'is-loss':'is-win');toast.setAttribute('role','status');toast.textContent=net<0n?'Проигрыш -'+fmt(-net)+' PF':net>0n?'Выигрыш +'+fmt(net)+' PF':'Ставка возвращена';$('.dc-wheel').append(toast);showRoundSector(s,res.roundId);setTimeout(()=>toast.remove(),6200);if(net<0n)sound?.loss();else sound?.reward(false);}
 if(s.lastProof?.finished&&(entryWaiting||s.lastProof.roundId!==current?.lastProof?.roundId))showRoundSector(s,s.lastProof.roundId);
 if(lastPhase==='SPINNING'&&s.phase!=='SPINNING')celebrate(s);
 if(current?.roundId!==s.roundId||feedback.startsWith('Нет соединения.'))feedback='';
 if(!root.classList.contains('dc-is-loading')&&current?.roundId===s.roundId&&DreamUI.bonusTier(s.multiplier)>=3&&BigInt(s.multiplier)>BigInt(current.multiplier)&&$('.dc-bonus-banner').hidden)shakeBonus();
 connected=true;current=s;updateMultipliers();offset=s.serverNow-Date.now();$('#dc-balance').textContent=fmt(s.balance);capStakeInput();
 const mult=BigInt(s.multiplier);const tier=DreamUI.bonusTier(s.multiplier);$('.dc-mult').dataset.bonusTier=String(tier);$('.dc-mult').title=tier?'Серия бонусов: '+(tier===3?'3 и более':tier):'Бонусы ещё не выпадали';$('.dc-mult').textContent=mult===1n?'Множитель не активирован':'Множитель ×'+fmt(mult);
 for(const b of root.querySelectorAll('.dc-sector[data-sector]')){const x=Number(b.dataset.sector),total=s.bets.filter(v=>Number(v.sector)===x).reduce((n,v)=>n+BigInt(v.amount),0n);let badge=b.querySelector('.dc-pool-total');if(!badge){badge=document.createElement('span');badge.className='dc-pool-total';b.append(badge);}const pool=String(total);badge.hidden=total===0n;badge.textContent=DreamUI.compactStake(pool);badge.title=fmt(pool)+' PF - ваши ставки за раунд';b.classList.toggle('has-bet',total>0n);b.setAttribute('aria-pressed',String(total>0n));b.setAttribute('aria-label','Поставить '+amount()+' PF на '+x+'x');}
 $('#dc-fair-hash').textContent=s.fairness?.hash||'Хэш недоступен для старого раунда';
 $('#dc-proof').hidden=!s.lastProof;if(s.lastProof)$('#dc-proof-text').textContent='Seed: '+s.lastProof.seed+'\nSHA-256: '+s.lastProof.hash;
 const nextHistory=JSON.stringify(s.history);
 if(nextHistory!==historySignature){historySignature=nextHistory;$('#dc-history').replaceChildren(...s.history.map(h=>{const el=document.createElement('button');el.type='button';el.dataset.spinId=h.id;el.onclick=()=>historyDetails.show(h.id);el.style.setProperty('--dc',sectorColor(h.value));el.textContent=String(h.value).startsWith('m')?String(h.value).slice(1)+'x MULT':h.value+'x'+(BigInt(h.multiplier||1)>1n?' · ×'+h.multiplier:'');el.title=String(h.value).startsWith('m')?'Множитель':'Числовой сектор';return el;}));
 }
 $('.dc-wheel').classList.toggle('is-spinning',s.phase==='SPINNING');
 if(s.spinId!==lastSpin||s.phase!==lastPhase){
  stopFlapper();animation?.cancel();const disc=$('.dc-disc'),visual=wheelView.angles(s);
  if(s.phase==='SPINNING'){
   const progress=Math.max(0,Math.min(1,1-(s.deadline-s.serverNow)/8000));
   const motion=wheelView.motion?.(s);animation=disc.animate(motion?.keyframes||[{transform:'rotate('+visual.from+'deg)'},{transform:'rotate('+visual.to+'deg)'}],{duration:8000,easing:motion?.easing||'cubic-bezier(.22,.05,.18,1)',fill:'forwards'});animation.currentTime=progress*8000;const spinning=animation;animation.finished.then(()=>{if(animation===spinning)celebrate(s);}).catch(()=>{});stopFlapper=wheelView.animateFlapper($('.dc-wheel'),animation,()=>sound?.tick(.45));if(progress<.1)sound?.start();
  }else{disc.style.transform='rotate('+visual.to+'deg)';}
  lastSpin=s.spinId;lastPhase=s.phase;
 }
 if(feedFilter==='current'&&feedRound!==s.roundId){feedRound=s.roundId;resetFeed();}
 if(Date.now()-lastFeed>2500)feed();
 character.sync(s);liveBets.sync(s,!document.hidden);
 if(entryWaiting){entryWaiting=false;const token=entryToken;entry.progress(80);character.loaded.then(()=>{if(token===entryToken)entry.progress(95);return character.firstFrame;}).then(()=>requestAnimationFrame(()=>{if(token===entryToken&&!root.hidden)entry.hide();}));}
 clock();
 }
 async function poll(session=pollSession){if(root.hidden||session!==pollSession)return;try{const s=await request('state');if(session===pollSession)render(s);}catch{if(session!==pollSession||root.hidden)return;connected=false;entry.fail();message('Нет соединения. Восстанавливаем…');for(const b of root.querySelectorAll('.dc-sector[data-sector],#dc-repeat'))b.disabled=true;}finally{if(session===pollSession&&!root.hidden){const remaining=current?current.deadline-Date.now()-offset:0;const delay=current&&['BETTING','MULTIPLIER'].includes(current.phase)&&remaining<1500?150:1000;timer=setTimeout(()=>poll(session),delay);}}}
 $('#dc-amount').addEventListener('input',capStakeInput);
 $('#dc-amount').addEventListener('blur',()=>$('#dc-amount').value=fmt(amount()));
 root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.classList.contains('dc-sound')){sound?.setEnabled(!sound.isEnabled());sound?.unlock();syncSound();return;}
  if(b.dataset.change){const n=amount(),step=Number(DreamUI.stakeStep(current?.balance||0)),actions={minus:n-step,plus:n+step,double:n*2,half:Math.floor(n/2),min:100,max:Math.min(500000,Number(current?.balance||0))};$('#dc-amount').value=fmt(clampStake(actions[b.dataset.change]));}
  if(b.classList.contains('dc-help'))$('.dc-rules').hidden=false;
  if(b.closest('.dc-rules'))$('.dc-rules').hidden=true;
  if(b.classList.contains('dc-back')){root.hidden=true;for(const node of [...stakeFloats.keys()])removeStakeFloat(node);historyDetails.close();sectorResult.clear();clearTimeout(shakeTimer);root.classList.remove('dc-bonus-shake');entryToken++;entryWaiting=false;entry.hide();pollSession++;clearTimeout(timer);animation?.cancel();stopFlapper();character.stop();liveBets.stop();clearTimeout(effectTimer);$('.dc-disc').classList.remove('is-result');root.querySelectorAll('.dc-spark').forEach(n=>n.remove());return;}
  if(b.dataset.sector||b.id==='dc-repeat'){
   if(b.disabled||busy||pending||!connected||!current)return;
   busy=true;
   const selection=b.dataset.sector?{sector:Number(b.dataset.sector),amount:String(amount())}:{mode:b.dataset.mode,expectedBets:current.bets.length};
   pending={owner:owner(),roundId:current.roundId,...selection,attempt:operationId()};clock();
   storePending();message('Отправляем ставку…');
   try{const result=await request('bets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});acceptReceipt(result);}
   catch(err){message(err.code&&err.code!=='UNAVAILABLE'?(errors[err.code]||'Ставка не принята. Обновите вход в приложение.'):'Проверяем статус ставки. Повторного списания не будет.');if(err.code&&err.code!=='UNAVAILABLE'){pending=null;storePending();}}
   finally{busy=false;if(pending)recoverBet();clock();}
  }
 });
 async function recoverBet(){if(!pending)return;try{acceptReceipt(await request('bets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)}));}catch(e){if(e.code&&e.code!=='UNAVAILABLE'){pending=null;storePending();message(errors[e.code]||'Не удалось принять ставку. Обновите вход при необходимости.');}}if(pending)setTimeout(recoverBet,2000);clock();}

 try{pending=JSON.parse(sessionStorage.getItem('dream-pending'));if(pending&&pending.owner!==owner()){pending=null;storePending();message('Проверьте прошлые ставки в разделе «История».');}}catch{}
 if(pending)recoverBet();
 for(const id of ['dream-open','dream-matte-open'])document.getElementById(id).addEventListener('click',()=>{
  root.dataset.theme=id==='dream-matte-open'?'matte':'classic';
  $('.dc-head h1').textContent=id==='dream-matte-open'?'Dream Matte':'Dream Catcher';
  for(const button of root.querySelectorAll('.dc-sector[data-sector]'))button.style.setProperty('--dc',sectorColor(button.dataset.sector));
  historySignature='';
  root.querySelectorAll('.dc-outcome').forEach(n=>n.remove());feedback='';$('#dc-subtitle').setAttribute('role','status');
  root.hidden=false;entryToken++;entryWaiting=true;entry.start();const token=entryToken;
  character.loaded.then(()=>{if(token===entryToken&&entryWaiting)entry.progress(65);});
  root.scrollTop=0;prefill=true;lastFeed=0;syncSound();pollSession++;resizeWheel();lastPhase=null;poll();
 });
 setInterval(()=>{if(!root.hidden)clock();},200);
})();
