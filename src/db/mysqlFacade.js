'use strict';

const {createMysqlApi,assertApiComplete}=require('./api');
const {openDatabaseRuntime}=require('./runtime');
const {readBoolean}=require('./mysql');

function loadMysqlFacade(env=process.env){
  const deferOptionalFeatures=readBoolean(env.MYSQL_DEFER_OPTIONAL_FEATURES,'MYSQL_DEFER_OPTIONAL_FEATURES');
  assertApiComplete(createMysqlApi({}),{deferOptionalFeatures});
  const runtime=openDatabaseRuntime(env);
  let initialization;
  const ready=options=>initialization??=runtime.initialize(options);
  const afterReady=method=>async(...args)=>{
    await ready();
    return runtime[method](...args);
  };
  const guarded={
    one:afterReady('one'),many:afterReady('many'),execute:afterReady('execute'),
    transaction:afterReady('transaction'),inTransaction:runtime.inTransaction,
    currentExecutor(){
      return {async execute(...args){
        await ready();
        return runtime.currentExecutor().execute(...args);
      }};
    },
  };
  const testBonusInterval = env.WEB_BONUS_TEST_INTERVAL === 'true' &&
    env.MYSQL_HOST === '127.0.0.1' && env.MYSQL_DATABASE === 'mybot_double_checks';
  const api = createMysqlApi(guarded, {
    mainAdmin: env.MAIN_ADMIN,
    webBonusIntervalMs: testBonusInterval ? 10000 : undefined,
  });
  return {
    ...api,fortuneAvailable:typeof api.awardPrizeToUser==='function',
    initializeMysqlRuntime:ready,closeMysqlRuntime:runtime.close,
  };
}

module.exports={loadMysqlFacade};
