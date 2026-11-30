'use strict';

const {hasPendingBets}=require('./accountReset');
const {hasBankObligations}=require('../repositories/playerBank');

function createAccountDeletion(runtime,{runTransaction,now}){
  return async function deleteUserAccount(id){
    id=String(id);
    try{
      return await runTransaction(async()=>{
        const player=await runtime.one('SELECT archived_at_ms FROM players WHERE telegram_id=? FOR UPDATE',[id]);
        if(!player)return {success:false,message:'Пользователь не найден.'};
        if(player.archived_at_ms!==null)return {success:true,alreadyArchived:true};
        if(await hasPendingBets(runtime,id))return {success:false,message:'У игрока есть незавершённые ставки.'};
        if(await hasBankObligations(runtime,id))return {success:false,message:'Сначала закройте кредит и выведите средства из банка.'};
        await runtime.execute('DELETE FROM registration_sessions WHERE user_id=?',[id]);
        await runtime.execute('UPDATE players SET archived_at_ms=? WHERE telegram_id=?',[now(),id]);
        return {success:true};
      });
    }catch(error){
      console.error('[ACCOUNT_ARCHIVE]',error.code||'FAILED');
      return {success:false,message:'Произошла ошибка при архивировании аккаунта.'};
    }
  };
}

module.exports={createAccountDeletion};
