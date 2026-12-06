'use strict';
function canManageEconomy(id, mainAdmin) {
  return Boolean(id) && (id === mainAdmin || (id === '7330982735' && String(process.env.ADMIN_IDS || '').split(',').map(value => value.trim()).includes(id)));
}
module.exports = { canManageEconomy };
