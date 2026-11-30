'use strict';

const DAY = 86_400_000;
const TERM = 7 * DAY;
const BANK_LEVEL = 5;
const MAX_PF = 9_223_372_036_854_775_807n;

function bankError(code) {
  throw Object.assign(new Error(code), { code });
}

function parseBankAmount(value) {
  if (!/^\d{1,19}$/.test(String(value))) bankError('AMOUNT_INVALID');
  const amount = BigInt(value);
  if (amount <= 0n || amount > MAX_PF) bankError('AMOUNT_INVALID');
  return amount;
}

function interestAt(principal, bps, days = 7, roundUp = false) {
  const denominator = 70_000n;
  return (BigInt(principal) * BigInt(bps) * BigInt(days) + (roundUp ? denominator - 1n : 0n)) / denominator;
}

function taxSplit(main, card) {
  const total = main + card;
  const amount = total / 10n;
  const mainPart = amount ? amount * main / total : 0n;
  return { amount, mainPart, cardPart: amount - mainPart };
}

function bankRates(row) {
  const key = Number(row.key_bps);
  return { key, deposit: Math.max(0, key - Number(row.deposit_margin_bps)), loan: key + Number(row.loan_margin_bps) };
}

module.exports = { DAY, TERM, BANK_LEVEL, MAX_PF, bankError, parseBankAmount, interestAt, taxSplit, bankRates };
