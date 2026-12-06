(() => {
 'use strict';
 function create(root,back,retry){
  const layer=document.createElement('section');layer.className='dc-entry-loader';layer.hidden=true;layer.setAttribute('role','status');layer.setAttribute('aria-label','Загрузка Dream Catcher');
  layer.innerHTML='<video muted loop playsinline preload="auto" poster="../../img/dream-fallback.png?v=20261206-entry28" aria-hidden="true" src="../../media/loader-loop.mp4"></video><div class="dc-entry-progress" role="progressbar" aria-label="Загрузка режима" aria-valuemin="0" aria-valuemax="100"><i></i></div><div class="dc-entry-error" hidden><p>Не удалось загрузить раунд. Проверьте соединение.</p><button type="button" class="dc-entry-retry">Повторить</button><button type="button" class="dc-entry-back">Назад</button></div>';
  root.append(layer);const video=layer.querySelector('video'),bar=layer.querySelector('.dc-entry-progress'),error=layer.querySelector('.dc-entry-error');
  layer.querySelector('.dc-entry-back').onclick=back;layer.querySelector('.dc-entry-retry').onclick=retry;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const progress=n=>{bar.setAttribute('aria-valuenow',String(n));bar.firstElementChild.style.width=n+'%';};
  return {
   start(){root.classList.add('dc-is-loading');layer.hidden=false;video.muted=true;video.hidden=bar.hidden=false;error.hidden=true;progress(15);if(!motion.matches)video.play()?.catch(()=>{});},
   progress,
   hide(){progress(100);layer.hidden=true;root.classList.remove('dc-is-loading');video.pause();},
   fail(){if(layer.hidden)return;video.pause();video.hidden=bar.hidden=true;error.hidden=false;},
  };
 }
 window.DreamEntry={create};
})();
