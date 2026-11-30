'use strict';

const { readBoolean, checkMysqlConnection, safeMysqlError } = require('./db/mysql');
const { snapshotLegacySqlite } = require('./db/legacySnapshot');
const { getRuntimeInfo } = require('./runtimeInfo');

async function runStartupChecks({ rootDir, env = process.env, log = console.log,
  probe = checkMysqlConnection, snapshot = snapshotLegacySqlite,
  importer = options => require('./migration/stageTwo').runStageTwo(options) } = {}) {
  const runtime = getRuntimeInfo(rootDir);
  log('[RELEASE] ' + JSON.stringify(runtime));
  if(env.DB_BACKEND&&env.DB_BACKEND!=='sqlite'){
    if(env.DB_BACKEND!=='mysql')throw new Error('DB_BACKEND_INVALID');
    const {loadMysqlFacade}=require('./db/mysqlFacade');
    const facade=loadMysqlFacade(env);
    try{
      await facade.initializeMysqlRuntime({applyBankMigration:true});
      log('[DATABASE] MariaDB runtime schema and activation verified.');
      return;
    }finally{await facade.closeMysqlRuntime();}
  }
  // Create a consistent host-side snapshot before legacy imports can run migrations.
  try {
    const result = await snapshot(rootDir);
    log('[SQLITE SNAPSHOT] ' + JSON.stringify(result));
  } catch (_) {
    log('[SQLITE SNAPSHOT] FAILED: preserve database.sqlite and inspect backups/migration before retrying.');
    throw new Error('SQLITE_SNAPSHOT_FAILED');
  }
  let enabled;
  try {
    enabled = readBoolean(env.MYSQL_PREFLIGHT, 'MYSQL_PREFLIGHT');
    if (enabled) {
      const result = await probe(env);
      log('[MYSQL PREFLIGHT] OK ' + JSON.stringify(result));
    } else {
      log('[MYSQL PREFLIGHT] DISABLED: set MYSQL_PREFLIGHT=true and MYSQL_* in the host .env.');
    }
  } catch (error) {
    log('[MYSQL PREFLIGHT] FAILED ' + JSON.stringify(safeMysqlError(error)));
    throw new Error('MYSQL_PREFLIGHT_FAILED');
  }
  try {
    if (readBoolean(env.MYSQL_IMPORT_SQLITE, 'MYSQL_IMPORT_SQLITE')) {
      await importer({ rootDir, env, log });
    }
  } catch (error) {
    log('[MYSQL IMPORT] FAILED ' + JSON.stringify(safeMysqlError(error)));
    throw new Error('MYSQL_IMPORT_FAILED');
  }
  try {
    if (readBoolean(env.MYSQL_FINANCE_IMPORT, 'MYSQL_FINANCE_IMPORT')) {
      await require('./migration/financeImport').runFinanceImport({ rootDir, env, log });
    }
    if (readBoolean(env.MYSQL_WALLET_CHECKS, 'MYSQL_WALLET_CHECKS')) {
      const result = await require('../scripts/check-wallets.cjs').runWalletChecks(env);
      log('[WALLET CHECKS] VERIFIED ' + JSON.stringify(result));
    }
  } catch (error) {
    log('[WALLET CHECKS] FAILED ' + JSON.stringify(safeMysqlError(error)));
    throw new Error('WALLET_CHECKS_FAILED');
  }
  log('[DATABASE] Active storage: SQLite. MariaDB import does not switch user operations.');
  return runtime;
}

module.exports = { runStartupChecks };
