(() => {
  'use strict';
  const root = document.documentElement;
  root.classList.add('fbot-loading');
  const base = new URL('.', document.currentScript.src);
  const overlay = document.createElement('section');
  overlay.id = 'fbot-loader'; overlay.setAttribute('role', 'status'); overlay.setAttribute('aria-label', 'Загрузка приложения');
  const style = document.createElement('style');
  style.textContent = `#fbot-loader{position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#171717;color:#f5f3ff;padding:24px;box-sizing:border-box}#fbot-loader video{width:min(280px,75vw);height:280px;object-fit:contain}#fbot-loader video,#fbot-loader>img{mask-image:radial-gradient(ellipse at center,#000 78%,transparent 100%);-webkit-mask-image:radial-gradient(ellipse at center,#000 78%,transparent 100%)}#fbot-loader[hidden]{display:none}.fbot-loading .mobile-screen,.fbot-loading .modal-overlay{visibility:hidden}img.fbot-image-loading{opacity:0}#fbot-loader .fbot-loader-mark{font:bold 32px system-ui;letter-spacing:4px}#fbot-loader .fbot-loader-bar{width:144px;height:3px;border-radius:99px;overflow:hidden;background:#ffffff20;margin-top:12px}#fbot-loader .fbot-loader-fill{height:100%;width:0;background:#eee6ff;border-radius:inherit;transition:width .28s ease}@media(prefers-reduced-motion:reduce){#fbot-loader .fbot-loader-fill{transition:none}}`;
  document.head.append(style);
  const mark = document.createElement('div'); mark.className = 'fbot-loader-mark'; mark.textContent = 'F BOT';
  const video = document.createElement('video'); video.muted = true; video.autoplay = true; video.playsInline = true; video.preload = 'auto'; video.setAttribute('aria-hidden','true'); video.setAttribute('muted','');
  const motion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  video.poster = new URL('media/loader-poster.jpg',base).href;
  const poster=document.createElement('img');poster.src=video.poster;poster.alt='Логотип F Bot';poster.style.cssText='width:min(280px,75vw);height:280px;object-fit:contain';poster.hidden=!motion;
  poster.onload=()=>{if(!poster.hidden)mark.hidden=true;};poster.onerror=()=>{poster.hidden=true;mark.hidden=false;};
  if (!motion) video.src = new URL('media/loader-intro.mp4',base).href;
  else video.hidden = true;
  const bar = document.createElement('div'); bar.className = 'fbot-loader-bar';
  bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','Загрузка приложения');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');
  const fill=document.createElement('div');fill.className='fbot-loader-fill';bar.append(fill);
  overlay.append(mark,video,poster,bar); root.append(overlay);
  overlay.style.opacity='0';setTimeout(()=>{if(boot)overlay.style.opacity='1';},120);
  video.addEventListener('playing',()=>{mark.hidden=true;poster.hidden=true;});
  video.addEventListener('error',()=>{video.hidden=true;poster.hidden=false;mark.hidden=poster.complete&&poster.naturalWidth>0;});
  video.addEventListener('ended',()=>{video.src=new URL('media/loader-loop.mp4',base).href;video.loop=true;video.play().catch(()=>{video.hidden=true;mark.hidden=false;});},{once:true});
  let boot = true, domReady = false, pending = 0, failure = false, timer, totalReads=0, finishedReads=0, progress=0;
  const images = new Map();
  const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
  function updateProgress(complete=false){const list=[...images.values()];const amount=(domReady?25:5)+(totalReads?30*finishedReads/totalReads:0)+(list.length?35*list.filter(item=>!item.pending).length/list.length:0);progress=complete?100:Math.max(progress,Math.min(90,Math.round(amount)));fill.style.width=progress+'%';bar.setAttribute('aria-valuenow',String(progress));}
  function changed() {
    if(!boot)return;
    updateProgress();
    clearTimeout(timer);
    timer=setTimeout(async()=>{
      if(!domReady||pending||failure||[...images.values()].some(state=>state.pending))return;
      await document.fonts?.ready;
      if(pending||failure||[...images.values()].some(state=>state.pending))return;
      updateProgress(true);boot=false;observer.disconnect();root.classList.remove('fbot-loading');overlay.hidden=true;video.pause();video.removeAttribute('src');video.load();
      window.dispatchEvent(new Event('fbot-ready'));
    },80);
  }
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, options={}) => {
    const url=new URL(input instanceof Request?input.url:String(input),location.href);
    const method=String(options.method||(input instanceof Request?input.method:'GET')).toUpperCase();
    const tracked=boot&&method==='GET'&&url.origin===location.origin&&url.pathname.startsWith('/api/')&&!/^\/api\/(?:online|health)/.test(url.pathname);
    const optional=url.pathname.startsWith('/api/admin/check/');
    if(!tracked)return originalFetch(input,options);
    pending++;totalReads++;changed();
    try {
      for(let attempt=0;;attempt++){
        const controller=new AbortController(), caller=options.signal||(input instanceof Request?input.signal:null);
        const abort=()=>controller.abort(); caller?.addEventListener('abort',abort,{once:true});if(caller?.aborted)abort();
        const timeout=setTimeout(abort,15000);
        try {
          const response=await originalFetch(input,{...options,signal:controller.signal});
          // Wait for the body too: headers can arrive long before the data.
          await response.clone().arrayBuffer();
          if((response.status>=500||response.status===429)&&(!optional||attempt<2)){const delay=Number(response.headers.get('Retry-After'))*1000;await sleep(Math.min(60000,Math.max(Math.min(8000,500*(attempt+1)),Number.isFinite(delay)?delay:0)));continue;}
          return response;
        }catch(error){if(caller?.aborted||(optional&&attempt>=2))throw error;await sleep(Math.min(8000,500*(attempt+1)));}
        finally{clearTimeout(timeout);caller?.removeEventListener('abort',abort);}
      }
    }finally{pending--;finishedReads++;changed();}
  };
  function watch(img){
    if(!img.getAttribute('src')||img.closest('#fbot-loader'))return;
    let state=images.get(img);
    if(state&&img.src===state.current)return;
    state={source:img.src,current:img.src,attempts:0,pending:true};images.set(img,state);img.classList.add('fbot-image-loading');
    if(img.complete){if(img.naturalWidth)decoded(img,state);else retryImage(img,state);}
    changed();
  }
  async function decoded(img,state){if(state.retryScheduled||state.current!==img.src)return;try{await img.decode?.();}catch{if(!img.naturalWidth)return retryImage(img,state);}if(images.get(img)!==state)return;state.pending=false;img.classList.remove('fbot-image-loading');changed();}
  function retryImage(img,state){
    if(images.get(img)!==state||state.retryScheduled)return;
    state.pending=true;state.attempts++;
    state.retryScheduled=true;
    setTimeout(()=>{state.retryScheduled=false;if(!img.isConnected){state.pending=false;changed();return;}const url=new URL(state.source);if(url.origin===location.origin&&['http:','https:'].includes(url.protocol))url.searchParams.set('_fbot_retry',String(state.attempts));state.current=url.href;img.src=state.current;},Math.min(8000,500*state.attempts));
  }
  document.addEventListener('load',event=>{if(event.target instanceof HTMLImageElement){const img=event.target;watch(img);const state=images.get(img);if(state)decoded(img,state);}},true);
  document.addEventListener('error',event=>{
    if(event.target instanceof HTMLImageElement){const img=event.target;const previous=images.get(img);if(!previous||previous.current!==img.src){watch(img);return;}retryImage(img,previous);}
    else if(boot&&(event.target instanceof HTMLLinkElement||event.target instanceof HTMLScriptElement)){const src=event.target.src||event.target.href;if(src&&new URL(src).origin===location.origin)recoverAsset(src);}
  },true);
  function scan(){document.querySelectorAll('img[src]').forEach(watch);for(const [img,state] of images)if(!img.isConnected){state.pending=false;images.delete(img);}changed();}
  const observer=new MutationObserver(scan);observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset']});
  // Continue watching later image lists after the initial gate has closed.
  const laterObserver=new MutationObserver(()=>{if(!boot)scan();});laterObserver.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset']});
  const failedAssets=new Set();let reloading=false;
  async function recoverAsset(src){failure=true;if(failedAssets.has(src))return;failedAssets.add(src);while(boot&&!reloading){try{const response=await originalFetch(src,{cache:'reload',signal:AbortSignal.timeout(15000)});await response.arrayBuffer();if(response.ok){reloading=true;location.reload();return;}}catch{}await sleep(5000);}}
  window.addEventListener('online',()=>{for(const [img,state] of images)if(state.pending)retryImage(img,state);});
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
  window.addEventListener('pageshow',event=>{if(event.persisted&&!boot){root.classList.remove('fbot-loading');overlay.hidden=true;}});
  changed();
})();
