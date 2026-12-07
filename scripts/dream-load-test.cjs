'use strict';
// Starts its own loopback MariaDB. Never reads .env or imports the bot's db.js.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const net=require('node:net');
const crypto=require('node:crypto');
const {spawn,execFileSync}=require('node:child_process');
const {performance,monitorEventLoopDelay}=require('node:perf_hooks');
const assert=require('node:assert/strict');
const express=require('express');
const mysql=require('mysql2/promise');
const {readMysqlConfig}=require('../src/db/mysql');
const {createDatabaseRuntime}=require('../src/db/runtime');
const {withDeadlockRetry}=require('../src/db/transaction');
const {createDreamCatcher,SECTORS}=require('../src/services/dreamCatcher');

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function options(){
 const args=process.argv.slice(2),result={seconds:30,players:[10,50,100],output:'temp/dream-load-report.json'};
 for(let i=0;i<args.length;i+=2){
  const flag=args[i],value=args[i+1];
  if(!value)throw Error('Missing option value');
  if(flag==='--seconds')result.seconds=Number(value);
  else if(flag==='--players')result.players=value.split(',').map(Number);
  else if(flag==='--mariadb-dir')result.basedir=path.resolve(value);
  else if(flag==='--output')result.output=value;
  else throw Error('Unknown option');
 }
 if(!Number.isInteger(result.seconds)||result.seconds<25||result.seconds>120)throw Error('Seconds must be 25..120');
 if(!result.players.length||result.players.some(n=>!Number.isInteger(n)||n<1||n>100))throw Error('Players must be 1..100');
 if(!result.basedir){
  const marker='temp/double-mariadb-current.txt';
  if(!fs.existsSync(marker))throw Error('Supply --mariadb-dir pointing to a local MariaDB distribution');
  result.basedir=path.resolve(fs.readFileSync(marker,'utf8').trim(),'mariadb-10.5.29-winx64');
 }
 return result;
}
async function freePort(){
 const listener=net.createServer();
 await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=listener.address().port;
 await new Promise(resolve=>listener.close(resolve));
 return port;
}
function distribution(values){
 const sorted=values.slice().sort((a,b)=>a-b);
 const percentile=p=>sorted.length?Number(sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*p)-1)].toFixed(2)):0;
 return {count:sorted.length,p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:percentile(1)};
}
function errorCode(error){
 if(error?.message==='Queue limit reached.')return 'DB_POOL_QUEUE_FULL';
 if(error?.message?.startsWith('Queue limit reached'))return 'DB_POOL_QUEUE_FULL';
 return /^[A-Z0-9_]+$/.test(error?.code||'')?error.code:'UNAVAILABLE';
}
function addCount(map,key){map[key]=(map[key]||0)+1;}
function authFor(id,token){
 const data=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:Number(id)})});
 const check=[...data].sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>key+'='+value).join('\n');
 const secret=crypto.createHmac('sha256','WebAppData').update(token).digest();
 data.set('hash',crypto.createHmac('sha256',secret).update(check).digest('hex'));
 return 'tma '+data;
}

async function run(){
 const config=options();
 const tempRoot=path.resolve('temp');
 fs.mkdirSync(tempRoot,{recursive:true});
 const datadir=fs.mkdtempSync(path.join(tempRoot,'dream-load-'));
 const port=await freePort(),password=crypto.randomBytes(24).toString('hex');
 const install=path.join(config.basedir,'bin','mariadb-install-db.exe');
 const binary=path.join(config.basedir,'bin','mariadbd.exe');
 if(!fs.existsSync(install)||!fs.existsSync(binary))throw Error('Local Windows MariaDB binaries not found');
 execFileSync(install,['--datadir='+datadir,'--password='+password,'--port='+port,'--silent'],{windowsHide:true,stdio:'ignore'});
 const database=spawn(binary,['--no-defaults','--basedir='+config.basedir,'--datadir='+datadir,'--port='+port,
  '--bind-address=127.0.0.1','--log-error='+path.join(datadir,'error.log')],{windowsHide:true,stdio:'ignore'});
 const closed=new Promise(resolve=>database.once('close',resolve));
 let admin,runtime,httpServer,tickTimer,tickPromise=null,metrics=null;
 const originalError=console.error;
 const report={generatedAt:new Date().toISOString(),commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  environment:{platform:process.platform,node:process.version,logicalCpus:os.cpus().length,ramGB:Math.round(os.totalmem()/2**30),
   loopback:true,poolSize:2,queueLimit:20,clientAndServerShareProcess:true,productionCpuLimitEmulated:false},
  secondsPerProfile:config.seconds,profiles:[]};
 try{
  for(let retry=0;retry<60;retry++){
   try{admin=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password,connectTimeout:500});break;}
   catch(error){if(error.code!=='ECONNREFUSED'||database.exitCode!==null)throw error;await sleep(250);}
  }
  if(!admin)throw Error('Local MariaDB did not start');
  const [[version]]=await admin.query('SELECT VERSION() AS version');
  report.environment.mariaDB=version.version;
  const databaseName='mybot_dream_load_checks';
  await admin.query('CREATE DATABASE '+databaseName+' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
  await admin.query('USE '+databaseName);
  for(const file of fs.readdirSync('src/db/migrations').filter(name=>/^\d+-.*\.sql$/.test(name)&&Number(name.split('-')[0])<=35).sort()){
   const sql=fs.readFileSync(path.join('src/db/migrations',file),'utf8').replace(/\r\n/g,'\n');
   for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await admin.query(statement);
   await admin.execute('INSERT INTO schema_migrations(version,checksum) VALUES (?,?)',[
    Number(file.split('-')[0]),crypto.createHash('sha256').update(sql).digest('hex')]);
  }
  await admin.execute('INSERT INTO runtime_control(id,runtime_active) VALUES (1,1)');
  const pool=mysql.createPool(readMysqlConfig({MYSQL_HOST:'127.0.0.1',MYSQL_PORT:String(port),MYSQL_DATABASE:databaseName,
   MYSQL_USER:'root',MYSQL_PASSWORD:password,MYSQL_POOL_SIZE:'2'}));
  const acquire=pool.getConnection.bind(pool);
  pool.getConnection=async()=>{
   const target=metrics,start=performance.now();
   try{const connection=await acquire();if(target)target.poolWait.push(performance.now()-start);return connection;}
   catch(error){if(target)addCount(target.dbErrors,errorCode(error));throw error;}
  };
  for(const method of ['execute','query']){
   const original=pool[method].bind(pool);
   pool[method]=async(...args)=>{
    const target=metrics;
    try{return await original(...args);}
    catch(error){if(target)addCount(target.dbErrors,errorCode(error));throw error;}
   };
  }
  runtime=createDatabaseRuntime(pool);
  await runtime.initialize({applyBankMigration:true});
  const api=require('../src/db/api').createMysqlApi(runtime);
  const totalPlayers=config.players.reduce((sum,n)=>sum+n,0);
  const ids=Array.from({length:totalPlayers},(_,index)=>String(980000001+index));
  for(const id of ids){
   await api.createUserOrUpdate({id,first_name:'Load fixture'});
   await admin.execute('UPDATE players SET registered=1 WHERE telegram_id=?',[id]);
   await admin.execute("UPDATE wallets SET balance=1000000 WHERE player_id=? AND asset='PF' AND bucket='main'",[id]);
  }
  let clockOffset=0;
  const service=createDreamCatcher(runtime,{
   runTransaction:work=>{
    const execute=()=>runtime.transaction(()=>work(runtime.currentExecutor()));
    return runtime.inTransaction()?execute():withDeadlockRetry(execute);
   },
   now:()=>Date.now()+clockOffset,draw:()=>SECTORS.indexOf(5),
  });
  const token=crypto.randomBytes(32).toString('hex');
  const signed=new Map(ids.map(id=>[id,authFor(id,token)]));
  const app=express();app.use(express.json());
  app.use('/api',require('../src/api/telegramAuth').telegramAuth({botToken:token}));
  app.use('/api/v2/dream',require('../app/backend/dreamRoutes')(service));
  // The actual route logs each overload. Keep aggregate counts without flooding output.
  console.error=(...args)=>{if(args[0]!=='[DREAM_API]')originalError(...args);};
  httpServer=app.listen(0,'127.0.0.1');await new Promise(resolve=>httpServer.once('listening',resolve));
  const base='http://127.0.0.1:'+httpServer.address().port+'/api/v2/dream/';
  function newMetrics(name){
   return {name,requests:{},dbErrors:{},tickErrors:{},poolWait:[],ticks:[],maxQueue:0,maxRssMB:0};
  }
  async function request(target,id,name,route,body){
   const start=performance.now();
   let status=0,code='',data=null;
   try{
    const response=await fetch(base+route,{method:body?'POST':'GET',headers:{Authorization:signed.get(id),'Content-Type':'application/json'},
     body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
    status=response.status;data=await response.json();
    if(!response.ok)code=/^[A-Z0-9_]+$/.test(data.error||'')?data.error:'UNAVAILABLE';
   }catch(error){code=error.name==='TimeoutError'?'CLIENT_TIMEOUT':'NETWORK_ERROR';}
   const entry=target.requests[name]||(target.requests[name]={latencies:[],statuses:{},errors:{}});
   entry.latencies.push(performance.now()-start);addCount(entry.statuses,String(status));
   if(code)addCount(entry.errors,code);
   return {ok:status===200&&!code,data,code};
  }
  async function tick(){
   if(tickPromise)return;
   const target=metrics,start=performance.now();
   tickPromise=service.advanceDream().catch(error=>{if(target)addCount(target.tickErrors,errorCode(error));})
    .finally(()=>{if(target)target.ticks.push(performance.now()-start);tickPromise=null;});
   await tickPromise;
  }
  async function drain(){
   clearInterval(tickTimer);if(tickPromise)await tickPromise;
   for(let i=0;i<5;i++){
    const state=await service.getDreamState(ids[0]);if(state.phase==='WAITING')return;
    clockOffset+=60000;await service.advanceDream();
   }
   throw Error('Fixture round did not settle');
  }
  function finishMetrics(target,elapsed,loop,cpu){
   const requests={};
   for(const [name,value]of Object.entries(target.requests))requests[name]={
    latencyMs:distribution(value.latencies),statuses:value.statuses,errors:value.errors};
   return {name:target.name,elapsedSeconds:Number((elapsed/1000).toFixed(2)),requests,
    poolWaitMs:distribution(target.poolWait),dbErrors:target.dbErrors,tickErrors:target.tickErrors,
    tickMs:distribution(target.ticks),maxPoolQueue:target.maxQueue,maxNodeRssMB:target.maxRssMB,
    eventLoopMs:{p95:Number((loop.percentile(95)/1e6).toFixed(2)),max:Number((loop.max/1e6).toFixed(2))},
    combinedNodeCpuCores:Number(((cpu.user+cpu.system)/(elapsed*1000)).toFixed(2))};
  }
  let cursor=0,lastIds=[];
  for(const count of config.players){
   const users=ids.slice(cursor,cursor+count);cursor+=count;lastIds=users;
   const target=metrics=newMetrics('players-'+count),loop=monitorEventLoopDelay({resolution:20});
   const started=performance.now(),cpuStart=process.cpuUsage();
   loop.enable();let stopped=false;
   const sampler=setInterval(()=>{
    target.maxQueue=Math.max(target.maxQueue,pool.pool._connectionQueue.length);
    target.maxRssMB=Math.max(target.maxRssMB,Math.round(process.memoryUsage().rss/2**20));
   },50);
   tickTimer=setInterval(()=>{void tick();},250);
   const sessions=users.map(async(id,index)=>{
    await sleep(index/count*1000);
    let state=null,lastFeed=0,placing=null,feeding=null;
    const attempted=new Set();
    async function place(roundId){
     for(const [sector,amount]of [[1,'100'],[5,'200']]){
      const body={roundId,sector,amount,attempt:crypto.randomUUID()};
      for(let retry=0;retry<3&&!stopped;retry++){
       const result=await request(target,id,'bet','bets',body);
       if(result.ok||result.code!=='UNAVAILABLE')break;
       await sleep(2000);
      }
     }
    }
    const live=(async()=>{
     while(!stopped){
      if(state&&['WAITING','BETTING'].includes(state.phase))await request(target,id,'live-feed','bets?filter=current');
      await sleep(1200);
     }
    })();
    while(!stopped){
     const response=await request(target,id,'state','state');
     if(response.ok){
      state=response.data;
      if(Date.now()-lastFeed>2500&&!feeding){
       lastFeed=Date.now();
       feeding=request(target,id,'feed','bets?filter=current').finally(()=>{feeding=null;});
      }
      if(['WAITING','BETTING'].includes(state.phase)&&!attempted.has(state.roundId)&&!placing){
       attempted.add(state.roundId);placing=place(state.roundId).finally(()=>{placing=null;});
      }
     }
     const nearDeadline=state&&['BETTING','MULTIPLIER'].includes(state.phase)&&state.deadline-state.serverNow<1500;
     await sleep(nearDeadline?150:1000);
    }
    await live;if(placing)await placing;if(feeding)await feeding;
   });
   console.log('LOAD_START',count,'players,',config.seconds,'seconds');
   await sleep(config.seconds*1000);stopped=true;clearInterval(tickTimer);
   await Promise.all(sessions);if(tickPromise)await tickPromise;
   clearInterval(sampler);loop.disable();
   const result=finishMetrics(target,performance.now()-started,loop,process.cpuUsage(cpuStart));
   metrics=null;await drain();
   report.profiles.push(result);
   console.log('LOAD_DONE',count,JSON.stringify({requests:Object.fromEntries(Object.entries(result.requests).map(([name,value])=>[name,value.latencyMs.count])),dbErrors:result.dbErrors,maxQueue:result.maxPoolQueue}));
  }
  // A separate synchronized burst, followed by retries with the same operation IDs.
  const burst=metrics=newMetrics(lastIds.length+'-simultaneous-bets');
  const round=(await service.getDreamState(ids[0])).roundId;
  const bodies=lastIds.map(()=>({roundId:round,sector:5,amount:'100',attempt:crypto.randomUUID()}));
  const burstStart=performance.now();
  await Promise.all(lastIds.map((id,index)=>request(burst,id,'first-wave','bets',bodies[index])));
  for(let index=0;index<lastIds.length;index++){
   const result=await request(burst,lastIds[index],'same-id-retry','bets',bodies[index]);
   assert.equal(result.ok,true);
  }
  const [[accepted]]=await admin.query('SELECT COUNT(*) AS n FROM dream_bets WHERE round_id=?',[round]);
  assert.equal(Number(accepted.n),lastIds.length);
  report.burst={players:lastIds.length,elapsedMs:Number((performance.now()-burstStart).toFixed(2)),requests:Object.fromEntries(Object.entries(burst.requests)
   .map(([name,value])=>[name,{latencyMs:distribution(value.latencies),statuses:value.statuses,errors:value.errors}])),dbErrors:burst.dbErrors,uniqueBets:Number(accepted.n)};
  metrics=null;await drain();
  const [[audit]]=await admin.query(`SELECT COUNT(*) AS invalid FROM dream_bets b JOIN dream_rounds r ON r.id=b.round_id
   WHERE b.settled<>1 OR b.burned<>0 OR CAST(b.payout AS DECIMAL(65,0))<>
   CASE WHEN b.sector=r.result_sector THEN b.amount*(b.sector*CAST(r.multiplier AS DECIMAL(65,0))+1) ELSE 0 END`);
  assert.equal(Number(audit.invalid),0);
  const [[walletAudit]]=await admin.query(`SELECT COUNT(*) AS invalid FROM wallets w WHERE w.asset='PF' AND w.bucket='main'
   AND w.balance<>1000000+COALESCE((SELECT SUM(e.amount) FROM wallet_entries e
    WHERE e.player_id=w.player_id AND e.asset='PF' AND e.bucket='main'),0)`);
  assert.equal(Number(walletAudit.invalid),0);
  const [[counts]]=await admin.query('SELECT COUNT(*) AS bets,COUNT(DISTINCT operation_key) AS operations FROM dream_bets');
  assert.equal(Number(counts.bets),Number(counts.operations));
  report.integrity={allBetsSettled:true,payoutsCorrect:true,walletLedgerMatches:true,uniqueOperations:true,totalBets:Number(counts.bets)};
  fs.mkdirSync(path.dirname(path.resolve(config.output)),{recursive:true});
  fs.writeFileSync(config.output,JSON.stringify(report,null,2)+'\n');
  console.log('LOAD_REPORT',config.output,'INTEGRITY_OK',Number(counts.bets),'bets');
 }finally{
  console.error=originalError;clearInterval(tickTimer);
  if(tickPromise)await tickPromise;
  if(httpServer){httpServer.closeAllConnections();await new Promise(resolve=>httpServer.close(resolve));}
  if(runtime)await runtime.close();
  if(admin){try{await admin.query('SHUTDOWN');}catch{}await admin.end();}
  if(database.exitCode===null)database.kill();await closed;
  const resolved=path.resolve(datadir);
  if(path.dirname(resolved)!==tempRoot||!path.basename(resolved).startsWith('dream-load-'))throw Error('Unexpected temporary directory');
  fs.rmSync(resolved,{recursive:true,force:true});
 }
}
run().catch(error=>{console.error('LOAD_FAILED',errorCode(error));process.exitCode=1;});
