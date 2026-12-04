'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('donator cards scale the template crop for high-resolution skins in every podium position', async t => {
  const dbFile = require.resolve('../db'), oldDb = require.cache[dbFile];
  const canvasFile = require.resolve('canvas'), canvas = require('canvas');
  const oldCanvas = require.cache[canvasFile].exports;
  const crops = [];
  let filename = 'blue_t.png';
  let layout;
  require.cache[dbFile] = {id: dbFile, filename: dbFile, loaded: true, exports: {
    getUserById: async () => ({username: 'Fixture', selected_skin_id: layout ? 1 : null}),
    getSkinById: async () => ({layout_json: layout && JSON.stringify(layout)}),
    getSelectedSkinFileName: async () => filename,
    getCardDetails: async () => ({card_number: '0000 0000 0000 0000'}),
  }};
  require.cache[canvasFile].exports = {...canvas, createCanvas(...args) {
    const result = canvas.createCanvas(...args), ctx = result.getContext('2d');
    const draw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (...values) => {
      if (values.length === 9) crops.push(values.slice(1));
      return draw(...values);
    };
    return result;
  }};
  const rendererFile = require.resolve('../handlers/donationStats');
  delete require.cache[rendererFile];
  t.after(() => {
    if (oldDb) require.cache[dbFile] = oldDb; else delete require.cache[dbFile];
    require.cache[canvasFile].exports = oldCanvas;
    delete require.cache[rendererFile];
  });
  const {generateTopDonatorsImage} = require('../handlers/donationStats');
  const players = [1, 2, 3].map(id => ({id: String(id), username: 'Fixture'}));
  const output = await generateTopDonatorsImage(players);
  try {
    assert.equal(crops.length, 3);
    for (const crop of crops) assert.deepEqual(crop.slice(0, 4), [722, 382, 2396, 1396]);
    assert.ok(fs.statSync(output).size > 0);
    if (process.env.DONATOR_RENDER_PREVIEW) fs.copyFileSync(output, 'temp/donator-render-preview.png');
  } finally { fs.unlinkSync(output); }
  crops.length = 0;
  filename = 'map_chan_tokyo.png';
  const normal = await generateTopDonatorsImage(players);
  try {
    assert.equal(crops.length, 3);
    for (const crop of crops) assert.deepEqual(crop.slice(0, 4), [361, 191, 1198, 698]);
  } finally { fs.unlinkSync(normal); }
  crops.length = 0;
  layout = {card: {x: 300, y: 100, width: 1000, height: 700}, name: {x: 350, y: 200}, number: {x: 350, y: 700}, fontSize: 50};
  const custom = await generateTopDonatorsImage(players);
  try {
    assert.equal(crops.length, 3);
    for (const crop of crops) assert.deepEqual(crop.slice(0, 4), [300, 100, 1000, 700]);
  } finally {fs.unlinkSync(custom);}
});
