(() => {
  'use strict';
  const root = document.documentElement;
  root.classList.add('fbot-loading');
  const base = new URL('.', document.currentScript.src);
  const overlay = document.createElement('section');
  overlay.id = 'fbot-loader'; overlay.setAttribute('role', 'status'); overlay.setAttribute('aria-live', 'polite');
  const style = document.createElement('style');
  style.textContent = `#fbot-loader{position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#171717;color:#f5f3ff;font:15px system-ui;text-align:center;padding:24px;box-sizing:border-box}#fbot-loader video{width:min(280px,75vw);height:280px;object-fit:contain}#fbot-loader p{max-width:320px;line-height:1.5}#fbot-loader button{font:inherit;padding:12px 20px;border:1px solid #dccdff;border-radius:12px;background:#2d1b54;color:white;cursor:pointer}#fbot-loader[hidden]{display:none}.fbot-loading .mobile-screen,.fbot-loading .modal-overlay{visibility:hidden}img.fbot-image-failed{cursor:pointer;object-fit:contain;background:#271946}#fbot-loader .fbot-loader-mark{font:bold 32px system-ui;letter-spacing:4px}#fbot-loader .fbot-loader-bar{width:90px;height:3px;background:#dbc5ff;animation:fbot-pulse 1s ease-in-out infinite alternate}@keyframes fbot-pulse{to{opacity:.25;transform:scaleX(.4)}}@media(prefers-reduced-motion:reduce){#fbot-loader .fbot-loader-bar{animation:none}}`;
  document.head.append(style);
  const mark = document.createElement('div'); mark.className = 'fbot-loader-mark'; mark.textContent = 'F BOT';
  const video = document.createElement('video'); video.muted = true; video.autoplay = true; video.playsInline = true; video.preload = 'auto'; video.setAttribute('aria-hidden','true'); video.setAttribute('muted','');
  const motion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  video.poster = new URL('media/loader-poster.jpg',base).href;
  const poster=document.createElement('img');poster.src=video.poster;poster.alt='Логотип F Bot';poster.style.cssText='width:min(280px,75vw);height:280px;object-fit:contain';poster.hidden=!motion;
  poster.onload=()=>{if(!poster.hidden)mark.hidden=true;};poster.onerror=()=>{poster.hidden=true;mark.hidden=false;};
  if (!motion) video.src = new URL('media/loader-intro.mp4',base).href;
  else video.hidden = true;
  const message = document.createElement('p'); message.textContent = 'Загружаем приложение…';
  const bar = document.createElement('div'); bar.className = 'fbot-loader-bar';
  const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Повторить загрузку'; retry.hidden = true;
  const continueButton = document.createElement('button'); continueButton.type='button'; continueButton.textContent='Открыть с заглушками';continueButton.hidden=true;
  retry.onclick = () => location.reload();
  overlay.append(mark,video,poster,bar,message,retry,continueButton); root.append(overlay);
  video.addEventListener('playing',()=>{mark.hidden=true;poster.hidden=true;});
  video.addEventListener('error',()=>{video.hidden=true;poster.hidden=false;mark.hidden=poster.complete&&poster.naturalWidth>0;});
  video.addEventListener('ended',()=>{video.src=new URL('media/loader-loop.mp4',base).href;video.loop=true;video.play().catch(()=>{video.hidden=true;mark.hidden=false;});},{once:true});
  let boot = true, domReady = false, pending = 0, failure = false, timer;
  let dataFailure=false;
  const images = new Map();
  const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
  function failed(imageOnly=false) {failure=true;if(!imageOnly)dataFailure=true;message.textContent=imageOnly&&!dataFailure?'Не все изображения загрузились. Повторите загрузку или откройте экран с заглушками.':'Не удалось загрузить всё приложение. Проверьте соединение и повторите загрузку.';retry.hidden=false;continueButton.hidden=dataFailure;bar.hidden=true;}
  continueButton.onclick=()=>{failure=false;continueButton.hidden=true;retry.hidden=true;message.textContent='Подготавливаем экран…';changed();};
  function changed() {
    if(!boot)return;
    clearTimeout(timer);
    timer=setTimeout(async()=>{
      if(!domReady||pending||failure||[...images.values()].some(state=>state.pending))return;
      await document.fonts?.ready;
      if(pending||failure||[...images.values()].some(state=>state.pending))return;
      boot=false;clearTimeout(deadline);observer.disconnect();root.classList.remove('fbot-loading');overlay.hidden=true;video.pause();video.removeAttribute('src');video.load();
      window.dispatchEvent(new Event('fbot-ready'));
    },350);
  }
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, options={}) => {
    const url=new URL(input instanceof Request?input.url:String(input),location.href);
    const method=String(options.method||(input instanceof Request?input.method:'GET')).toUpperCase();
    const tracked=boot&&method==='GET'&&url.origin===location.origin&&url.pathname.startsWith('/api/')&&!/^\/api\/(?:online|health)/.test(url.pathname);
    const optional=url.pathname.startsWith('/api/admin/check/');
    if(!tracked)return originalFetch(input,options);
    pending++;changed();
    try {
      for(let attempt=0;attempt<3;attempt++){
        const controller=new AbortController(), caller=options.signal||(input instanceof Request?input.signal:null);
        const abort=()=>controller.abort(); caller?.addEventListener('abort',abort,{once:true});if(caller?.aborted)abort();
        const timeout=setTimeout(abort,15000);
        try {
          const response=await originalFetch(input,{...options,signal:controller.signal});
          // Wait for the body too: headers can arrive long before the data.
          await response.clone().arrayBuffer();
          if(response.status>=500&&attempt<2){await sleep(500*(attempt+1));continue;}
          if(response.status>=500&&!optional)failed();
          return response;
        }catch(error){if(caller?.aborted||attempt===2){if(!optional)failed();throw error;}await sleep(500*(attempt+1));}
        finally{clearTimeout(timeout);caller?.removeEventListener('abort',abort);}
      }
    }finally{pending--;changed();}
  };
  function watch(img){
    if(!img.getAttribute('src')||img.closest('#fbot-loader'))return;
    let state=images.get(img);
    if(state?.placeholder&&img.src.startsWith('data:'))return;
    if(state&&img.src===state.current)return;
    state={source:img.src,current:img.src,attempts:0,pending:true,placeholder:false};images.set(img,state);
    if(img.complete){if(img.naturalWidth)decoded(img,state);else retryImage(img,state);}
    changed();
  }
  async function decoded(img,state){if(state.retryScheduled||state.current!==img.src)return;try{await img.decode?.();}catch{if(!img.naturalWidth)return retryImage(img,state);}if(images.get(img)!==state)return;state.pending=false;img.classList.remove('fbot-image-failed');if(boot&&!dataFailure&&[...images.values()].every(item=>!item.placeholder)){failure=false;retry.hidden=true;continueButton.hidden=true;bar.hidden=false;message.textContent='Подготавливаем экран…';}changed();}
  function retryImage(img,state){
    if(images.get(img)!==state||state.retryScheduled)return;
    if(state.attempts>=3){state.pending=false;if(boot)failed(true);state.placeholder=true;img.classList.add('fbot-image-failed');img.title='Изображение не загрузилось. Нажмите, чтобы повторить.';img.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="#271946"/><text x="80" y="55" text-anchor="middle" fill="#dccdff" font-size="28">↻</text></svg>');return;}
    state.pending=true;state.attempts++;
    state.retryScheduled=true;
    setTimeout(()=>{state.retryScheduled=false;if(!img.isConnected){state.pending=false;changed();return;}const url=new URL(state.source);if(!['http:','https:'].includes(url.protocol)){state.attempts=3;return retryImage(img,state);}url.searchParams.set('_fbot_retry',String(state.attempts));state.current=url.href;img.src=state.current;},500*state.attempts);
  }
  document.addEventListener('load',event=>{if(event.target instanceof HTMLImageElement){const img=event.target;watch(img);const state=images.get(img);if(state&&!state.placeholder)decoded(img,state);}},true);
  document.addEventListener('error',event=>{
    if(event.target instanceof HTMLImageElement){const img=event.target;const previous=images.get(img);if(!previous||previous.current!==img.src){watch(img);return;}retryImage(img,previous);}
    else if(boot&&(event.target instanceof HTMLLinkElement||event.target instanceof HTMLScriptElement)){const src=event.target.src||event.target.href;if(src&&new URL(src).origin===location.origin)failed();}
  },true);
  function scan(){document.querySelectorAll('img[src]').forEach(watch);for(const [img,state] of images)if(!img.isConnected){state.pending=false;images.delete(img);}changed();}
  const observer=new MutationObserver(scan);observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset']});
  // Continue watching later image lists after the initial gate has closed.
  const laterObserver=new MutationObserver(()=>{if(!boot)scan();});laterObserver.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset']});
  function retryFailed(){for(const [img,state] of images)if(state.placeholder){state.placeholder=false;state.attempts=0;retryImage(img,state);}}
  document.addEventListener('click',event=>{if(event.target instanceof HTMLImageElement&&event.target.classList.contains('fbot-image-failed')){event.preventDefault();event.stopPropagation();const state=images.get(event.target);state.placeholder=false;state.attempts=0;retryImage(event.target,state);}},true);
  window.addEventListener('online',retryFailed);
  document.addEventListener('DOMContentLoaded',()=>{
    const backgrounds=new Set();
    for(const element of document.querySelectorAll('.mobile-screen,.mobile-screen *')){
      for(const pseudo of [null,'::before','::after']){
        const background=getComputedStyle(element,pseudo).backgroundImage;
        for(const match of background.matchAll(/url\(["']?([^"')]+)["']?\)/g))backgrounds.add(match[1]);
      }
    }
    for(const src of backgrounds){const image=new Image();image.hidden=true;image.src=src;root.append(image);}
    domReady=true;scan();
  },{once:true});
  const deadline=setTimeout(()=>{if(boot){message.textContent='Загрузка занимает больше времени. Можно подождать или повторить попытку.';retry.hidden=false;}},20000);
  window.addEventListener('pageshow',event=>{if(event.persisted&&!boot){root.classList.remove('fbot-loading');overlay.hidden=true;}});
})();
