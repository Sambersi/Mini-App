'use strict';

const { stakePattern, scaleStakeMatch } = require('../../utils/parseStake');

const limitContext = new (require('node:async_hooks').AsyncLocalStorage)();
const withWalletLimits = (limits, work) => limitContext.run(limits, work);
const CARD_LIMITS = [10000000,12000000,14000000,16000000,18000000,20000000,22000000,24000000,26000000,28000000,30000000,32000000,34000000,36000000,38000000,40000000,42000000,44000000,44000000,45000000];
const fail = code => { throw Object.assign(new Error(code), { code }); };
function cardLimit(level) { return BigInt(CARD_LIMITS[Number(level) - 1] || CARD_LIMITS[0]); }
// Effective old storage limits, rather than the larger instruction text. The
// old discrepancy could silently discard the excess after a full debit.
function mainLimit(level) {
  const limits = limitContext.getStore() || ['140000000','175000000','185000000','200000000'];
  return BigInt(limits[level >= 20 ? 3 : level >= 15 ? 2 : level >= 10 ? 1 : 0]);
}
function parseAmount(text) {
  if (typeof text !== 'string') fail('AMOUNT_INVALID');
  const value = text.trim().toLowerCase();
  if (value === 'все' || value === 'всё') return 'all';
  const match = stakePattern.exec(value);
  if (!match) fail('AMOUNT_INVALID');
  const { digits, zeroes, remainder } = scaleStakeMatch(match);
  if (!digits || remainder || digits.length + zeroes > 19) fail('AMOUNT_INVALID');
  const amount = digits + '0'.repeat(zeroes);
  if (BigInt(amount) > 9223372036854775807n) fail('AMOUNT_INVALID');
  return amount;
}
function isBanned(ban, nowSeconds) {
  return !!ban && (!Number(ban.banned_until) || nowSeconds <= Number(ban.banned_until));
}
function financePolicy({ kind, sender, recipient, senderBan, recipientBan, nowSeconds, admin = false, totalBalance = 0n }) {
  if (!sender?.card_number) fail('CARD_REQUIRED');
  if (isBanned(senderBan, nowSeconds)) fail('SENDER_BANNED');
  if (kind === 'topup') return cardLimit(sender.account_level);
  if (kind === 'withdraw') return mainLimit(sender.account_level);
  if (kind !== 'transfer') fail('FINANCE_KIND_INVALID');
  if (!recipient?.card_number) fail('RECIPIENT_CARD_REQUIRED');
  if (sender.player_id === recipient.player_id) fail('SELF_TRANSFER');
  // sendHandler checks the sender flag before performTransfer, even for admins.
  if (sender.transfers_blocked) fail('SENDER_TRANSFERS_BLOCKED');
  if (recipient.transfers_blocked || recipient.account_blocked) fail('RECIPIENT_BLOCKED');
  if (isBanned(recipientBan, nowSeconds)) fail('RECIPIENT_BANNED');
  if (!admin && totalBalance >= BigInt(sender.transfer_ceiling)) fail('TRANSFER_CEILING');
  // Old updateCardBalance always applies this cap, including admins. Debit is
  // now reduced to match the credit instead of silently destroying the excess.
  return cardLimit(recipient.account_level);
}

module.exports = { withWalletLimits, cardLimit, mainLimit, parseAmount, isBanned, financePolicy };
