(() => {
  'use strict';
  const palette = {1:'#ffcf17', 2:'#0865ec', 5:'#9a20cf', 10:'#00ba58', 20:'#ff7b13', 40:'#ed244b', m2:'#cbd0d7', m7:'#ffd34c'};
  // Physical slots reference stable server sector IDs; existing round results stay valid.
  const order=[0,1,10,36,23,5,37,2,8,9,7,12,11,13,14,15,16,17,18,19,20,21,22,4,24,25,26,27,28,29,30,31,32,33,34,35,53,6,38,39,40,41,42,43,44,45,46,47,48,50,49,51,52,3];
  const mappedAngle=angle=>{const index=((Math.round(-Number(angle)/(360/54))%54)+54)%54;return (360-order.indexOf(index)*360/54)%360;};
  function angles(state){const from=mappedAngle(state.fromAngle),target=mappedAngle(state.toAngle);return {from,to:from+1800+(target-from+360)%360};}
  const point = (angle, radius) => {
    const a = angle * Math.PI / 180;
    return [500 + radius * Math.sin(a), 500 - radius * Math.cos(a)];
  };
  const pair = p => p.map(n => n.toFixed(3)).join(' ');
  function mount(wheel, sectors) {
    if (!Array.isArray(sectors) || sectors.length !== 54 || sectors.some(v => !Object.hasOwn(palette, v))) throw Error('Invalid wheel sectors');
    const signature = JSON.stringify(sectors);
    if (wheel.dataset.sectors === signature) return;
    wheel.dataset.sectors = signature;
    const step = 360 / sectors.length;
    const cells = order.map((index, slot) => {
      const value=sectors[index];
      const angle = slot * step, a = point(angle-step/2, 450), b = point(angle+step/2, 450);
      const label = String(value).replace('m','')+'x', bonus = typeof value === 'string';
      const ink=value==='m2'?'#f0f3ff':'#ffe19a';
      const caption=bonus
        ? `<g transform="rotate(${angle} 500 500)"><path class="dc-bonus-band" d="M478 67 Q500 63 522 67 L508 350 L492 350 Z" fill="#161323" stroke="${ink}" stroke-width="1.5"/><text x="500" y="102" text-anchor="middle" fill="${ink}" font-family="Arial,sans-serif" font-size="27" font-weight="800">${label}</text><text class="dc-bonus-label" transform="translate(500 121) rotate(90)" dominant-baseline="central" textLength="224" lengthAdjust="spacingAndGlyphs" fill="${ink}" font-family="Arial,sans-serif" font-weight="800" font-size="18">MULTIPLIER</text></g>`
        : `<g transform="rotate(${angle} 500 500)"><rect x="480" y="78" width="40" height="65" rx="20" fill="#101015" stroke="#ffffff33" stroke-width="1.5"/><text x="500" y="116" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-weight="800" font-size="${Number(value)>=20?23:27}">${label}</text></g>`;
      return `<g class="dc-cell" data-index="${index}" data-value="${value}" data-angle="${angle}"><title>Сектор ${index+1}: ${bonus?'множитель ':''}${label}</title><path d="M500 500 L${pair(a)} A450 450 0 0 1 ${pair(b)} Z" fill="${bonus?`url(#dc-sector-${value})`:palette[value]}" stroke="${bonus?(value==='m2'?'#fffaff':'#fff1a3'):'#d7a140'}" stroke-width="${bonus?3.5:1.5}"/>${caption}</g>`;
    }).join('');
    wheel.querySelector('.dc-disc').innerHTML = `<svg viewBox="0 0 1000 1000" aria-label="54 сектора Dream Catcher" role="img"><defs><linearGradient id="dc-sector-m2" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffffff"/><stop offset=".35" stop-color="#b9c3d6"/><stop offset=".55" stop-color="#f9fcff"/><stop offset="1" stop-color="#8792ab"/></linearGradient><linearGradient id="dc-sector-m7" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff5a8"/><stop offset=".35" stop-color="#ffc21d"/><stop offset=".6" stop-color="#fff2a1"/><stop offset="1" stop-color="#dc8813"/></linearGradient></defs><circle cx="500" cy="500" r="454" fill="#21101a"/>${cells}</svg>`;
    const bulbs=Array.from({length:54},(_,i)=>{const p=point(i*step,474);return `<circle cx="${p[0]}" cy="${p[1]}" r="7" fill="url(#dc-gold)" stroke="#79430d" stroke-width="2"/>`;}).join('');
    wheel.querySelector('.dc-rim').innerHTML=`<defs><linearGradient id="dc-gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff5b7"/><stop offset=".22" stop-color="#ffc638"/><stop offset=".5" stop-color="#8d4908"/><stop offset=".7" stop-color="#ffde6e"/><stop offset="1" stop-color="#e79910"/></linearGradient></defs><circle cx="500" cy="500" r="474" fill="none" stroke="#412009" stroke-width="48"/><circle cx="500" cy="500" r="474" fill="none" stroke="url(#dc-gold)" stroke-width="43"/><circle cx="500" cy="500" r="495" fill="none" stroke="#ffe89a" stroke-width="3"/><circle cx="500" cy="500" r="452" fill="none" stroke="#ffe399" stroke-width="5"/>${bulbs}`;
  }
  window.DreamWheel = {mount, angles};
})();
