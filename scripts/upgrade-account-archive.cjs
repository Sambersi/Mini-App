'use strict';

require('dotenv').config({path:require('node:path').join(__dirname,'..','.env')});
const {readMysqlConfig,safeMysqlError}=require('../src/db/mysql');
const {applyAccountArchiveMigration}=require('../src/db/migrate');

async function main(){
  if(process.env.DB_BACKEND!=='mysql')throw Object.assign(new Error('MariaDB runtime required'),{code:'RUNTIME_BACKEND_MISMATCH'});
  const connection=await require('mysql2/promise').createConnection(readMysqlConfig());
  try{
    console.log('[ACCOUNT ARCHIVE SCHEMA]',await applyAccountArchiveMigration(connection));
  }finally{
    await connection.end();
  }
}

main().catch(error=>{
  console.error('[ACCOUNT ARCHIVE SCHEMA]',safeMysqlError(error).code);
  process.exitCode=1;
});
