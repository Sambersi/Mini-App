(() => {
  'use strict';
  const FPS=60;
  const clips={loop:{frames:84},watch:{frames:43},stow:{frames:36},idle:{frames:1}};
  const base=new URL('../../media/dream/',document.currentScript.src);
  function sample(s,serverNow,spinMs){
    if(s.phase==='SPINNING')return spinMs<600?{clip:'stow',time:Math.max(0,spinMs)/1000}:{clip:'idle',time:0};
    if(s.phase==='BETTING'||s.phase==='MULTIPLIER'){
      const duration=s.phase==='BETTING'?15000:3500;
      const elapsed=Math.max(0,(duration-(s.deadline-serverNow))/1000);
      if(elapsed<43/FPS)return {clip:'watch',time:elapsed};
      return {clip:'loop',time:clips.loop.frames?(elapsed-43/FPS)%(clips.loop.frames/FPS):0};
    }
    return {clip:'idle',time:0};
  }
  function countdown(s,serverNow){
    if(!['BETTING','MULTIPLIER'].includes(s.phase))return '';
    const seconds=Math.max(0,Math.ceil((s.deadline-serverNow)/1000));
    return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
  }

  function create(wheel,getSpinMs){
    const timer=document.createElement('span');timer.className='dc-hub-timer';timer.hidden=true;wheel.querySelector('.dc-hub').append(timer);
    const canvas=document.createElement('canvas');canvas.className='dc-character dc-character--pocket';wheel.querySelector('.dc-hub').classList.add('dc-hub--pocket');canvas.width=canvas.height=256;canvas.setAttribute('aria-hidden','true');wheel.append(canvas);
    const ctx=canvas.getContext('2d'),images={};
    const centerOffsets={idle:-3,loop:0};
    let hadTimer=false;let latest=null,offset=0,raf=0,ready=false,lastKey='',settled=false,resolveFrame;const firstFrame=new Promise(resolve=>resolveFrame=resolve);
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const loaded=Promise.all(Object.keys(clips).map(name=>new Promise((resolve,reject)=>{
      if(!clips[name].frames){reject(Error('MISSING_LOOP_ASSET'));return;}
      const image=new Image(),timeout=setTimeout(()=>reject(Error('MEDIA_TIMEOUT')),8000);image.onload=async()=>{try{await image.decode();clearTimeout(timeout);images[name]=image;resolve();}catch(e){clearTimeout(timeout);reject(e);}};image.onerror=()=>{clearTimeout(timeout);reject(Error('MEDIA_FAILED'));};image.src=new URL('pocket-'+name+'.png',base).href;
    }))).then(()=>{ready=!!ctx;
      if(ctx){
        for(const clip of ['idle','loop']){
          ctx.clearRect(0,0,256,256);
          ctx.drawImage(images[clip],0,0,256,256,0,0,256,256);
          const pixels=ctx.getImageData(0,0,256,256).data;
          let left=256,right=0;
          for(let y=0;y<256;y++)for(let x=0;x<256;x++){
            if(pixels[(y*256+x)*4+3]>64){left=Math.min(left,x);right=Math.max(right,x);}
          }
          centerOffsets[clip]=128-(left+right)/2;
        }
        centerOffsets.idle-=3;
      }
      settled=true;if(!ctx)wheel.querySelector('.dc-hub').classList.add('dc-hub--fallback');return ready;}).catch(()=>{settled=true;wheel.querySelector('.dc-hub').classList.add('dc-hub--fallback');return false;});
    function draw(){
      if(!latest)return;
      const serverNow=Date.now()+offset,text=countdown(latest,serverNow);if(timer.textContent!==text)timer.textContent=text;timer.hidden=!text;
      wheel.classList.toggle('dc-with-timer',!!text);
      if(hadTimer&&!text&&!motion.matches){canvas.animate([{translate:'0 -3%'},{translate:'0 -9%',offset:.3},{translate:'0 3%',offset:.75},{translate:'0 0'}],{duration:480,easing:'ease-out'});}
      hadTimer=!!text;
      if(ready){
        const spinMs=getSpinMs()??Math.max(0,8000-(latest.deadline-serverNow));
        const pose=motion.matches?{clip:'idle',time:0}:sample(latest,serverNow,spinMs);
        const frame=Math.min(clips[pose.clip].frames-1,Math.floor(pose.time*FPS)),key=pose.clip+':'+frame;
        if(key!==lastKey){
          const columns=pose.clip==='idle'?1:10;
          let centerOffset=centerOffsets[pose.clip];
          if(pose.clip==='watch'||pose.clip==='stow'){
            const progress=frame/(clips[pose.clip].frames-1);
            const smooth=progress*progress*(3-2*progress);
            const towardsLoop=pose.clip==='watch'?smooth:1-smooth;
            centerOffset=centerOffsets.idle+(centerOffsets.loop-centerOffsets.idle)*towardsLoop;
          }
          ctx.clearRect(0,0,256,256);
          ctx.drawImage(images[pose.clip],frame%columns*256,Math.floor(frame/columns)*256,256,256,centerOffset,0,256,256);
          wheel.querySelector('.dc-hub').classList.add('dc-hub--animated');
          canvas.classList.add('is-ready');
          canvas.dataset.clip=pose.clip;canvas.dataset.frame=String(frame);lastKey=key;
        }
      }
      if(settled)resolveFrame();
      raf=requestAnimationFrame(draw);
    }
    return {
      loaded,firstFrame,
      sync(s){latest=s;timer.hidden=!['BETTING','MULTIPLIER'].includes(s.phase);offset=s.serverNow-Date.now();if(!raf)raf=requestAnimationFrame(draw);},
      stop(){cancelAnimationFrame(raf);raf=0;latest=null;},
    };
  }
  window.DreamCharacter={create,sample,countdown};
})();
