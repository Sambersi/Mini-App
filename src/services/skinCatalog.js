'use strict';

const {RARITIES, fail, mintSkin, skinAudit} = require('./skinLedger');
const {isTechAdmin} = require('./techAccounts');
const integer = (value, {zero = true} = {}) => {
  if ((typeof value === 'number' && !Number.isSafeInteger(value)) || !/^\d{1,19}$/.test(String(value)) || BigInt(value) > 9223372036854775807n || (!zero && BigInt(value) === 0n)) fail('AMOUNT_INVALID');
  return String(BigInt(value));
};
function authorizeSkinAdmin(actor) {if (!isTechAdmin(actor)) fail('FORBIDDEN');}
function createSkinCatalog(runtime, {runTransaction}) {
  const executor = () => runtime.currentExecutor();
  return {
    async getSelectedSkinInstance(playerId) {
      const row = await runtime.one("SELECT u.id FROM player_preferences p JOIN user_skins u ON u.user_id=p.player_id AND u.skin_id=p.selected_skin_id AND u.state<>'destroyed' WHERE p.player_id=? ORDER BY CASE WHEN u.id=p.selected_instance_id THEN 0 ELSE 1 END,u.id LIMIT 1", [String(playerId)]);
      return row ? String(row.id) : null;
    },
    async selectSkinInstance(playerId, instanceId) {
      return runTransaction(async () => {
        if (!await runtime.one('SELECT telegram_id FROM players WHERE telegram_id=? AND archived_at_ms IS NULL FOR UPDATE', [String(playerId)])) fail('PLAYER_MISSING');
        const instance = await runtime.one("SELECT id,skin_id FROM user_skins WHERE id=? AND user_id=? AND state<>'destroyed' FOR UPDATE", [integer(instanceId, {zero: false}), String(playerId)]);
        if (!instance) fail('SKIN_NOT_OWNED');
        await runtime.execute('UPDATE player_preferences SET selected_skin_id=?,selected_instance_id=? WHERE player_id=?', [instance.skin_id, instance.id, String(playerId)]);
        await skinAudit(executor(), {actor: playerId, action: 'activate', entity: 'instance', id: instance.id});
        return {success: true};
      });
    },
    async awardContainerSkin(playerId, rarity, type) {
      if (!RARITIES.includes(rarity) || ![1, 2, 3].includes(Number(type))) fail('SKIN_INVALID');
      return runTransaction(async () => {
        const candidates = await runtime.many("SELECT id,name FROM skins WHERE rarity=? AND FIND_IN_SET(?,drop_sources)>0 AND issued_count<issue_limit ORDER BY id FOR UPDATE", [rarity, String(type)]);
        if (!candidates.length) {
          const setting = await runtime.one('SELECT compensation_pf FROM skin_rarity_settings WHERE rarity=?', [rarity]);
          await skinAudit(executor(), {actor: playerId, action: 'container_compensation', entity: 'rarity', id: rarity, details: {type, amount: String(setting.compensation_pf)}});
          return {compensationPF: String(setting.compensation_pf)};
        }
        const skin = candidates[Math.floor(Math.random() * candidates.length)];
        const minted = await mintSkin(executor(), {playerId, skinId: skin.id, source: 'container:' + type});
        return {...minted, name: skin.name};
      });
    },
    async getSkinCatalog({admin = false, actor} = {}) {
      if (admin) authorizeSkinAdmin(actor);
      const skins = await runtime.many("SELECT s.*,(SELECT COUNT(*) FROM user_skins u WHERE u.skin_id=s.id AND u.state<>'destroyed') AS circulating,(SELECT COUNT(*) FROM user_skins u WHERE u.skin_id=s.id AND u.state='reserved') AS reserved FROM skins s ORDER BY s.id");
      return {skins: skins.map(skin => ({...skin, price: String(skin.price).replace(/\.0+$/, '')})), rarities: await runtime.many('SELECT * FROM skin_rarity_settings ORDER BY compensation_pf')};
    },
    async getSkinInstances(playerId) {
      return runtime.many("SELECT u.id AS instance_id,u.serial_number,u.state,u.reserved_by,u.market_frozen,s.* FROM user_skins u JOIN skins s ON s.id=u.skin_id WHERE u.user_id=? AND u.state<>'destroyed' ORDER BY u.id", [String(playerId)]);
    },
    async saveSkinType(actor, input) {
      authorizeSkinAdmin(actor);
      if (!input || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 || !RARITIES.includes(input.rarity)) fail('SKIN_INVALID');
      if (!['PF', 'DF'].includes(input.currency_type) || typeof input.file_name !== 'string' || !/^[\p{L}\p{N}_.-]+$/u.test(input.file_name)) fail('SKIN_INVALID');
      const limit = integer(input.issue_limit), price = integer(input.price);
      const sources = [...new Set(String(input.drop_sources || '').split(',').filter(Boolean))];
      if (sources.some(source => !['1', '2', '3'].includes(source))) fail('SKIN_INVALID');
      const layout = input.layout || {card: {x: 361, y: 191, width: 1198, height: 698}, name: {x: 415, y: 300}, number: {x: 415, y: 808}, fontSize: 60};
      for (const point of [layout.card, layout.name, layout.number]) {
        if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1920 || point.y < 0 || point.y > 1080) fail('SKIN_LAYOUT_INVALID');
      }
      if (!Number.isFinite(layout.fontSize) || layout.fontSize < 8 || layout.fontSize > 120 || !Number.isFinite(layout.card.width) || !Number.isFinite(layout.card.height) || layout.card.width <= 0 || layout.card.height <= 0 || layout.card.x + layout.card.width > 1920 || layout.card.y + layout.card.height > 1080) fail('SKIN_LAYOUT_INVALID');
      return runTransaction(async () => {
        const old = input.id ? await runtime.one('SELECT * FROM skins WHERE id=? FOR UPDATE', [input.id]) : null;
        if (input.id && (!old || String(old.revision) !== String(input.revision))) fail('REVISION_CHANGED');
        if (old && BigInt(limit) < BigInt(old.issued_count)) fail('ISSUE_LIMIT_BELOW_ISSUED');
        const values = [input.name.trim(), String(input.description || '').slice(0, 2000), input.file_name, input.rarity, price, input.currency_type,
          limit, limit, String(BigInt(limit) - BigInt(old?.issued_count || 0)), Boolean(input.is_visible_in_shop), Boolean(input.shop_enabled), Boolean(input.market_enabled), sources.join(','), Boolean(input.other_sources), JSON.stringify(layout)];
        let id = input.id;
        if (old) {
          await runtime.execute('UPDATE skins SET name=?,description=?,file_name=?,rarity=?,price=?,currency_type=?,issue_limit=?,max_stock=?,stock=?,is_visible_in_shop=?,shop_enabled=?,market_enabled=?,drop_sources=?,other_sources=?,layout_json=?,revision=revision+1 WHERE id=?', [...values, id]);
        } else {
          const result = await runtime.execute('INSERT INTO skins(name,description,file_name,rarity,price,currency_type,issue_limit,max_stock,stock,is_visible_in_shop,shop_enabled,market_enabled,drop_sources,other_sources,layout_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', values);
          id = String(result.lastInsertRowid);
        }
        await skinAudit(executor(), {actor, action: old ? 'type_edit' : 'type_create', id, details: {before: old || null, after: {...input, layout}}});
        return {id};
      });
    },
    async saveSkinRarity(actor, rarity, values) {
      authorizeSkinAdmin(actor);
      if (!RARITIES.includes(rarity)) fail('SKIN_INVALID');
      const fields = ['compensation_pf', 'pf_min', 'pf_max', 'df_min', 'df_max'];
      const amounts = fields.map(field => integer(values[field], {zero: field === 'compensation_pf'}));
      if (BigInt(amounts[1]) > BigInt(amounts[2]) || BigInt(amounts[3]) > BigInt(amounts[4])) fail('AMOUNT_INVALID');
      return runTransaction(async () => {
        const old = await runtime.one('SELECT * FROM skin_rarity_settings WHERE rarity=? FOR UPDATE', [rarity]);
        if (String(old.revision) !== String(values.revision)) fail('REVISION_CHANGED');
        await runtime.execute('UPDATE skin_rarity_settings SET compensation_pf=?,pf_min=?,pf_max=?,df_min=?,df_max=?,revision=revision+1 WHERE rarity=?', [...amounts, rarity]);
        await skinAudit(executor(), {actor, action: 'rarity_edit', entity: 'rarity', id: rarity, details: {before: old, after: values}});
      });
    },
    async getSkinAudit(actor, {before = '9223372036854775807', entity, id} = {}) {
      authorizeSkinAdmin(actor);
      const conditions = ['id<?'], params = [integer(before)];
      if (entity) {conditions.push('entity_type=?'); params.push(entity);}
      if (id) {conditions.push('entity_id=?'); params.push(String(id));}
      return runtime.many('SELECT * FROM skin_market_audit WHERE ' + conditions.join(' AND ') + ' ORDER BY id DESC LIMIT 100', params);
    },
    async recordSkinUpload(actor, details) {
      authorizeSkinAdmin(actor);
      await skinAudit(executor(), {actor, action: 'image_upload', entity: 'image', id: details.hash, details});
    },
  };
}
module.exports = {createSkinCatalog, integer, authorizeSkinAdmin};
