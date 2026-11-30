const path = require('node:path');
const { loadImage } = require('canvas');
const { tile, columns, emoji } = require('../fonts/noto-emoji-atlas.json');

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
let atlas;

async function drawNickname(ctx, nickname, x, y, fontSize) {
  let text = '';
  for (const { segment } of graphemes.segment(nickname)) {
    const index = emoji[segment];
    if (index === undefined) {
      text += segment;
      continue;
    }

    if (text) {
      ctx.fillText(text, x, y);
      x += ctx.measureText(text).width;
      text = '';
    }
    const image = await (atlas ??= loadImage(path.join(__dirname, '..', 'fonts', 'noto-emoji-atlas.png')));
    ctx.drawImage(image, (index % columns) * tile, Math.floor(index / columns) * tile, tile, tile,
      x, y - fontSize * 0.84, fontSize, fontSize);
    x += fontSize;
  }
  if (text) ctx.fillText(text, x, y);
}

module.exports = { drawNickname };
