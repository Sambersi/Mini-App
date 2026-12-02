const bonusSectorDegrees = 45;

function drawBonusDisc(disc, amounts, mega, { pegs = false } = {}) {
  disc.className = 'wheel-disc' + (mega ? ' wheel-disc--mega' : '');
  disc.style.removeProperty('transform');
  disc.replaceChildren();
  if (!Array.isArray(amounts)) return;
  for (const [index, amount] of amounts.entries()) {
    const angle = index * Math.PI / 4;
    const text = document.createElement('span');
    text.className = 'wheel-label';
    text.style.setProperty('--x', (50 + 34 * Math.sin(angle)) + '%');
    text.style.setProperty('--y', (50 - 34 * Math.cos(angle)) + '%');
    text.style.setProperty('--angle', index * bonusSectorDegrees + 'deg');
    text.textContent = BigInt(amount).toLocaleString('ru-RU') + '\nPF';
    disc.append(text);
  }
  if (pegs && !mega) {
    for (const index of amounts.keys()) {
      const angle = (index + 0.5) * Math.PI / 4;
      const peg = document.createElement('span');
      peg.className = 'wheel-peg';
      peg.style.setProperty('--x', (50 + 39.5 * Math.sin(angle)) + '%');
      peg.style.setProperty('--y', (50 - 39.5 * Math.cos(angle)) + '%');
      disc.append(peg);
    }
  }
}
