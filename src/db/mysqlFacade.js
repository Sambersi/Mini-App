'use strict';

const {createMysqlApi,assertApiComplete}=require('./api');
const {openDatabaseRuntime}=require('./runtime');
const {readBoolean}=require('./mysql');
const deferredResult=()=>Promise.resolve({success:false,message:'Удаление аккаунта временно недоступно.'});

function loadMysqlFacade(env=process.env){
  const deferOptionalFeatures=readBoolean(env.MYSQL_DEFER_OPTIONAL_FEATURES,'MYSQL_DEFER_OPTIONAL_FEATURES');
  assertApiComplete(createMysqlApi({}),{deferOptionalFeatures});
  const runtime=openDatabaseRuntime(env);
  let initialization;
  const ready=()=>initialization??=runtime.initialize();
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
  const api=createMysqlApi(guarded);
  if(deferOptionalFeatures&&!api.deleteUserAccount)api.deleteUserAccount=deferredResult;
  return {
    ...api,fortuneAvailable:typeof api.awardPrizeToUser==='function',
    initializeMysqlRuntime:ready,closeMysqlRuntime:runtime.close,
  };
}

module.exports={loadMysqlFacade};
