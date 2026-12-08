(() => {
  'use strict';
  const ns='http://www.w3.org/2000/svg';
  const holdMs=4000,fadeMs=220;

  function create(stage,wheelView,{onBonusEnter=()=>{},onBonusExit=()=>{}}={}){
    const wheel=stage.querySelector('.dc-wheel');
    const shade=document.createElement('div');
    shade.className='dc-result-shade';
    shade.setAttribute('aria-hidden','true');
    shade.hidden=true;
    wheel.append(shade);

    const svg=document.createElementNS(ns,'svg');
    svg.classList.add('dc-sector-result');
    svg.setAttribute('viewBox','0 0 300 132');
    svg.setAttribute('role','img');
    svg.setAttribute('hidden','');
    svg.innerHTML=`<defs>
      <linearGradient id="dc-face-left" x2="0" y2="1"><stop style="stop-color:color-mix(in srgb,var(--result-left-color) 55%,#111327)"/><stop offset="1" style="stop-color:color-mix(in srgb,var(--result-left-color) 35%,#080b17)"/></linearGradient>
      <linearGradient id="dc-face-right" x2="0" y2="1"><stop style="stop-color:color-mix(in srgb,var(--result-right-color) 55%,#111327)"/><stop offset="1" style="stop-color:color-mix(in srgb,var(--result-right-color) 35%,#080b17)"/></linearGradient>
      <linearGradient id="dc-face-center" x2="0" y2="1"><stop style="stop-color:color-mix(in srgb,var(--result-center-color) 80%,#fff)"/><stop offset=".25" style="stop-color:var(--result-center-color)"/><stop offset="1" style="stop-color:color-mix(in srgb,var(--result-center-color) 80%,#31043d)"/></linearGradient>
      <filter id="dc-result-soft" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="4"/></filter>
    </defs><g class="dc-result-glow" aria-hidden="true"><ellipse cx="150" cy="122" rx="142" ry="4" fill="#ffbb35" opacity=".8" filter="url(#dc-result-soft)"/><ellipse cx="150" cy="119" rx="44" ry="7" style="fill:var(--result-center-color)" opacity=".85" filter="url(#dc-result-soft)"/></g><g class="dc-result-side" data-position="left">
      <path d="M31 122 L2 48 Q40 26 88 30 L106 122 Z"/>
      <text x="57" y="94"></text><text class="dc-result-mult-label" x="57" y="112"></text>
    </g><g class="dc-result-side" data-position="right">
      <path d="M269 122 L298 48 Q260 26 212 30 L194 122 Z"/>
      <text x="243" y="94"></text><text class="dc-result-mult-label" x="243" y="112"></text>
    </g><g class="dc-result-center" data-position="center">
      <path d="M91 11 Q150 -4 209 11 Q216 12 214 20 L197 122 L103 122 L86 20 Q84 12 91 11 Z"/>
      <text x="150" y="90"></text><text class="dc-result-mult-label" x="150" y="112"></text>
    </g><path class="dc-result-baseline" d="M31 122H269"/>`;
    stage.append(svg);
    const banner=document.createElement('div');banner.className='dc-bonus-banner';banner.hidden=true;banner.setAttribute('role','status');
    banner.innerHTML='<b class="dc-bonus-value"></b><div class="dc-bonus-caption"><svg viewBox="0 0 310 80" aria-hidden="true"><text x="0" y="66" textLength="310" lengthAdjust="spacingAndGlyphs">MULTIPLIER</text></svg><span>МНОЖИТЕЛЬ АКТИВИРОВАН</span></div>';
    stage.append(banner);
    let lastKey='',holdTimer=0,fadeTimer=0,exitTimer=0;

    function clear(){
      clearTimeout(holdTimer);
      clearTimeout(fadeTimer);
      clearTimeout(exitTimer);
      banner.hidden=true;banner.classList.remove('is-visible');
      svg.classList.remove('is-visible');
      shade.classList.remove('is-visible');
      svg.setAttribute('hidden','');
      shade.hidden=true;
    }

    function show({sectors,sectorIndex,key,duration=holdMs,silent=false}){
      if(!key||key===lastKey||duration<=0)return false;
      const slots=wheelView.layout(sectors);
      const index=slots.findIndex(slot=>slot.index===sectorIndex);
      if(index<0)return false;
      const left=slots[(index+slots.length-1)%slots.length];
      const center=slots[index];
      const right=slots[(index+1)%slots.length];
      clear();
      lastKey=key;
      for(const [position,slot]of Object.entries({left,center,right})){
        const group=svg.querySelector('[data-position="'+position+'"]');
        const bonus=typeof slot.value==='string';
        const label=String(slot.value).replace('m','')+'x';
        group.dataset.index=String(slot.index);
        group.dataset.value=String(slot.value);
        group.style.setProperty('--result-color',wheelView.color(slot.value,stage.closest('#dream')?.dataset.theme));
        svg.style.setProperty('--result-'+position+'-color',position==='center'&&slot.value===5?'#a500c6':wheelView.color(slot.value,stage.closest('#dream')?.dataset.theme));
        group.querySelector('text').textContent=label;
        group.querySelector('.dc-result-mult-label').textContent=bonus?'MULT':'';
      }
      svg.setAttribute('aria-label','Выпало '+(typeof center.value==='string'?'множитель ':'')+String(center.value).replace('m','')+'x');
      svg.dataset.key=key;
      const special=typeof center.value==='string';
      if(special){
        const time=Math.min(duration,2600),value=center.value==='m7'?7:2;
        banner.dataset.value=center.value;banner.dataset.key=key;banner.style.setProperty('--bonus-duration',time+'ms');
        banner.querySelector('.dc-bonus-value').textContent=value+'x';
        banner.setAttribute('aria-label','Множитель '+value+'x активирован');
        banner.hidden=false;banner.classList.add('is-visible');
        if(!silent&&!document.hidden)onBonusEnter(value);
        exitTimer=setTimeout(()=>{if(!silent&&!document.hidden&&!banner.hidden)onBonusExit(value);},time*.76);
        duration=time;
      }else svg.removeAttribute('hidden');
      shade.hidden=false;
      svg.classList.add('is-visible');
      shade.classList.add('is-visible');
      holdTimer=setTimeout(()=>{
        svg.classList.remove('is-visible');
        shade.classList.remove('is-visible');
        fadeTimer=setTimeout(clear,fadeMs);
      },Math.min(duration,holdMs));
      return true;
    }

    return {show,clear};
  }
  window.DreamSectorResult={create};
})();
