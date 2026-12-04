'use strict';

const {createHash, randomUUID} = require('node:crypto');
const RARITIES = ['ORDINARY', 'EPIC', 'LEGENDARY', 'EXCLUSIVE', 'EXCLUSIVE+'];
const fail = code => {throw Object.assign(new Error(code), {code});};
const json = value => typeof value === 'string' ? JSON.parse(value) : value;
const serialNumber = (type, sequence) => String(type).padStart(4, '0') + '-' + String(sequence).padStart(8, '0');

async function skinAudit(connection, {actor, action, entity = 'skin', id, key = null, details = {}}) {
  await connection.execute('INSERT INTO skin_market_audit(ts,actor_id,action,entity_type,entity_id,operation_key,details) VALUES (?,?,?,?,?,?,?)',
    [Date.now(), String(actor), action, entity, String(id), key, JSON.stringify(details)]);
}

async function mintSkin(connection, {playerId, skinId, source, actorId = playerId, key = 'mint:' + randomUUID()}) {
  const [[receipt]] = await connection.execute('SELECT * FROM skin_issuance_operations WHERE operation_key=?', [key]);
  if (receipt) {
    if (receipt.player_id !== String(playerId) || String(receipt.skin_id) !== String(skinId)) fail('OPERATION_KEY_CONFLICT');
    return json(receipt.result_json);
  }
  const [[skin]] = await connection.execute('SELECT * FROM skins WHERE id=? FOR UPDATE', [skinId]);
  if (!skin) fail('SKIN_UNAVAILABLE');
  if (source === 'shop' && (!Number(skin.is_visible_in_shop) || !Number(skin.shop_enabled))) fail('SKIN_UNAVAILABLE');
  if (source.startsWith('container:') && !String(skin.drop_sources).split(',').includes(source.split(':')[1])) fail('SKIN_UNAVAILABLE');
  if (!['shop', 'admin'].includes(source) && !source.startsWith('container:') && !Number(skin.other_sources)) fail('SKIN_UNAVAILABLE');
  if (skin.issue_limit == null || BigInt(skin.issued_count) >= BigInt(skin.issue_limit)) fail('SKIN_OUT_OF_STOCK');
  const serial = serialNumber(skin.id, BigInt(skin.total_serials || 0) + 1n);
  const [insert] = await connection.execute('INSERT INTO user_skins(user_id,skin_id,serial_number) VALUES (?,?,?)', [String(playerId), skinId, serial]);
  await connection.execute('UPDATE skins SET total_serials=total_serials+1,issued_count=issued_count+1,stock=GREATEST(issue_limit-issued_count,0) WHERE id=?', [skinId]);
  const result = {success: true, instanceId: String(insert.insertId), serial};
  await connection.execute('INSERT INTO skin_issuance_operations(operation_key,player_id,skin_id,instance_id,result_json) VALUES (?,?,?,?,?)', [key, String(playerId), skinId, result.instanceId, JSON.stringify(result)]);
  await skinAudit(connection, {actor: actorId, action: 'mint', entity: 'instance', id: result.instanceId, key, details: {playerId: String(playerId), skinId: String(skinId), serial, source}});
  return result;
}

async function destroySkin(connection, {playerId, skinId, instanceId, actor = playerId, key}) {
  const [rows] = await connection.execute('SELECT * FROM user_skins WHERE user_id=? AND skin_id=? AND state<>\'destroyed\'' + (instanceId ? ' AND id=?' : '') + ' FOR UPDATE',
    instanceId ? [String(playerId), skinId, instanceId] : [String(playerId), skinId]);
  if (!rows.length) fail('SKIN_NOT_OWNED');
  if (rows.length !== 1) fail('SKIN_INSTANCE_REQUIRED');
  const skin = rows[0];
  if (skin.state !== 'owned') fail('SKIN_RESERVED');
  await connection.execute("UPDATE user_skins SET state='destroyed',destroyed_ms=? WHERE id=?", [Date.now(), skin.id]);
  await skinAudit(connection, {actor, action: 'destroy', entity: 'instance', id: skin.id, key, details: {playerId, serial: skin.serial_number}});
  await clearMissingActive(connection, playerId, skinId);
}

async function clearMissingActive(connection, playerId, skinId) {
  await connection.execute("UPDATE player_preferences p SET selected_instance_id=NULL WHERE p.player_id=? AND NOT EXISTS (SELECT 1 FROM user_skins u WHERE u.id=p.selected_instance_id AND u.user_id=p.player_id AND u.state<>'destroyed')", [String(playerId)]);
  await connection.execute("UPDATE player_preferences SET selected_skin_id=NULL WHERE player_id=? AND selected_skin_id=? AND NOT EXISTS (SELECT 1 FROM user_skins WHERE user_id=? AND skin_id=? AND state<>'destroyed')", [String(playerId), skinId, String(playerId), skinId]);
}

async function retirePlayerSkins(connection, playerId, actor, key) {
  const [rows] = await connection.execute("SELECT id,serial_number,state FROM user_skins WHERE user_id=? AND state<>'destroyed' ORDER BY id FOR UPDATE", [String(playerId)]);
  if (rows.some(row => row.state === 'reserved')) fail('SKIN_RESERVED');
  await connection.execute("UPDATE user_skins SET state='destroyed',destroyed_ms=? WHERE user_id=? AND state<>'destroyed'", [Date.now(), String(playerId)]);
  await connection.execute('UPDATE player_preferences SET selected_skin_id=NULL,selected_instance_id=NULL WHERE player_id=?', [String(playerId)]);
  for (const row of rows) await skinAudit(connection, {actor, action: 'account_skin_retire', entity: 'instance', id: row.id, key, details: {playerId: String(playerId), serial: row.serial_number}});
}

function skinOperationHash(value) {return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
module.exports = {mintSkin, destroySkin, clearMissingActive, retirePlayerSkins, skinAudit, skinOperationHash, serialNumber, RARITIES, fail, json};
