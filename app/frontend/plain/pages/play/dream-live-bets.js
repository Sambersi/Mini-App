(() => {
 'use strict';
 function create(stage,request){
  const layer=document.createElement('div');layer.className='dc-live-bets';layer.setAttribute('aria-hidden','true');stage.append(layer);
  let state=null,enabled=false,round=null,generation=0,high=0n,seeded=false,queue=[],pollTimer=0,pumpTimer=0,inflight=false;
  const expiry=new Set(),open=()=>enabled&&['WAITING','BETTING'].includes(state?.phase);
  function clear(){generation++;clearTimeout(pollTimer);clearTimeout(pumpTimer);pollTimer=pumpTimer=0;inflight=false;queue=[];for(const id of expiry)clearTimeout(id);expiry.clear();layer.replaceChildren();}
  function stop(){enabled=false;state=null;round=null;seeded=false;high=0n;clear();}
  function pump(){
   pumpTimer=0;if(!enabled||!queue.length)return;
   if(layer.children.length<2){
    const bet=queue.shift(),node=document.createElement('div'),name=document.createElement('span'),value=document.createElement('span');
    node.className='dc-live-bet';node.dataset.betId=bet.id;name.className='dc-live-bet-name';name.textContent=bet.name;
    value.textContent=bet.sector+'x · '+BigInt(bet.amount).toLocaleString('ru-RU')+' PF';node.append(name,value);layer.append(node);
    const id=setTimeout(()=>{node.remove();expiry.delete(id);},4000);expiry.add(id);
   }
   if(queue.length)pumpTimer=setTimeout(pump,900);
  }
  async function poll(){
   pollTimer=0;if(!open()||inflight)return;
   const token=generation,capturedRound=round;inflight=true;
   try{
    const data=await request('bets?filter=current');
    if(token!==generation||!open()||round!==capturedRound)return;
    const items=data.items.filter(b=>b.roundId===round&&/^\d+$/.test(b.id));
    const latest=items.reduce((n,b)=>BigInt(b.id)>n?BigInt(b.id):n,high);
    if(seeded){
     const added=items.filter(b=>BigInt(b.id)>high&&!b.mine&&b.status==='accepted').sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1);
     queue.push(...added);queue=queue.slice(0,64);if(!pumpTimer)pump();
    }
    high=latest;seeded=true;
   }catch{/* Connection recovery must not interrupt betting or replay old notifications. */}
   finally{if(token===generation){inflight=false;if(open())pollTimer=setTimeout(poll,1200);}}
  }
  return {stop,sync(s,active){
   if(!active){if(enabled)stop();return;}
   enabled=true;state=s;
   if(round!==s.roundId){clear();round=s.roundId;high=0n;seeded=false;}
   if(!open()){clearTimeout(pollTimer);pollTimer=0;clearTimeout(pumpTimer);pumpTimer=0;queue=[];return;}
   if(!pollTimer&&!inflight)pollTimer=setTimeout(poll,0);
  }};
 }
 window.DreamLiveBets={create};
})();
