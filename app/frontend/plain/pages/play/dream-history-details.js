(() => {
 'use strict';
 async function verify(proof,sectors){
  if(!/^[a-f0-9]{64}$/i.test(proof.seed||'')||!Array.isArray(proof.spins)||!proof.spins.length)throw Error('INVALID_PROOF');
  const enc=new TextEncoder(),hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const hashMatches=hex(await crypto.subtle.digest('SHA-256',enc.encode(proof.seed)))===proof.hash;
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(proof.seed.match(/../g),h=>parseInt(h,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const weights=proof.weights,values=[1,2,5,10,20,40,'m2','m7'];
  if(weights&&(!Array.isArray(weights)||weights.length!==8||weights.some(w=>!Number.isInteger(w)||w<0)||weights.reduce((a,b)=>a+b,0)!==10000))throw Error('INVALID_WEIGHTS');
  let spinsMatch=true;
  for(let nonce=0;nonce<proof.spins.length;nonce++){
   let counter=0;
   const random=async max=>{for(;;){const bytes=await crypto.subtle.sign('HMAC',key,enc.encode('DreamCatcher:v1:'+nonce+':'+counter++)),v=new DataView(bytes).getUint32(0);if(v<Math.floor(4294967296/max)*max)return v%max;}};
   let expected;
   if(weights){let ticket=await random(10000),group=0;while(ticket>=weights[group])ticket-=weights[group++];const slots=sectors.map((v,i)=>v===values[group]?i:-1).filter(i=>i>=0);expected=slots[await random(slots.length)];}
   else expected=await random(54);
   if(expected!==proof.spins[nonce])spinsMatch=false;
  }
  return {hashMatches,spinsMatch};
 }
 function create(root,request,getSectors){
  const dialog=document.createElement('dialog');dialog.className='dc-history-proof';
  dialog.innerHTML='<button type="button" class="dc-proof-close" aria-label="Закрыть">×</button><h2>Проверка честности</h2><p class="dc-proof-status" role="status"></p><dl></dl><details><summary>Данные для независимой проверки</summary><pre></pre></details><button type="button" class="dc-proof-retry" hidden>Повторить</button>';
  root.append(dialog);let generation=0,spin=null;
  const close=()=>{generation++;dialog.close();};
  dialog.querySelector('.dc-proof-close').onclick=close;dialog.addEventListener('click',e=>{if(e.target===dialog)close();});dialog.addEventListener('cancel',()=>generation++);
  async function show(id){
   spin=id;const token=++generation,status=dialog.querySelector('.dc-proof-status'),list=dialog.querySelector('dl'),details=dialog.querySelector('details'),retry=dialog.querySelector('.dc-proof-retry');
   status.textContent='Загружаем данные раунда…';status.dataset.state='pending';list.replaceChildren();details.hidden=retry.hidden=true;details.open=false;
   if(!dialog.open)dialog.showModal();
   try{
    const proof=await request('spins/'+encodeURIComponent(id)+'/proof');if(token!==generation)return;
    const field=(label,value)=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;list.append(dt,dd);};
    field('Раунд',proof.roundId);field('Хэш SHA-256',proof.hash||'Для этого старого раунда хэш не сохранён');
    if(!proof.complete){status.textContent='Раунд ещё идёт. Секрет и проверка результатов откроются после завершения.';retry.hidden=false;return;}
    if(!proof.seed||!proof.hash){status.textContent='У этого раунда нет данных для проверки.';return;}
    field('Секрет раунда',proof.seed);
    field('Результаты',proof.spins.map(i=>String(getSectors()[i]).replace('m','')+'x'+(typeof getSectors()[i]==='string'?' MULT':'')).join(' → '));
    if(proof.weights)field('Вероятности','Использованы сохранённые тестовые вероятности раунда.');
    dialog.querySelector('pre').textContent=JSON.stringify(proof,null,2);details.hidden=false;
    const result=await verify(proof,getSectors());if(token!==generation)return;
    status.dataset.state=result.hashMatches&&result.spinsMatch?'ok':'fail';
    status.textContent=result.hashMatches&&result.spinsMatch?'Хэш и результаты всех вращений совпадают.':!result.hashMatches?'Хэш секрета не совпадает.':'Результаты вращений не совпадают.';
   }catch{if(token===generation){status.dataset.state='fail';status.textContent='Не удалось выполнить проверку. Попробуйте ещё раз.';retry.hidden=false;}}
  }
  dialog.querySelector('.dc-proof-retry').onclick=()=>show(spin);
  const cache=new Map(),jobs=[];let active=0;
  function pump(){while(active<3&&jobs.length){active++;jobs.shift()().finally(()=>{active--;pump();});}}
  function photo(bet){const key=bet.playerRef||bet.name;if(cache.has(key))return cache.get(key);const job=new Promise(resolve=>{jobs.push(async()=>{try{const r=await fetch('/api/v2/dream/bets/'+encodeURIComponent(bet.id)+'/avatar',{signal:AbortSignal.timeout(8000)});resolve(r.ok&&r.status!==204?await r.blob():null);}catch{resolve(null);}});pump();});if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(key,job);return job;}
  function avatar(title,bet){
   title.classList.add('dc-player-name');const name=document.createElement('span');name.className='dc-player-nickname';name.textContent=bet.name;const mark=document.createElement('span');mark.className='dc-player-avatar';mark.setAttribute('aria-hidden','true');mark.textContent=Array.from(bet.name||'?')[0].toUpperCase();title.replaceChildren(mark,name);
   photo(bet).then(blob=>{if(!blob||!mark.isConnected)return;const url=URL.createObjectURL(blob),img=document.createElement('img');img.alt='';img.onload=()=>{URL.revokeObjectURL(url);if(mark.isConnected)mark.replaceChildren(img);};img.onerror=()=>URL.revokeObjectURL(url);img.src=url;});
  }
  return {show,close,avatar};
 }
 window.DreamHistoryDetails={create,verify};
})();
