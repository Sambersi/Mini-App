'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
function readMigrations() {
  const directory = path.join(__dirname, 'migrations');
  return fs.readdirSync(directory).filter(name => /^\d+-.*\.sql$/.test(name)).sort().map(name => {
    const sql = fs.readFileSync(path.join(directory, name), 'utf8').replace(/\r\n/g, '\n');
    return { version: Number(name.match(/^\d+/)[0]), sql,
      checksum: crypto.createHash('sha256').update(sql).digest('hex'),
      statements: sql.split(';').map(s => s.trim()).filter(Boolean) };
  });
}
function assertMigrationChecksums(versions,migrations) {
  for (const version of versions) {
    if (!migrations.some(m => m.version === Number(version.version) && m.checksum === version.checksum)) {
      throw Object.assign(new Error('Applied schema migration checksum differs'), { code: 'MIGRATION_SCHEMA_CHANGED' });
    }
  }
}
async function applyFoundation(connection) {
  const migrations = readMigrations();
  const expected = new Set(migrations.flatMap(m => [...m.sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(match => match[1])));
  const [existing] = await connection.query('SHOW TABLES');
  if (existing.some(row => !expected.has(Object.values(row)[0]))) {
    throw Object.assign(new Error('Target database contains unrelated tables'), { code: 'MIGRATION_TARGET_NOT_EMPTY' });
  }
  let versions = [];
  if (existing.some(row => Object.values(row)[0] === 'schema_migrations')) {
    [versions] = await connection.query('SELECT version,checksum FROM schema_migrations');
  }
  if(existing.some(row => Object.values(row)[0] === 'runtime_control')){
    const [[control]]=await connection.query('SELECT runtime_active FROM runtime_control WHERE id=1');
    if(Number(control?.runtime_active)===1){
      throw Object.assign(new Error('Import into an active runtime is forbidden'),{code:'MIGRATION_RUNTIME_ACTIVE'});
    }
  }
  assertMigrationChecksums(versions,migrations);
  for (const migration of migrations) {
    if (versions.some(v => Number(v.version) === migration.version)) continue;
    for (const statement of migration.statements) await connection.query(statement);
    await connection.query('INSERT INTO schema_migrations(version,checksum) VALUES (?,?)', [migration.version, migration.checksum]);
  }
  await connection.query('INSERT IGNORE INTO runtime_control(id, runtime_active) VALUES (1, 0)');
  const [[control]] = await connection.query('SELECT runtime_active FROM runtime_control WHERE id = 1');
  if (control.runtime_active) {
    throw Object.assign(new Error('Import into an active runtime is forbidden'), { code: 'MIGRATION_RUNTIME_ACTIVE' });
  }
}

async function applyAccountArchiveMigration(connection) {
  const migrations=readMigrations().filter(m=>m.version<=30);
  const migration=migrations.find(m=>m.version===30);
  const [[lock]]=await connection.query("SELECT GET_LOCK(CONCAT('mybot:archive:',SHA1(DATABASE())),5) AS acquired");
  if(Number(lock?.acquired)!==1)throw Object.assign(new Error('Schema migration is locked'),{code:'MIGRATION_LOCKED'});
  try{
    const [[control]]=await connection.query('SELECT runtime_active FROM runtime_control WHERE id=1');
    if(Number(control?.runtime_active)!==1){
      throw Object.assign(new Error('Target database is not activated'),{code:'RUNTIME_NOT_ACTIVE'});
    }
    const [versions]=await connection.query('SELECT version,checksum FROM schema_migrations WHERE version<=30');
    assertMigrationChecksums(versions,migrations);
    if(!migration||!migrations.filter(m=>m.version<30).every(m=>versions.some(row=>Number(row.version)===m.version))){
      throw Object.assign(new Error('Account archive requires the prior schema'),{code:'MIGRATION_SCHEMA_INCOMPLETE'});
    }
    if(versions.some(row=>Number(row.version)===30))return {version:30,alreadyApplied:true};
    for(const statement of migration.statements)await connection.query(statement);
    await connection.execute('INSERT INTO schema_migrations(version,checksum) VALUES (?,?)',[migration.version,migration.checksum]);
    return {version:30,alreadyApplied:false};
  }finally{
    await connection.query("SELECT RELEASE_LOCK(CONCAT('mybot:archive:',SHA1(DATABASE())))");
  }
}

async function applyActiveMigration(connection, version) {
  const migrations = readMigrations();
  const migration = migrations.find(item => item.version === version);
  const [[lock]] = await connection.query("SELECT GET_LOCK(CONCAT('mybot:bank:',SHA1(DATABASE())),5) AS acquired");
  if (Number(lock?.acquired) !== 1) throw Object.assign(new Error('Schema migration is locked'), { code: 'MIGRATION_LOCKED' });
  try {
    const [[control]] = await connection.query('SELECT runtime_active FROM runtime_control WHERE id=1');
    if (Number(control?.runtime_active) !== 1) throw Object.assign(new Error('Target database is not activated'), { code: 'RUNTIME_NOT_ACTIVE' });
    const [versions] = await connection.query('SELECT version,checksum FROM schema_migrations');
    assertMigrationChecksums(versions, migrations);
    if (!migration || !migrations.filter(m => m.version < version).every(m => versions.some(row => Number(row.version) === m.version))) {
      throw Object.assign(new Error('Upgrade requires the prior schema'), { code: 'MIGRATION_SCHEMA_INCOMPLETE' });
    }
    if (versions.some(row => Number(row.version) === version)) return false;
    for (const statement of migration.statements) await connection.query(statement);
    await connection.execute('INSERT INTO schema_migrations(version,checksum) VALUES (?,?)', [migration.version, migration.checksum]);
    return true;
  } finally {
    await connection.query("SELECT RELEASE_LOCK(CONCAT('mybot:bank:',SHA1(DATABASE())))");
  }
}

const applyPlayerBankMigration = connection => applyActiveMigration(connection, 31);
const applyWebBonusMigration = connection => applyActiveMigration(connection, 32);

const applyTechAccountMigration = connection => applyActiveMigration(connection, 33);

const applyBroadcastDraftMigration = connection => applyActiveMigration(connection, 34);

const applyBroadcastDeliveryMigration = connection => applyActiveMigration(connection, 35);
const applySkinCatalogMigration = connection => applyActiveMigration(connection, 36);
const applySkinMarketMigration = connection => applyActiveMigration(connection, 37);
const applySkinAdministrationMigration = connection => applyActiveMigration(connection, 38);

const applyDreamMigration = connection => applyActiveMigration(connection, 39);

const applyDreamOddsMigration = connection => applyActiveMigration(connection, 40);

const applyDreamCommitmentsMigration = connection => applyActiveMigration(connection, 41);

const applyCrashMigration = connection => applyActiveMigration(connection, 42);

const applyCrashRebetMigration = connection => applyActiveMigration(connection, 43);

module.exports = { applyCrashRebetMigration, applyCrashMigration, applyDreamCommitmentsMigration, applyDreamOddsMigration, applyDreamMigration, applySkinCatalogMigration, applySkinMarketMigration, applySkinAdministrationMigration, applyBroadcastDeliveryMigration, applyBroadcastDraftMigration, applyTechAccountMigration, applyFoundation, applyAccountArchiveMigration, applyPlayerBankMigration, applyWebBonusMigration };
