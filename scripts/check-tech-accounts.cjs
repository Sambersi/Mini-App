'use strict';
const assert = require('node:assert/strict');

async function checkTechAccounts(api, connection) {
  const previous = process.env.ADMIN_IDS;
  process.env.ADMIN_IDS = '91001,91002';
  try {
    for (const id of ['91001', '91002', '91003']) await api.createUserOrUpdate({id, first_name: 'Fixture'});
    await connection.query('UPDATE players SET registered=1');
    await connection.query("UPDATE wallets SET balance=123 WHERE player_id='91003'");
    await connection.query("UPDATE inventory_balances SET quantity=7 WHERE player_id='91003'");
    await connection.query("INSERT INTO role_catalog(id,name,priority) VALUES (9,'Fixture',1)");
    await connection.query("INSERT INTO player_roles(player_id,role_id,role_order) VALUES ('91003',9,0)");
    await connection.query("INSERT INTO skins(id,name,file_name,price,currency_type,rarity) VALUES (9,'Fixture','fixture.png',1,'PF','Fixture')");
    await connection.query("INSERT INTO user_skins(user_id,skin_id,serial_number) VALUES ('91003',9,'fixture-serial')");
    await connection.query("UPDATE player_statistics SET double_wins=10 WHERE player_id='91003'");
    const action = (name, keep = [], key = name) => api.performTechAccountAction({actorId: '91001', playerId: '91003', action: name, keep, operationKey: key});
    const old = (await api.getUserById('91003')).numeric_id;
    await connection.query("INSERT INTO telegram_payments(charge_hash,request_hash,player_id,stars,currency,created_ms) VALUES (SHA2('fixture-charge',256),SHA2('fixture-request',256),'91003',1,'XTR',1)");
    const results=await Promise.all([action('currencies',[],'parallel'),action('currencies',[],'parallel')]);
    assert.ok(results.every(result=>result.success));
    assert.equal((await action('statistics',[],'stat-only')).success,true);
    assert.equal((await api.performTechAccountAction({actorId: '91003', playerId: '91002', action: 'delete', operationKey: 'unauthorized'})).success, false);
    assert.equal((await action('reset', ['statuses', 'items', 'skins'])).success, true);
    const player = await api.getUserById('91003');
    assert.equal(player.numeric_id, old);
    assert.deepEqual(await api.getUserStatuses('91003'), ['Fixture']);
    assert.equal(player.candy, 7);
    assert.equal(player.double_wins, 0);
    assert.deepEqual(await api.getDiceStatisticsRows('91003'), []);
    assert.equal(player.balance, 0);
    assert.equal(player.is_registered, 1);
    assert.equal((await connection.query("SELECT * FROM user_skins WHERE user_id='91003'"))[0].length, 1);
    assert.equal((await action('reset', ['statuses', 'items', 'skins'])).success, true);
    await connection.query("UPDATE players SET archived_at_ms=1 WHERE telegram_id='91003'");
    assert.ok(await api.getPlayerByAnyIdPm(String(old)));
    assert.equal((await action('delete')).success, true);
    assert.equal((await connection.query("SELECT * FROM players WHERE telegram_id='91003'"))[0].length, 0);
    assert.ok(await api.getUserById('91002'));
    assert.equal((await api.updateNumericId((await api.getUserById('91002')).numeric_id, old, '91002')).success, false);
    assert.equal((await connection.query("SELECT * FROM telegram_payments WHERE player_id='91003'"))[0].length,1);
    assert.equal((await action('delete')).success, true);
    await assert.rejects(api.createUserOrUpdate({id: '91003', first_name: 'Fixture'}), {code: 'PLAYER_ARCHIVED'});
    assert.ok((await connection.query("SELECT * FROM wallet_entries WHERE player_id='91003'"))[0].length > 0);
    console.log('TECH_ACCOUNTS_MARIADB passed');
  } finally {
    if (previous === undefined) delete process.env.ADMIN_IDS;
    else process.env.ADMIN_IDS = previous;
  }
}
module.exports = {checkTechAccounts};
