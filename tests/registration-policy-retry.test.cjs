'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createRequire}=require('node:module');
function fixture(extra={}){
  const file=path.resolve('handlers/registration.js'),localRequire=createRequire(file);
  const session={registrationInProgress:true,startedAt:Date.now(),captchaVerifiedAt:Date.now(),captchaPending:false,...extra};
  let attempts=0,destroyed=0;
  const deps={
    '../db':{getUserById:async()=>({is_registered:0}),completePlayerRegistration:async()=>{if(++attempts===1)throw Error('fixture transient failure');}},
    '../sessions/registrationSession':{getRegistrationSession:async()=>({...session}),saveRegistrationSession:async(id,data)=>Object.assign(session,data),destroyRegistrationSession:async()=>{destroyed++;}},
    '../src/telegram/registrationCompletion':{notifyCompletedRegistration:async(ctx,{complete})=>complete(ctx.from.id)},
    canvas:{},dotenv:{config(){}},
  };
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,require:name=>deps[name]||localRequire(name),console:{log(){},error(){}},process,Date,Map,Set,setTimeout});
  const answers=[];
  const ctx={from:{id:123},answerCbQuery:async text=>answers.push(text),reply:async()=>{}};
  return {run:()=>module.exports.handlePrivacyPolicyAcceptance(ctx),session,answers,attempts:()=>attempts,destroyed:()=>destroyed};
}
test('policy acceptance retries completion after a saved acceptance and transient error',async()=>{
  const f=fixture();await f.run();assert.equal(f.session.policyAccepted,true);assert.equal(f.attempts(),1);
  await f.run();assert.equal(f.attempts(),2);assert.equal(f.answers.at(-1),'Регистрация завершена!');
});
test('retrying policy acceptance still requires captcha proof and a live session',async()=>{
  const noProof=fixture({policyAccepted:true,captchaPending:true,captchaVerifiedAt:null});
  await noProof.run();assert.equal(noProof.attempts(),0);
  const expired=fixture({policyAccepted:true,startedAt:Date.now()-86400001});
  await expired.run();assert.equal(expired.attempts(),0);assert.equal(expired.destroyed(),1);
});
