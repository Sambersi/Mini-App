function drawBonusDisc(disc, amounts, mega, { labels = true } = {}) {
  disc.className = 'wheel-disc' + (mega ? ' wheel-disc--mega' : '');
  disc.style.removeProperty('transform');
  disc.replaceChildren();
  if (!labels || !Array.isArray(amounts)) return;
  for (const [index, amount] of amounts.entries()) {
    const angle = index * Math.PI / 4;
    const text = document.createElement('span');
    text.className = 'wheel-label';
    text.style.setProperty('--x', (50 + 34 * Math.sin(angle)) + '%');
    text.style.setProperty('--y', (50 - 34 * Math.cos(angle)) + '%');
    text.style.setProperty('--angle', index * 45 + 'deg');
    text.textContent = BigInt(amount).toLocaleString('ru-RU') + '\nPF';
    disc.append(text);
  }
}
