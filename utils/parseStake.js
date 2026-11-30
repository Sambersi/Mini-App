const stakePattern = /^(\d+(?:[.,]\d+)?)\s*([kк]*)$/i;

function scaleStakeMatch(match) {
  const [whole, fraction = ''] = match[1].split(/[.,]/);
  const shift = match[2].length * 3;
  return {
    digits: (whole + fraction.slice(0, shift)).replace(/^0+/, ''),
    zeroes: Math.max(0, shift - fraction.length),
    remainder: /[1-9]/.test(fraction.slice(shift)),
  };
}

function parseStake(input) {
  const match = stakePattern.exec(String(input).trim());
  if (!match) throw new Error('❕ Некорректный формат суммы ставки.');

  const { digits, zeroes, remainder } = scaleStakeMatch(match);
  if (!digits && !remainder) throw new Error('❕ Некорректная сумма ставки.');
  if (!digits) return 0;

  if (digits.length + zeroes > 16) throw new Error('❕ Слишком большая сумма ставки.');
  const amount = Number(digits + '0'.repeat(zeroes));
  if (!Number.isSafeInteger(amount)) throw new Error('❕ Слишком большая сумма ставки.');
  return amount;
}

module.exports = { parseStake, stakePattern, scaleStakeMatch };
