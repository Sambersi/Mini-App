const stakePattern = /^(\d+(?:[.,]\d+)?)\s*([kк]*)$/i;

function parseStake(input) {
  const match = stakePattern.exec(String(input).trim());
  if (!match) throw new Error('❕ Некорректный формат суммы ставки.');

  const [whole, fraction = ''] = match[1].split(/[.,]/);
  const shift = match[2].length * 3;
  const digits = (whole + fraction.slice(0, shift)).replace(/^0+/, '');
  if (!digits && !/[1-9]/.test(fraction)) throw new Error('❕ Некорректная сумма ставки.');
  if (!digits) return 0;

  const zeroes = Math.max(0, shift - fraction.length);
  if (digits.length + zeroes > 16) throw new Error('❕ Слишком большая сумма ставки.');
  const amount = Number(digits + '0'.repeat(zeroes));
  if (!Number.isSafeInteger(amount)) throw new Error('❕ Слишком большая сумма ставки.');
  return amount;
}

module.exports = { parseStake };
