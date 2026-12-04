'use strict';
const {mintSkin, skinOperationHash, fail, json} = require('./skinLedger');
function createSkinSecretGift(runtime, {inventory, runTransaction}) {
  return async ({playerId, operationKey}) => {
    if (!/^[A-Za-z0-9:_-]{1,100}$/.test(operationKey || '')) fail('OPERATION_KEY_INVALID');
    playerId = String(playerId); const key = 'skin-gift:' + operationKey, hash = skinOperationHash({playerId, kind: 'skin-gift'});
    return runTransaction(async () => {
      await runtime.execute('INSERT INTO wallet_operations(operation_key,request_hash) VALUES (?,?) ON DUPLICATE KEY UPDATE operation_key=VALUES(operation_key)', [key, hash]);
      const receipt = await runtime.one('SELECT * FROM wallet_operations WHERE operation_key=? FOR UPDATE', [key]);
      if (receipt.request_hash !== hash) fail('OPERATION_KEY_CONFLICT');
      if (receipt.result_json) return json(receipt.result_json);
      const remaining = await inventory.adjustInventory({playerId, item: 'secret_gifts', delta: -1, operationKey: key});
      const skins = await runtime.many('SELECT id,name,file_name FROM skins WHERE other_sources=1 AND issued_count<issue_limit ORDER BY id FOR UPDATE');
      if (!skins.length) fail('SKIN_OUT_OF_STOCK');
      const skin = skins[Math.floor(Math.random() * skins.length)];
      const minted = await mintSkin(runtime.currentExecutor(), {playerId, skinId: skin.id, source: 'secret-gift', key: 'mint:' + key});
      const result = {...minted, skin, remaining: remaining.quantity};
      await runtime.execute('UPDATE wallet_operations SET result_json=? WHERE operation_key=?', [JSON.stringify(result), key]);
      return result;
    });
  };
}
module.exports = {createSkinSecretGift};
