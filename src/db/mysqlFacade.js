'use strict';

const {createMysqlApi,assertApiComplete}=require('./api');
const {openDatabaseRuntime}=require('./runtime');

function loadMysqlFacade(env=process.env){
  assertApiComplete(createMysqlApi({}));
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
  return {...createMysqlApi(guarded),initializeMysqlRuntime:ready,closeMysqlRuntime:runtime.close};
}

module.exports={loadMysqlFacade};
