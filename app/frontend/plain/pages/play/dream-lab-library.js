(() => {
 'use strict';
 const site=new URL('dream-lab.html',document.currentScript.src),lastProject='dream-lab-project-v1';
 function create({root,capture,normalize,applyScene,baseline}){
  const panel=document.createElement('section');panel.className='dl-library';
  panel.innerHTML='<div class="dl-library-heading"><h2>Варианты</h2><span class="dl-library-state" role="status">Подключаем сервер…</span></div><div class="dl-library-toolbar"><button data-library="new">+ Новый вариант</button><button data-library="save">Сохранить</button><button data-library="copy">Сохранить копию</button></div><label>Название варианта<input class="dl-scene-name" maxlength="64" value="Вариант 01" placeholder="Например: мягкий флаппер"></label><p class="dl-scene-meta"></p><details class="dl-library-list" open><summary>Сохранённые варианты</summary><div class="dl-library-items"></div></details><div class="dl-library-toolbar"><button data-library="refresh">Обновить список</button><button data-library="share">Ссылка для друга</button><button data-library="baseline">Открыть исходный</button><button data-library="delete">Удалить вариант</button></div><div class="dl-library-toolbar"><button data-library="export">Экспорт JSON</button><button data-library="import">Импорт JSON</button><button data-library="legacy" hidden>Перенести локальные варианты</button></div><input class="dl-library-file" type="file" accept="application/json,.json" hidden><input class="dl-share-url" aria-label="Ссылка на общий проект" readonly hidden><div class="dl-library-decision" hidden></div><p class="dl-library-message" role="status"></p>';
  root.querySelector('.dl-panel').prepend(panel);
  const $=s=>panel.querySelector(s),name=$('.dl-scene-name'),message=$('.dl-library-message'),decision=$('.dl-library-decision');
  let token='',revision=0,scenes=[],active=null,saved='',ready=false,busy=false,pending=null,connecting=false;
  const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  const localGet=key=>{try{return localStorage.getItem(key);}catch{return null;}},localSet=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
  const stamp=()=>{const s=capture(name.value);return JSON.stringify({name:s.name,geometry:s.geometry,profile:s.profile,speed:s.speed,debug:s.debug});};
  const dirty=()=>!!saved&&stamp()!==saved;
  function changed(){if(!ready||busy)return;$('.dl-library-state').textContent=dirty()?'Есть изменения':active?'На сервере':'Новый вариант';$('.dl-scene-meta').textContent=dirty()?'Изменения ещё не сохранены.':active?'Вариант сохранён. Название можно изменить в поле выше.':'Исходные настройки. Нажмите «Сохранить», чтобы создать вариант.';}
  function setBusy(value){busy=value;for(const b of panel.querySelectorAll('button'))b.disabled=value||!ready;name.disabled=value||!ready;}
  function shareURL(){const url=new URL(site);url.hash=new URLSearchParams({project:token,...(active?{scene:active}:{})});return url.href;}
  function rememberLocation(){localSet(lastProject,token);if(active)localSet('dream-lab-active:'+token,active);if(document.documentElement.hasAttribute('data-dream-lab-standalone'))history.replaceState(null,'',shareURL());}
  async function request(method,body){
   let response;try{response=await fetch('/dream-lab-api/'+(method==='POST'?'projects':'project'),{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,credentials:'omit',signal:AbortSignal.timeout(12000)});}catch{throw Error('Нет соединения с сервером. Правки остались в редакторе; повторите сохранение.');}
   const data=await response.json().catch(()=>({}));if(!response.ok){const e=Error(({PROJECT_NOT_FOUND:'Проект по ссылке не найден.',RATE_LIMIT:'Слишком много запросов. Повторите через минуту.',INVALID_LIBRARY:'В проекте может быть не больше 80 вариантов.',LIBRARY_UNAVAILABLE:'Сервер временно недоступен. Правки остались в редакторе.',PROJECT_LIMIT:'Сервер не может создать новый проект.'})[data.error]||'Не удалось сохранить вариант. Проверьте данные и повторите.');e.code=data.error;throw e;}return data;
  }
  function accept(data){revision=data.revision;scenes=data.scenes;renderList();}
  function renderList(){const list=$('.dl-library-items');list.replaceChildren();for(const scene of scenes){const b=document.createElement('button');b.dataset.open=scene.id;b.classList.toggle('is-active',scene.id===active);const title=document.createElement('strong');title.textContent=scene.name;const date=document.createElement('small');date.textContent=scene.updated?new Date(scene.updated).toLocaleString('ru-RU'):'';b.append(title,date);list.append(b);}if(!scenes.length)list.textContent='Пока нет сохранённых вариантов.';$('.dl-library-list summary').textContent='Сохранённые варианты · '+scenes.length;$('[data-library=delete]').disabled=busy||!active;}
  function openScene(scene){applyScene(scene||baseline());active=scene?.id||null;name.value=scene?.name||nextName();saved=stamp();decision.hidden=true;pending=null;renderList();rememberLocation();changed();}
  function nextName(){let n=1;while(scenes.some(s=>s.name==='Вариант '+String(n).padStart(2,'0')))n++;return 'Вариант '+String(n).padStart(2,'0');}
  function ask(text,actions){decision.replaceChildren();const p=document.createElement('p');p.textContent=text;decision.append(p);for(const [label,action]of actions){const b=document.createElement('button');b.textContent=label;b.onclick=()=>run(action);decision.append(b);}decision.hidden=false;}
  async function guard(action){if(!dirty())return action();ask('В текущем варианте есть несохранённые изменения.',[['Сохранить и перейти',async()=>{if(await save())await action();}],['Перейти без сохранения',action],['Остаться',()=>{decision.hidden=true;}]]);}
  async function writeScene(scene){const next=[...scenes],index=next.findIndex(s=>s.id===scene.id);if(index<0)next.push(scene);else next[index]=scene;accept(await request('PUT',{revision,scenes:next}));openScene(scenes.find(s=>s.id===scene.id));message.textContent='Сохранено на сервере. Вариант доступен по ссылке проекта.';}
  function conflict(scene){pending=scene;ask('Другой участник уже изменил проект. Ваши правки не перезаписаны.',[['Сохранить моё отдельной копией',async()=>{const draft=pending;accept(await request('GET'));await writeScene({...draft,id:id(),name:(draft.name+' - копия').slice(0,64)});}],['Загрузить с сервера',async()=>{const currentId=active;accept(await request('GET'));openScene(scenes.find(s=>s.id===currentId)||null);}],['Остаться',()=>{decision.hidden=true;}] ]);}
  async function save(copy=false){const scene=normalize({...capture(name.value.trim()),id:copy||!active?id():active});if(copy)scene.name=scene.name.slice(0,55)+' - копия';try{await writeScene(scene);return true;}catch(e){if(e.code==='REVISION_CONFLICT'){conflict(scene);return false;}throw e;}}
  async function run(action){if(busy)return;setBusy(true);try{await action();}catch(e){message.textContent=e.message;}finally{setBusy(false);renderList();changed();}}
  name.addEventListener('input',changed);
  panel.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.parentElement===decision)return;
   if(b.dataset.open)return run(()=>guard(()=>openScene(scenes.find(s=>s.id===b.dataset.open))));
   const action=b.dataset.library;if(!action)return;
   run(async()=>{
    if(action==='save')await save();
    if(action==='copy')await save(true);
    if(action==='new')await guard(async()=>{openScene(null);await save();});
    if(action==='baseline')await guard(()=>openScene(null));
    if(action==='refresh')await refresh();
    if(action==='share'){const url=shareURL(),field=$('.dl-share-url');field.value=url;field.hidden=false;field.select();try{await navigator.clipboard.writeText(url);message.textContent='Ссылка скопирована. По ней друг сможет открывать и редактировать варианты проекта.';}catch{message.textContent='Скопируйте ссылку из поля выше. Она даёт доступ к редактированию проекта.';}}
    if(action==='delete'&&active){const toDelete=active;ask('Удалить вариант «'+name.value+'» с сервера?', [['Удалить',async()=>{try{accept(await request('PUT',{revision,scenes:scenes.filter(s=>s.id!==toDelete)}));openScene(scenes[0]||null);message.textContent='Вариант удалён.';}catch(e){if(e.code==='REVISION_CONFLICT')message.textContent='Проект изменился. Обновите список перед удалением.';else throw e;}}],['Отмена',()=>{decision.hidden=true;}] ]);}
    if(action==='export'){const scene=normalize({...capture(name.value.trim()),id:active||id()}),blob=new Blob([JSON.stringify(scene,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dream-lab-scene.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    if(action==='import')await guard(()=>$('.dl-library-file').click());
    if(action==='legacy')await migrate();
   });
  });
  $('.dl-library-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;await run(async()=>{if(file.size>524288)throw Error('Файл слишком большой.');const scene=normalize({...JSON.parse(await file.text()),id:id()});try{await writeScene(scene);}catch(error){if(error.code==='REVISION_CONFLICT')conflict(scene);else throw error;}});e.target.value='';};
  function legacy(){try{const raw=JSON.parse(localGet('dream-lab-scenes-v1')||'[]');if(!Array.isArray(raw))return [];return raw.flatMap(s=>{try{return [normalize(s)];}catch{return [];}});}catch{return [];}}
  async function migrate(){const next=[...scenes];for(const s of legacy()){const same=next.find(n=>n.id===s.id);if(same&&JSON.stringify(normalize(same))===JSON.stringify(s))continue;next.push(same?{...s,id:id(),name:(s.name+' - локальный').slice(0,64)}:s);}accept(await request('PUT',{revision,scenes:next}));localSet('dream-lab-moved:'+token,'1');$('[data-library=legacy]').hidden=true;message.textContent='Локальные варианты перенесены на сервер. Локальная копия сохранена.';}
  async function connect(){
   const hash=new URLSearchParams(location.hash.slice(1)),incoming=hash.get('project');token=incoming||localGet(lastProject)||'';
   try{let data;if(token){data=await request('GET');}else{data=await request('POST');token=data.token;}accept(data);ready=true;setBusy(false);openScene(scenes.find(s=>s.id===(hash.get('scene')||localGet('dream-lab-active:'+token)))||scenes[0]||null);$('[data-library=legacy]').hidden=!legacy().length||localGet('dream-lab-moved:'+token)==='1';root.querySelector('header small').textContent='Общий проект на сервере · передайте другу ссылку';}
   catch(e){setBusy(false);message.textContent=e.message;$('.dl-library-state').textContent='Сервер недоступен';ask('Не удалось открыть серверный проект.',[['Повторить подключение',connect],['Создать новый проект',async()=>{token='';const data=await request('POST');token=data.token;accept(data);ready=true;openScene(null);}]]);}
  }
  async function refresh(){const hadChanges=dirty(),selected=active;accept(await request('GET'));if(!hadChanges&&selected)openScene(scenes.find(s=>s.id===selected)||null);message.textContent=hadChanges?'Список обновлён. Несохранённые правки остались в редакторе.':'Список обновлён с сервера.';}
  addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
  setInterval(()=>{if(ready&&!busy&&decision.hidden&&!root.hidden&&!document.hidden)run(refresh);},15000);
  setBusy(true);return {changed,open(){if(ready)return run(refresh);if(!connecting){connecting=true;return connect().finally(()=>{connecting=false;});}}};
 }
 window.DreamLabLibrary={create};
})();
