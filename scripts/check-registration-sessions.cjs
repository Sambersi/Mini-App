'use strict';
const assert=require('node:assert/strict');
const {testConfig}=require('./check-wallets.cjs');
const {applyFoundation}=require('../src/db/migrate');
const {createMysqlApi}=require('../src/db/api');
const {createDatabaseRuntime}=require('../src/db/runtime');
async function runRegistrationChecks(env=process.env){
  const pool=require('mysql2/promise').createPool(testConfig(env));
  let timestamp=1796500000000,checks=0;
  const api=createMysqlApi(createDatabaseRuntime(pool),{now:()=>timestamp});
  const one=async(sql,args=[])=>{const [[row]]=await pool.execute(sql,args);return row;};
  const proof=extra=>({registrationInProgress:true,policyAccepted:true,captchaPending:false,captchaVerifiedAt:timestamp-1,startedAt:timestamp,...extra});
  try{
    const connection=await pool.getConnection();try{await applyFoundation(connection);}finally{connection.release();}
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM players')).n),0,'Empty isolated database required');
    const ids=Array.from({length:20},(_,i)=>String(900080000+i));
    await Promise.all(ids.map(id=>api.createUserOrUpdate({id,first_name:'Fixture'})));
    const [players]=await pool.execute('SELECT numeric_id FROM players');
    assert.equal(new Set(players.map(row=>String(row.numeric_id))).size,20);checks++;
    for(let i=0;i<3;i++){
      const id=ids[i];await api.saveRegistrationSession(id,proof());
      // Imported zero and NULL are unknown dates, not expired timestamps.
      await pool.execute('UPDATE registration_sessions SET started_at=? WHERE user_id=?',[i===1?null:0,id]);
      assert.equal((await api.getRegistrationSession(id)).registrationInProgress,true);
      if(i<2){
        await api.saveRegistrationSession(id,proof());
        assert.equal(Number((await one('SELECT started_at FROM registration_sessions WHERE user_id=?',[id])).started_at),timestamp/1000);
      }
      const results=await Promise.all(Array.from({length:20},()=>api.completePlayerRegistration(id)));
      assert.equal(results.filter(result=>!result.alreadyRegistered).length,1);
      assert.equal((await api.getUserById(id)).is_registered,1);
      assert.deepEqual(await api.getRegistrationSession(id),{});checks++;
    }
    // Referral receipt and rewards remain identical through concurrent repeats.
    await api.saveRegistrationSession(ids[3],proof({referralCode:ids[0]}));
    const results=await Promise.all(Array.from({length:20},()=>api.completePlayerRegistration(ids[3])));
    assert.equal(results.filter(result=>!result.alreadyRegistered).length,1);
    assert.ok(results.every(result=>result.newUserPf==='5000'));
    assert.equal((await api.getUserById(ids[3])).balance,5000);
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM registration_completions WHERE player_id=?',[ids[3]])).n),1);checks++;
    for(const [id,extra,sqlStart]of [
      [ids[4],{},timestamp/1000-86401],
      [ids[5],{startedAt:timestamp-86400001},timestamp/1000],
    ]){
      await api.saveRegistrationSession(id,proof(extra));
      await pool.execute('UPDATE registration_sessions SET started_at=? WHERE user_id=?',[sqlStart,id]);
      await assert.rejects(api.completePlayerRegistration(id),{code:'REGISTRATION_EXPIRED'});
      assert.equal((await api.getUserById(id)).is_registered,0);checks++;
    }
    const id=ids[6];await api.saveRegistrationSession(id,proof());
    const original=Number((await one('SELECT started_at FROM registration_sessions WHERE user_id=?',[id])).started_at);
    timestamp+=86401000;
    await api.saveRegistrationSession(id,proof());
    assert.equal(Number((await one('SELECT started_at FROM registration_sessions WHERE user_id=?',[id])).started_at),original);
    assert.deepEqual(await api.getRegistrationSession(id),{});checks++;
    await api.saveRegistrationSession(ids[7],proof({captchaPending:true,captchaVerifiedAt:null}));
    await assert.rejects(api.completePlayerRegistration(ids[7]),{code:'REGISTRATION_PROOF_REQUIRED'});checks++;
    return {checks,concurrentRequests:20,isolatedDatabase:true};
  }finally{await pool.end();}
}
module.exports={runRegistrationChecks};
if(require.main===module)runRegistrationChecks().then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.code||error.name);process.exitCode=1;});
