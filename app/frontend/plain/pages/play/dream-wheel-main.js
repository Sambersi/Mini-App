(() => {
  'use strict';
  const palette = {1:'#ffcf17', 2:'#0865ec', 5:'#9a20cf', 10:'#00ba58', 20:'#ff7b13', 40:'#ed244b', m2:'#cbd0d7', m7:'#ffd34c'};
  const mattePalette={1:'#E8B305',2:'#0A4D9C',5:'#741F76',10:'#207A44',20:'#DF7310',40:'#C82A43',m2:'#C3C4C7',m7:'#CD9E46'};
  function materialColor(hex,amount){
    const rgb=hex.slice(1).match(/../g).map(value=>parseInt(value,16));
    return '#'+rgb.map(value=>Math.round(amount>0?value+(255-value)*amount:value*(1+amount)).toString(16).padStart(2,'0')).join('');
  }
  // Physical slots reference stable server sector IDs; existing round results stay valid.
  const order=[7,1,0,2,8,9,13,10,12,3,11,15,14,4,16,19,18,22,21,20,23,25,17,24,26,27,28,6,29,35,32,5,33,34,36,37,30,39,38,41,40,42,43,48,46,45,31,47,49,50,44,51,52,53];
  const sectorRadius=432,frameRadius=441,frameWidth=18;
  let mountedSectors=null;
  function layout(sectors){
    const bonusWidth=(360/54)*1.3;
    const bonusCount=sectors.filter(value=>typeof value==='string').length;
    const regularWidth=(360-bonusCount*bonusWidth)/(sectors.length-bonusCount);
    const widths=order.map(index=>typeof sectors[index]==='string'?bonusWidth:regularWidth);
    let edge=-widths[0]/2;
    return order.map((index,slot)=>{const start=edge,width=widths[slot];edge+=width;return {index,value:sectors[index],start,end:edge,angle:start+width/2,width};});
  }
  function visualSeed(s){let h=2166136261;for(const c of String(s.roundId)+':'+String(s.spinId))h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;return h;}
  function angles(s,sectors=mountedSectors){
    const cells=layout(sectors),mapped=angle=>{const index=((Math.round(-Number(angle)/(360/54))%54)+54)%54;return (360-cells.find(c=>c.index===index).angle)%360;};
    const from=mapped(s.fromAngle),target=mapped(s.toAngle),seed=visualSeed(s);
    return {from,to:from+(3+seed%2)*360+(target-from+360)%360,slowDegrees:150+(seed>>>8)%61};
  }
  // 1.2 seconds accelerating, 1.8 seconds easing into a five-second slow finish.
  function position(seconds,distance,slowDegrees){
    const low=slowDegrees/2.5;
    const peak=(distance-3.4*low)/1.5;
    const t=Math.max(0,Math.min(8,seconds));
    if(t<=1.2){
      return peak/2*(t-1.2/Math.PI*Math.sin(Math.PI*t/1.2));
    }
    if(t<=3){
      const u=t-1.2;
      return .6*peak+low*u+(peak-low)/2*(u+1.8/Math.PI*Math.sin(Math.PI*u/1.8));
    }
    const u=t-3;
    return 1.5*peak+.9*low+low/2*(u+5/Math.PI*Math.sin(Math.PI*u/5));
  }
  function motion(s){
    const a=angles(s);
    const keyframes=Array.from({length:481},(_,i)=>({
      offset:i/480,
      transform:'rotate('+(a.from+position(i/60,a.to-a.from,a.slowDegrees))+'deg)',
    }));
    return {duration:8000,easing:'linear',keyframes};
  }
  const point = (angle, radius) => {
    const a = angle * Math.PI / 180;
    return [500 + radius * Math.sin(a), 500 - radius * Math.cos(a)];
  };
  const pair = p => p.map(n => n.toFixed(3)).join(' ');
  function bonusWord(length,scale,end,ink){
    const ctx=document.createElement('canvas').getContext('2d');if(ctx)ctx.font='800 100px Arial';
    const chars=[...'MULTIPLIER'],metrics=chars.map(c=>ctx?.measureText(c)),widths=metrics.map(m=>m?.width||60),sum=widths.reduce((a,b)=>a+b,0);let offset=0;
    const letters=chars.map((char,i)=>{const span=length*widths[i]/sum,pos=116+offset+span,band=(44-24*(pos-67)/(end+6-67))*scale,height=Math.max(8,band-4),ascent=metrics[i]?.actualBoundingBoxAscent||73,descent=metrics[i]?.actualBoundingBoxDescent||0,sy=height/(ascent+descent);const text=`<text x="0" y="${(ascent-descent)/2}" transform="translate(${offset} 0) scale(1 ${sy})" textLength="${span-1.5}" lengthAdjust="spacingAndGlyphs" font-size="100">${char}</text>`;offset+=span;return text;}).join('');
    return `<g class="dc-bonus-label" data-length="${length}" transform="translate(500 116) rotate(90)" fill="${ink}" font-family="Arial,sans-serif" font-weight="800">${letters}</g>`;
  }
  function mount(wheel, sectors) {
    if (!Array.isArray(sectors) || sectors.length !== 54 || sectors.some(v => !Object.hasOwn(palette, v))) throw Error('Invalid wheel sectors');
    const theme=wheel.closest?.('#dream')?.dataset.theme;
    const signature = (theme==='matte'?'matte:':'')+JSON.stringify(sectors);mountedSectors=sectors;
    if (wheel.dataset.sectors === signature) return;
    wheel.dataset.sectors = signature;
    const slots=layout(sectors);
    const diameter=wheel.getBoundingClientRect().width||1000,hub=wheel.querySelector('.dc-hub');
    const hubDiameter=hub?.getBoundingClientRect().width||diameter*.34;
    const labelEnd=Math.floor(500-hubDiameter/diameter*500-14),bonusLength=Math.max(80,labelEnd-116);
    const cells = slots.map(({index,value,angle,start,end,width}) => {
      const a = point(start, sectorRadius), b = point(end, sectorRadius),scale=width/(360/54),labelWidth=(Number(value)>=10?44:40)*scale;
      const label = String(value).replace('m','')+'x', bonus = typeof value === 'string';
      const ink=value==='m2'?'#f0f3ff':'#ffe19a';
      const caption=bonus
        ? `<g transform="rotate(${angle} 500 500)"><path class="dc-bonus-band" d="M${500-22*scale} 67 Q500 63 ${500+22*scale} 67 L${500+10*scale} ${labelEnd+6} L${500-10*scale} ${labelEnd+6} Z" fill="#161323" stroke="${ink}" stroke-width="1.5"/><text x="500" y="102" text-anchor="middle" fill="${ink}" font-family="Arial,sans-serif" font-size="${27*scale}" font-weight="800">${label}</text>${bonusWord(bonusLength,scale,labelEnd,ink)}</g>`
        : `<g transform="rotate(${angle} 500 500)"><rect class="dc-matte-pill-shadow" x="${500-labelWidth/2}" y="81" width="${labelWidth}" height="65" rx="${labelWidth/2}"/><rect x="${500-labelWidth/2}" y="78" width="${labelWidth}" height="65" rx="${labelWidth/2}" fill="#101015" stroke="#ffffff33" stroke-width="1.5"/><text x="500" y="116" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-weight="800" font-size="${value===1?27*scale:Number(value)>=10?19:27}">${label}</text></g>`;
      return `<g class="dc-cell" data-index="${index}" data-value="${value}" data-angle="${angle}" data-width="${width}"><title>Сектор ${index+1}: ${bonus?'множитель ':''}${label}</title><path d="M500 500 L${pair(a)} A${sectorRadius} ${sectorRadius} 0 0 1 ${pair(b)} Z" fill="${bonus?`url(#dc-sector-${value})`:palette[value]}" stroke="${bonus?(value==='m2'?'#cdc8ce':'#d5c493'):'#a18b6e'}" stroke-width="${bonus?3.5:1.5}"/>${caption}</g>`;
    }).join('');
    wheel.querySelector('.dc-disc').innerHTML = `<svg viewBox="0 0 1000 1000" aria-label="54 сектора Dream Catcher" role="img"><defs><linearGradient id="dc-sector-m2" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffffff"/><stop offset=".35" stop-color="#b9c3d6"/><stop offset=".55" stop-color="#f9fcff"/><stop offset="1" stop-color="#8792ab"/></linearGradient><linearGradient id="dc-sector-m7" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d8c99a"/><stop offset=".35" stop-color="#bda05e"/><stop offset=".6" stop-color="#d5c28d"/><stop offset="1" stop-color="#8e7044"/></linearGradient></defs><circle cx="500" cy="500" r="454" fill="#21101a"/>${cells}</svg>`;
    const materialDefs=document.createElementNS('http://www.w3.org/2000/svg','defs');
    materialDefs.innerHTML='<linearGradient id="dc-matte-light" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".08"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient><linearGradient id="dc-matte-gold" x2="0" y2="1"><stop stop-color="#dfbd7d"/><stop offset=".5" stop-color="#CD9E46"/><stop offset="1" stop-color="#a77d38"/></linearGradient><linearGradient id="dc-matte-silver" x2="0" y2="1"><stop stop-color="#d7d7da"/><stop offset=".5" stop-color="#C3C4C7"/><stop offset="1" stop-color="#96989d"/></linearGradient><pattern id="dc-matte-grain" width="64" height="64" patternUnits="userSpaceOnUse"><image href="data:image/png;base64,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" width="64" height="64"/></pattern>';
    materialDefs.insertAdjacentHTML('beforeend',Object.entries(mattePalette).map(([value,color])=>'<radialGradient id="dc-matte-color-'+value+'" cx="35%" cy="20%" r="85%"><stop stop-color="'+materialColor(color,.09)+'"/><stop offset=".4" stop-color="'+color+'"/><stop offset="1" stop-color="'+materialColor(color,-.22)+'"/></radialGradient>').join('')+'<linearGradient id="dc-matte-pill" x2="0" y2="1"><stop stop-color="#323236"/><stop offset=".35" stop-color="#19191c"/><stop offset="1" stop-color="#0c0c0e"/></linearGradient><radialGradient id="dc-matte-pin" cx="30%" cy="25%" r="75%"><stop stop-color="#ffe3a3"/><stop offset=".42" stop-color="#dab35f"/><stop offset="1" stop-color="#8d6320"/></radialGradient><radialGradient id="dc-matte-rim" cx="35%" cy="20%" r="85%"><stop stop-color="#f1d389"/><stop offset=".35" stop-color="#d8ad55"/><stop offset=".7" stop-color="#bc8830"/><stop offset="1" stop-color="#deb657"/></radialGradient>');
    wheel.querySelector('.dc-disc svg').append(materialDefs);
    wheel.querySelector('.dc-disc svg').insertAdjacentHTML('beforeend','<circle class="dc-matte-grain" cx="500" cy="500" r="432" fill="url(#dc-matte-grain)"/><circle class="dc-matte-surface" cx="500" cy="500" r="432" fill="url(#dc-matte-light)"/>');
    const walls=slots.map(cell=>{const a=point(cell.start,170),b=point(cell.start,sectorRadius);return `<path class="dc-sector-wall" d="M${pair(a)} L${pair(b)}" stroke="#544765" stroke-width="4"/><path d="M${pair(a)} L${pair(b)}" class="dc-sector-edge" stroke="#e9def199" stroke-width="1"/>`;}).join('');
    const pins=slots.map(cell=>{const p=point(cell.start,frameRadius);return `<circle cx="${p[0]}" cy="${p[1]}" r="5.5" fill="url(#dc-pin-metal)" stroke="#4b4239" stroke-width="1.5"/>`;}).join('');
    const disc=wheel.querySelector('.dc-disc svg');
    disc.querySelector('defs').insertAdjacentHTML('beforeend','<radialGradient id="dc-pin-metal" cx=".35" cy=".25" r=".75"><stop stop-color="#f0e5d1"/><stop offset=".55" stop-color="#aaa094"/><stop offset="1" stop-color="#65594d"/></radialGradient>');
    disc.insertAdjacentHTML('beforeend',walls+`<circle class="dc-cell-frame" cx="500" cy="500" r="${frameRadius}" fill="none" stroke="#0c0b0e" stroke-width="${frameWidth}"/><g class="dc-pins">${pins}</g>`);
    wheel.querySelector('.dc-rim').innerHTML=`<defs><linearGradient id="dc-gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ddd3b1"/><stop offset=".22" stop-color="#bc9d5d"/><stop offset=".5" stop-color="#76573a"/><stop offset=".7" stop-color="#d1ba82"/><stop offset="1" stop-color="#a17e4b"/></linearGradient></defs><circle cx="500" cy="500" r="474" fill="none" stroke="#412009" stroke-width="48"/><circle cx="500" cy="500" r="474" fill="none" stroke="url(#dc-gold)" stroke-width="43"/><circle cx="500" cy="500" r="495" fill="none" stroke="#d2bc8e" stroke-width="3"/><circle cx="500" cy="500" r="452" fill="none" stroke="#cbb081" stroke-width="5"/>`;
    wheel.querySelector('.dc-rim').insertAdjacentHTML('beforeend','<circle class="dc-matte-metal-grain" cx="500" cy="500" r="474" fill="none" stroke="url(#dc-matte-grain)" stroke-width="43" opacity=".5"/><g class="dc-rim-lights">'+Array.from({length:54},(_,i)=>{const p=point(i*360/54,474);return `<circle cx="${p[0]}" cy="${p[1]}" r="4" style="animation-delay:${i%6*.2}s"/>`;}).join('')+'</g>');

  }
  function animateFlapper(wheel,animation,onTick=()=>{}){
    const pin=wheel.querySelector('.dc-pointer'),slots=layout(mountedSectors);
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return ()=>{pin.style.transform='';};
    const keyframes=animation.effect.getKeyframes();
    const rotations=keyframes.map(frame=>Number(/rotate\(([-\d.]+)deg\)/.exec(frame.transform)?.[1]||0));
    const duration=Number(animation.effect.getTiming().duration);
    let raf=0,angle=0,velocity=0,last=0,lastBoundary=null,lastRotation=null;
    function tick(time){
      if(animation.playState==='idle'||animation.playState==='finished'){pin.style.transform='';return;}
      const dt=last?Math.max(.001,Math.min(.05,(time-last)/1000)):1/60;last=time;
      const progress=Math.max(0,Math.min(rotations.length-1,Number(animation.currentTime)/duration*(rotations.length-1)));
      const index=Math.min(rotations.length-2,Math.floor(progress));
      const rotation=rotations[index]+(rotations[index+1]-rotations[index])*(progress-index);
      const local=((-rotation-slots[0].start)%360+360)%360+slots[0].start;
      const boundary=slots.findIndex(cell=>local>=cell.start&&local<cell.end);
      let distance=180;
      for(const cell of slots)distance=Math.min(distance,Math.abs(((local-cell.start+540)%360)-180));
      const speed=lastRotation===null?0:Math.max(0,(rotation-lastRotation)/dt);lastRotation=rotation;
      if(lastBoundary!==null&&boundary!==lastBoundary)onTick();
      if(lastBoundary!==null&&boundary!==lastBoundary)velocity-=Math.min(180,speed*.18);
      lastBoundary=boundary;
      const contact=distance<1.3?-24*(1-distance/1.3):0;
      const steps=Math.ceil(dt*240),step=dt/steps;
      for(let i=0;i<steps;i++){
        velocity+=(-260*angle-16*velocity)*step;
        angle+=velocity*step;
        if(contact<0&&angle>contact){angle=contact;velocity=Math.min(velocity,-Math.min(150,speed*.12));}
        if(angle<-32){angle=-32;velocity=Math.abs(velocity)*.25;}
        if(angle>8){angle=8;velocity=-Math.abs(velocity)*.3;}
      }
      pin.style.transform='rotate('+angle.toFixed(3)+'deg)';raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);return ()=>{
      cancelAnimationFrame(raf);
      if(Math.abs(angle)>.2)pin.animate([{transform:'rotate('+angle+'deg)'},{transform:'rotate('+(-angle*.15)+'deg)',offset:.6},{transform:'rotate(0deg)'}],{duration:280,easing:'ease-out'});
      pin.style.transform='';
    };
  }
  window.DreamWheel = {mount,angles,animateFlapper,layout,motion,position,color:(value,theme)=>theme==='matte'?mattePalette[value]:palette[value]};
})();
