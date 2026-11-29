'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createMysqlApi,getApiCoverage,assertApiComplete}=require('../src/db/api');
const {runStartupChecks}=require('../src/startupChecks');
test('incomplete API refuses activation instead of falling back to SQLite for missing functions',()=>{
  const api=createMysqlApi({}),coverage=getApiCoverage(api);
  assert.ok(coverage.implemented.includes('getUserById'));assert.ok(coverage.missing.length>0);
  assert.deepEqual(coverage.missingRuntime,['awardPrizeToUser','deleteUserAccount']);
  assert.throws(()=>assertApiComplete(api),{code:'MYSQL_API_INCOMPLETE',missing:coverage.missingRuntime});
  const withoutSettlement={...api,settleDoubleRound:undefined};
  assert.throws(()=>assertApiComplete(withoutSettlement),error=>error.missing.includes('settleDoubleRound'));
  assert.doesNotThrow(()=>assertApiComplete(api,{deferOptionalFeatures:true}));
  assert.throws(()=>assertApiComplete(withoutSettlement,{deferOptionalFeatures:true}),error=>error.missing.includes('settleDoubleRound'));
});
test('a MySQL feature flag cannot start a partially migrated runtime',async()=>{
  await assert.rejects(runStartupChecks({env:{DB_BACKEND:'mysql'},log:()=>{},snapshot:async()=>assert.fail('Readiness must be checked before touching data')}),{code:'MYSQL_API_INCOMPLETE'});
});
