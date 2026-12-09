(() => {
 'use strict';
 // All geometry is expressed in the same 1000-unit wheel space as DreamWheel.
 const fields={topScale:[110,80,140,'%'],height:[72,35,140,'px'],width:[72*60/105,18,90,'px'],offsetX:[0,-60,60,'px'],offsetY:[0,-40,40,'px'],axisX:[30,8,52,'px SVG'],axisY:[25,0,55,'px SVG'],tilt:[0,-25,25,'°'],contactDepth:[1.5,0,6,'px'],pinRadius:[7,2,10,'px'],pinOrbit:[441,425,444,'px'],wheelScale:[100,60,130,'%'],anchorRadius:[474,456,488,'px']};
 const defaults=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v[0]]));
 const settings=new WeakMap();
 function normalize(input={}){const out={};for(const [k,[value,min,max]]of Object.entries(fields)){const n=Number(input[k]??value);if(!Number.isFinite(n)||n<min||n>max)throw Error('Недопустимый параметр: '+k);out[k]=n;}return out;}
 function geometry(input={}){
  const p=normalize(input),sx=p.width/60,sy=p.height/105,pivot={x:500+p.offsetX,y:500-p.anchorRadius+p.offsetY};
  const outline=[];
  for(const [a,b,c,d]of [[[30,3],[-4,3],[2,45],[30,100]],[[30,100],[58,45],[64,3],[30,3]]])for(let i=0;i<17;i++){const t=i/16,u=1-t;outline.push({x:(u*u*u*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t*t*t*d[0]-p.axisX)*sx,y:(u*u*u*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t*t*t*d[1]-p.axisY)*sy});}
  for(const v of outline)if(v.y<0)v.y*=p.topScale/100;
  return {p,pivot,outline,reach:Math.max(...outline.map(v=>Math.hypot(v.x,v.y)))+p.pinRadius,left:pivot.x-p.axisX*sx,top:pivot.y-p.axisY*sy,tipY:pivot.y+(100-p.axisY)*sy};
 }
 function apply(wheel,input={}){
  const g=geometry(input),p=g.p,pin=wheel.querySelector('.dc-pointer');settings.set(wheel,p);
  if(!pin)return g;
  pin.setAttribute('viewBox','0 0 60 105');
  pin.setAttribute('preserveAspectRatio','none');
  if(!pin.querySelector('path'))pin.innerHTML='<defs><linearGradient id="dc-lab-pin" x2="1" y2="1"><stop stop-color="#fff4a8"/><stop offset=".45" stop-color="#ffa916"/><stop offset="1" stop-color="#fff5a2"/></linearGradient></defs><path d="M30 3C-4 3 2 45 30 100 58 45 64 3 30 3Z" fill="#121217" stroke="url(#dc-lab-pin)" stroke-width="4"/><circle cx="30" cy="25" r="9" fill="url(#dc-lab-pin)"/>';
  Object.assign(pin.style,{left:g.left/10+'%',top:g.top/10+'%',width:p.width/10+'%',height:p.height/10+'%',overflow:'visible',transformOrigin:(p.axisX/60*100)+'% '+(p.axisY/105*100)+'%',transform:'rotate('+p.tilt+'deg)'});
  pin.querySelector('path').setAttribute('d',g.outline.map((v,i)=>(i?'L':'M')+(p.axisX+v.x/(p.width/60))+' '+(p.axisY+v.y/(p.height/105))).join(' ')+'Z');
  const dot=pin.querySelector('circle');dot.setAttribute('cx',p.axisX);dot.setAttribute('cy',p.axisY);
  let anchor=wheel.querySelector('.dc-mount-anchor');if(!anchor){anchor=document.createElementNS('http://www.w3.org/2000/svg','circle');anchor.classList.add('dc-mount-anchor');wheel.querySelector('.dc-rim').append(anchor);}
  for(const [k,v]of Object.entries({cx:g.pivot.x,cy:g.pivot.y,r:10,fill:'#2b2112',stroke:'#d8b56d','stroke-width':2}))anchor.setAttribute(k,v);
  wheel.querySelectorAll('.dc-pins circle').forEach(node=>{const a=Number(node.dataset.angle)*Math.PI/180;node.setAttribute('cx',500+Math.sin(a)*p.pinOrbit);node.setAttribute('cy',500-Math.cos(a)*p.pinOrbit);node.setAttribute('r',p.pinRadius);});
  return g;
 }
 function insideCircle(g,angle,circle){
  const a=-(angle+g.p.tilt)*Math.PI/180,dx=circle.x-g.pivot.x,dy=circle.y-g.pivot.y,x=dx*Math.cos(a)-dy*Math.sin(a),y=dx*Math.sin(a)+dy*Math.cos(a),r=Math.max(.2,g.p.pinRadius-g.p.contactDepth),points=g.outline;
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
   const p=points[i],q=points[j],ex=q.x-p.x,ey=q.y-p.y,l=ex*ex+ey*ey,t=l?Math.max(0,Math.min(1,((x-p.x)*ex+(y-p.y)*ey)/l)):0;
   if((x-p.x-t*ex)**2+(y-p.y-t*ey)**2<=r*r)return true;
   if((p.y>y)!==(q.y>y)&&x<(q.x-p.x)*(y-p.y)/(q.y-p.y)+p.x)inside=!inside;
  }return inside;
 }
 function createSolver(wheel,slots,onContact=()=>{}){
  let g=geometry(settings.get(wheel)),angle=0,velocity=0,lastRotation=null,lastHit=null,idleTime=0,returnFrom=0;
  const pins=slots.map(slot=>({...slot,sin:Math.sin(slot.start*Math.PI/180),cos:Math.cos(slot.start*Math.PI/180)}));
  function update(){g=geometry(settings.get(wheel));}
  function step(rotation,dt=1/60,physics={}){
   dt=Math.min(.05,Math.max(0,dt));const before=lastRotation??rotation,direction=rotation<before?-1:1,steps=Math.min(240,Math.max(1,Math.ceil(dt*240),Math.ceil(Math.abs(rotation-before)/2))),h=dt/steps;
   const moving=Math.abs(rotation-before)>1e-8;
   if(moving){idleTime=0;}else{if(!idleTime)returnFrom=angle;idleTime+=dt;}
   let contact=null;
   for(let k=1;k<=steps;k++){
    velocity+=(-(physics.spring??420)*angle-(physics.damping??32)*velocity)*h;angle+=velocity*h;
    const rot=before+(rotation-before)*k/steps,a=rot*Math.PI/180,sin=Math.sin(a),cos=Math.cos(a);
    for(const slot of moving?pins:[]){
     const x=500+(slot.sin*cos+slot.cos*sin)*g.p.pinOrbit,y=500-(slot.cos*cos-slot.sin*sin)*g.p.pinOrbit;
     if(Math.abs(x-g.pivot.x)>g.reach||Math.abs(y-g.pivot.y)>g.reach)continue;
     const circle={x,y};if(!insideCircle(g,angle,circle))continue;
     contact={index:slot.index,x,y};const key=slot.index+':'+Math.floor((slot.start+rot)/360);
     if(lastHit!==key){lastHit=key;onContact(contact);}
     let target=angle;while(Math.abs(target)<28&&insideCircle(g,target,circle))target-=direction;
     target=Math.max(-28,Math.min(28,target));
     if(Math.abs(target)>Math.abs(angle)){angle=target;velocity=direction>0?Math.min(0,velocity):Math.max(0,velocity);}
    }
    if(Math.abs(angle)>28){angle=Math.sign(angle)*28;velocity=0;}
   }
   if(!moving){const u=Math.min(1,idleTime/.3);angle=returnFrom*(1-u*u*(3-2*u));velocity=u===1?0:-returnFrom*6*u*(1-u)/.3;}
   lastRotation=rotation;wheel.querySelector('.dc-pointer').style.transform='rotate('+(angle+g.p.tilt).toFixed(3)+'deg)';
   return {angle,velocity,contact,geometry:g};
  }
  return {step,update,reset(){angle=velocity=0;lastRotation=null;lastHit=null;idleTime=0;returnFrom=0;}};
 }
 const api={fields,defaults,normalize,geometry,apply,createSolver};
 if(typeof module==='object'&&module.exports)module.exports=api;else window.DreamFlapper=api;
})();
