'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const flapper=require('../../app/frontend/plain/pages/play/dream-flapper');
const profile=require('../../app/frontend/plain/pages/play/dream-lab-profile');
function error(code,status=400){return Object.assign(new Error(code),{status,code});}
function normalizeScene(scene){
 if(!scene||scene.version!==1||typeof scene.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(scene.id)||scene.id==='baseline'||typeof scene.name!=='string'||!scene.name.trim()||scene.name.trim().length>64||/[\x00-\x1f]/.test(scene.name)||!scene.geometry)throw error('INVALID_SCENE');
 if(Object.keys(flapper.fields).some(k=>k!=='topScale'&&typeof scene.geometry[k]!=='number'))throw error('INVALID_GEOMETRY');
 const rotation=scene.rotation??0,speed=scene.speed??30;
 if(!Number.isFinite(rotation)||Math.abs(rotation)>1e6||!Number.isFinite(speed)||Math.abs(speed)>180)throw error('INVALID_SCENE');
 try{return {version:1,id:scene.id,name:scene.name.trim(),geometry:flapper.normalize(scene.geometry),profile:profile.normalize(scene.profile),rotation,speed,debug:scene.debug!==false};}catch{throw error('INVALID_GEOMETRY');}
}
function createDreamLabStore(directory,{maxProjects=1000}={}){
 const queues=new Map();
 const filename=token=>{if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))throw error('INVALID_PROJECT_KEY',401);return path.join(directory,crypto.createHash('sha256').update(token).digest('hex')+'.json');};
 async function read(token){try{return JSON.parse(await fs.readFile(filename(token),'utf8'));}catch(e){if(e.code==='ENOENT')throw error('PROJECT_NOT_FOUND',404);throw e;}}
 async function atomic(file,data){const temporary=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';try{await fs.writeFile(temporary,JSON.stringify(data),{flag:'wx',mode:0o600});await fs.rename(temporary,file);}finally{await fs.unlink(temporary).catch(()=>{});}}
 async function create(){
  return locked('create',async()=>{await fs.mkdir(directory,{recursive:true,mode:0o700});if((await fs.readdir(directory)).filter(f=>f.endsWith('.json')).length>=maxProjects)throw error('PROJECT_LIMIT',503);
   const token=crypto.randomBytes(32).toString('hex'),now=Date.now(),data={version:1,revision:0,scenes:[],updated:now};await atomic(filename(token),data);return {token,...data};});
 }
 function locked(key,work){const next=(queues.get(key)||Promise.resolve()).catch(()=>{}).then(work);queues.set(key,next);return next.finally(()=>{if(queues.get(key)===next)queues.delete(key);});}
 async function write(token,input){
  const file=filename(token);
  if(!input||!Number.isSafeInteger(input.revision)||input.revision<0||!Array.isArray(input.scenes)||input.scenes.length>80)throw error('INVALID_LIBRARY');
  const scenes=input.scenes.map(normalizeScene);if(new Set(scenes.map(s=>s.id)).size!==scenes.length)throw error('DUPLICATE_SCENE');
  return locked(file,async()=>{const current=await read(token);if(current.revision!==input.revision)throw error('REVISION_CONFLICT',409);
   const now=Date.now(),byId=new Map(current.scenes.map(s=>[s.id,s]));
   const data={version:1,revision:current.revision+1,scenes:scenes.map(scene=>({...scene,updated:JSON.stringify(normalizeScene(byId.get(scene.id)||scene))===JSON.stringify(scene)?(byId.get(scene.id)?.updated||now):now})),updated:now};
   await atomic(file,data);return data;});
 }
 return {create,read,write};
}
module.exports={createDreamLabStore,normalizeScene};
