(() => {
  'use strict';
  const palette = {1:'#ffcf17', 2:'#0865ec', 5:'#9a20cf', 10:'#00ba58', 20:'#ff7b13', 40:'#ed244b', m2:'#cbd0d7', m7:'#ffd34c'};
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
    const signature = JSON.stringify(sectors);mountedSectors=sectors;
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
        : `<g transform="rotate(${angle} 500 500)"><rect x="${500-labelWidth/2}" y="78" width="${labelWidth}" height="65" rx="${labelWidth/2}" fill="#101015" stroke="#ffffff33" stroke-width="1.5"/><text x="500" y="116" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-weight="800" font-size="${value===1?27*scale:Number(value)>=10?19:27}">${label}</text></g>`;
      return `<g class="dc-cell" data-index="${index}" data-value="${value}" data-angle="${angle}" data-width="${width}"><title>Сектор ${index+1}: ${bonus?'множитель ':''}${label}</title><path d="M500 500 L${pair(a)} A${sectorRadius} ${sectorRadius} 0 0 1 ${pair(b)} Z" fill="${bonus?`url(#dc-sector-${value})`:palette[value]}" stroke="${bonus?(value==='m2'?'#cdc8ce':'#d5c493'):'#a18b6e'}" stroke-width="${bonus?3.5:1.5}"/>${caption}</g>`;
    }).join('');
    wheel.querySelector('.dc-disc').innerHTML = `<svg viewBox="0 0 1000 1000" aria-label="54 сектора Dream Catcher" role="img"><defs><linearGradient id="dc-sector-m2" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffffff"/><stop offset=".35" stop-color="#b9c3d6"/><stop offset=".55" stop-color="#f9fcff"/><stop offset="1" stop-color="#8792ab"/></linearGradient><linearGradient id="dc-sector-m7" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d8c99a"/><stop offset=".35" stop-color="#bda05e"/><stop offset=".6" stop-color="#d5c28d"/><stop offset="1" stop-color="#8e7044"/></linearGradient></defs><circle cx="500" cy="500" r="454" fill="#21101a"/>${cells}</svg>`;
    const walls=slots.map(cell=>{const a=point(cell.start,170),b=point(cell.start,sectorRadius);return `<path class="dc-sector-wall" d="M${pair(a)} L${pair(b)}" stroke="#544765" stroke-width="4"/><path d="M${pair(a)} L${pair(b)}" stroke="#e9def199" stroke-width="1"/>`;}).join('');
    const pins=slots.map(cell=>{const p=point(cell.start,frameRadius);return `<circle cx="${p[0]}" cy="${p[1]}" r="5.5" fill="url(#dc-pin-metal)" stroke="#4b4239" stroke-width="1.5"/>`;}).join('');
    const disc=wheel.querySelector('.dc-disc svg');
    disc.querySelector('defs').insertAdjacentHTML('beforeend','<radialGradient id="dc-pin-metal" cx=".35" cy=".25" r=".75"><stop stop-color="#f0e5d1"/><stop offset=".55" stop-color="#aaa094"/><stop offset="1" stop-color="#65594d"/></radialGradient>');
    disc.insertAdjacentHTML('beforeend',walls+`<circle class="dc-cell-frame" cx="500" cy="500" r="${frameRadius}" fill="none" stroke="#0c0b0e" stroke-width="${frameWidth}"/><g class="dc-pins">${pins}</g>`);
    wheel.querySelector('.dc-rim').innerHTML=`<defs><linearGradient id="dc-gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ddd3b1"/><stop offset=".22" stop-color="#bc9d5d"/><stop offset=".5" stop-color="#76573a"/><stop offset=".7" stop-color="#d1ba82"/><stop offset="1" stop-color="#a17e4b"/></linearGradient></defs><circle cx="500" cy="500" r="474" fill="none" stroke="#412009" stroke-width="48"/><circle cx="500" cy="500" r="474" fill="none" stroke="url(#dc-gold)" stroke-width="43"/><circle cx="500" cy="500" r="495" fill="none" stroke="#d2bc8e" stroke-width="3"/><circle cx="500" cy="500" r="452" fill="none" stroke="#cbb081" stroke-width="5"/>`;
    wheel.querySelector('.dc-rim').insertAdjacentHTML('beforeend','<g class="dc-rim-lights">'+Array.from({length:54},(_,i)=>{const p=point(i*360/54,474);return `<circle cx="${p[0]}" cy="${p[1]}" r="4" style="animation-delay:${i%6*.2}s"/>`;}).join('')+'</g>');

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
  window.DreamWheel = {mount,angles,animateFlapper,layout,motion,position,color:value=>palette[value]};
})();
