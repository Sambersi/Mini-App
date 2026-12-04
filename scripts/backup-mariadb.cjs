'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {Readable,Writable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {createGzip,createGunzip}=require('node:zlib');
const quote=name=>'`'+name.replace(/`/g,'``')+'`';
const binaryTypes=new Set(['binary','varbinary','tinyblob','blob','mediumblob','longblob']);
const textTypes=new Set(['char','varchar','tinytext','text','mediumtext','longtext','enum','set','json']);
const numericTypes=new Set(['tinyint','smallint','mediumint','int','bigint','decimal','float','double']);
const temporalTypes=new Set(['date','datetime','timestamp','time','year']);
const fail=code=>{throw Object.assign(Error(code),{code});};

async function dump(connection,directory){
  fs.mkdirSync(directory,{mode:0o700});
  const counts={};
  const file=path.join(directory,'database.sql.gz');
  const partial=file+'.partial';
  const checksum=createHash('sha256');
  const original=createHash('sha256');
  async function* statements(){
    yield "SET SESSION time_zone='+00:00';\nSET SESSION FOREIGN_KEY_CHECKS=0;\nSET SESSION sql_mode='NO_AUTO_VALUE_ON_ZERO';\n";
    const [tables]=await connection.query("SELECT TABLE_NAME AS name,ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME");
    const [columns]=await connection.query("SELECT TABLE_NAME AS tab,COLUMN_NAME AS name,DATA_TYPE AS kind,EXTRA AS extra FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION");
    const [triggers]=await connection.query('SHOW TRIGGERS');
    const [primary]=await connection.query("SELECT TABLE_NAME AS tab,COLUMN_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND INDEX_NAME='PRIMARY' ORDER BY TABLE_NAME,SEQ_IN_INDEX");
    if(!tables.length||tables.some(t=>t.engine!=='InnoDB')||triggers.length)fail('BACKUP_UNSUPPORTED_SCHEMA');
    for(const {name} of tables){
      const table=quote(name);
      const [[definition]]=await connection.query('SHOW CREATE TABLE '+table);
      yield definition['Create Table']+';\n';
      const fields=columns.filter(col=>col.tab===name&&!/GENERATED/i.test(col.extra));
      if(!fields.length||fields.some(col=>!binaryTypes.has(col.kind)&&!textTypes.has(col.kind)&&!numericTypes.has(col.kind)&&!temporalTypes.has(col.kind)))fail('BACKUP_UNSUPPORTED_TYPE');
      const sql=fields.map((col,index)=>'HEX('+ (binaryTypes.has(col.kind)?quote(col.name):'CAST('+quote(col.name)+' AS CHAR CHARACTER SET utf8mb4)')+') AS c'+index);
      const prefix='INSERT INTO '+table+' ('+fields.map(col=>quote(col.name)).join(',')+') VALUES (';
      const keys=primary.filter(col=>col.tab===name).map(col=>col.name);
      let count=0,cursor;
      while(true){
      const where=cursor&&keys.length?' WHERE ('+keys.map(quote).join(',')+')>('+keys.map(()=>'?').join(',')+')':'';
      const order=keys.length?' ORDER BY '+keys.map(quote).join(','):'';
      const extra=keys.map((key,index)=>quote(key)+' AS cursor_'+index);
      const [rows]=await connection.query('SELECT '+[...sql,...extra].join(',')+' FROM '+table+where+order+' LIMIT 1000'+(!keys.length?' OFFSET '+count:''),cursor&&keys.length?cursor:[]);
      if(!rows.length)break;
      for(const row of rows){
        const values=fields.map((col,index)=>{
          const hex=row['c'+index];
          if(hex===null)return 'NULL';
          if(typeof hex!=='string'||!/^(?:[0-9a-f]{2})*$/i.test(hex))fail('BACKUP_INVALID_VALUE');
          return binaryTypes.has(col.kind)?"X'"+hex+"'":"CONVERT(X'"+hex+"' USING utf8mb4)";
        });
        yield prefix+values.join(',')+');\n';
        count++;
      }
      cursor=keys.map((key,index)=>rows.at(-1)['cursor_'+index]);
      }
      const [[expected]]=await connection.query('SELECT COUNT(*) AS n FROM '+table);
      if(BigInt(expected.n)!==BigInt(count))fail('BACKUP_ROW_COUNT_MISMATCH');
      counts[name]=count;
    }
    yield 'SET SESSION FOREIGN_KEY_CHECKS=1;\n';
  }
  await connection.query("SET SESSION time_zone='+00:00'");
  await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  try{
    await pipeline(Readable.from(statements()),async function*(source){
      for await(const chunk of source){original.update(chunk);yield chunk;}
    },createGzip({level:3}),async function*(source){
      for await(const chunk of source){checksum.update(chunk);yield chunk;}
    },fs.createWriteStream(partial,{flags:'wx',mode:0o600}));
  }finally{await connection.rollback();}
  const readback=createHash('sha256'),compressed=createHash('sha256');
  await pipeline(fs.createReadStream(partial),async function*(source){
    for await(const chunk of source){compressed.update(chunk);yield chunk;}
  },createGunzip(),new Writable({write(chunk,encoding,done){readback.update(chunk);done();}}));
  const sha256=checksum.digest('hex');
  if(sha256!==compressed.digest('hex')||original.digest('hex')!==readback.digest('hex'))fail('BACKUP_CHECKSUM_MISMATCH');
  fs.renameSync(partial,file);
  const manifest={sha256,bytes:fs.statSync(file).size,tables:Object.keys(counts).length,rows:Object.values(counts).reduce((total,n)=>total+n,0),counts};
  fs.writeFileSync(path.join(directory,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
  return manifest;
}
module.exports={dump};
