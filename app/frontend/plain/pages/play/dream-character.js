(() => {
  'use strict';
  const FPS=60, CONTACT=75/FPS;
  const clips={launch:{frames:130},loop:{frames:72},watch:{frames:30},idle:{frames:1}};
  // Native 640px video -> 256px alpha frames. Contact is the furthest cane tip.
  const contact={x:11,y:138,radius:117.42657280190035};
  const base=new URL('../../media/dream/',document.currentScript.src);
  function sample(s,serverNow,spinMs){
    if(s.phase==='SPINNING'){
      const time=CONTACT+Math.max(0,spinMs)/1000;
      return time<130/FPS?{clip:'launch',time}:{clip:'idle',time:0};
    }
    if(s.phase==='BETTING'||s.phase==='MULTIPLIER'){
      const duration=s.phase==='BETTING'?15000:3500;
      const remaining=(s.deadline-serverNow)/1000;
      const elapsed=Math.max(0,duration/1000-remaining);
      if(remaining<=CONTACT)return {clip:'launch',time:Math.min(CONTACT,Math.max(0,CONTACT-remaining))};
      if(elapsed<.5)return {clip:'watch',time:elapsed};
      return {clip:'loop',time:(elapsed-.5)%1.2};
    }
    return {clip:'idle',time:0};
  }
  function create(wheel,getSpinMs){
    const canvas=document.createElement('canvas');canvas.className='dc-character';canvas.width=canvas.height=256;canvas.setAttribute('aria-hidden','true');wheel.append(canvas);
    const ctx=canvas.getContext('2d'),images={};let latest=null,offset=0,raf=0,ready=false,lastKey='';
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const loaded=Promise.all(Object.keys(clips).map(name=>new Promise(resolve=>{
      const image=new Image();image.hidden=true;image.alt='';image.setAttribute('aria-hidden','true');image.onload=()=>{images[name]=image;resolve();};image.src=new URL(name+'.png',base).href;wheel.append(image);
    }))).then(()=>{ready=true;wheel.querySelector('.dc-hub').classList.add('dc-hub--animated');canvas.classList.add('is-ready');}).catch(()=>{});
    function draw(){
      if(!latest)return;
      if(ready){
        const serverNow=Date.now()+offset;
        const spinMs=getSpinMs()??Math.max(0,8000-(latest.deadline-serverNow));
        const pose=motion.matches?{clip:'idle',time:0}:sample(latest,serverNow,spinMs);
        const frame=Math.min(clips[pose.clip].frames-1,Math.floor(pose.time*FPS)),key=pose.clip+':'+frame;
        if(key!==lastKey){const columns=pose.clip==='idle'?1:10;ctx.clearRect(0,0,256,256);ctx.drawImage(images[pose.clip],frame%columns*256,Math.floor(frame/columns)*256,256,256,0,0,256,256);canvas.dataset.clip=pose.clip;canvas.dataset.frame=String(frame);lastKey=key;}
      }
      raf=requestAnimationFrame(draw);
    }
    return {
      loaded,
      sync(s){latest=s;offset=s.serverNow-Date.now();if(!raf)raf=requestAnimationFrame(draw);},
      stop(){cancelAnimationFrame(raf);raf=0;latest=null;},
    };
  }
  window.DreamCharacter={create,sample,contact,CONTACT};
})();
