'use strict';

const {createHash}=require('node:crypto');
const {canonicalDecimal}=require('./projectPlayers');

async function verifySkinOwnership(source,target){
  const checks={
    skins:'id,name,file_name,rarity,price,currency_type,stock,max_stock,total_serials,is_visible_in_shop',
    user_skins:'id,user_id,skin_id,serial_number',
  };
  const result={};
  for(const [table,columns] of Object.entries(checks)){
    const sql=`SELECT ${columns} FROM ${table} ORDER BY id`;
    const sourceRows=source.prepare(sql).safeIntegers().iterate();
    const [targetRows]=await target.query(sql);
    const summarize=rows=>{
      const digest=createHash('sha256');
      let count=0;
      for(const row of rows){
        digest.update(JSON.stringify(Object.entries(row).map(([field,value])=>
          field==='price'?canonicalDecimal(value):value===null?null:String(value)))+'\n');
        count++;
      }
      return {count,sha256:digest.digest('hex')};
    };
    const expected=summarize(sourceRows),actual=summarize(targetRows);
    if(expected.count!==actual.count||expected.sha256!==actual.sha256){
      throw Object.assign(new Error('Skin projection differs from the source snapshot'),{code:'SKIN_PROJECTION_MISMATCH',details:{table,expected,actual}});
    }
    result[table]=actual.count;
  }
  return result;
}

module.exports={verifySkinOwnership};
