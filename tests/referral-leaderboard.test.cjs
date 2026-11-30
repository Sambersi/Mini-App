'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { createCanvas, loadImage } = require('canvas');
const { drawNickname } = require('../utils/drawNickname');

test('nickname renders both sample emoji as colored images without system emoji fonts', async () => {
  const ctx = createCanvas(100, 40).getContext('2d');
  ctx.font = '24px Arial';
  await drawNickname(ctx, '\u{1F4AB} A \u{1F525}', 0, 30, 24);
  const colored = (start, width) => {
    const pixels = ctx.getImageData(start, 0, width, 40).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 100 && pixels[i] !== pixels[i + 1]) return true;
    }
    return false;
  };
  assert.ok(colored(0, 24));
  assert.ok(colored(42, 40));
});

test('referral button uses one ranked read and sends the image with the caller’s rank', async t => {
  const calls = [];
  const fakeModules = {
    '../db': {
      getReferralLeaderboard: async id => {
        calls.push(id);
        return [
          { telegram_id: '12', username: '\u{1F4AB} Fixture \u{1F525}', referrals_count: 711, position: 1 },
          { telegram_id: '99', username: 'Test & Caller', referrals_count: 1, position: 17, disable_hyperlink: true },
        ];
      },
      getSelectedSkinFileName: async () => 'card.jpg',
    },
    '../partnerSystem': {},
    '../admin/addBalance': {},
    '../handlers/rules': {},
  };
  for (const [name, exports] of Object.entries(fakeModules)) {
    const key = require.resolve(name);
    const previous = require.cache[key];
    require.cache[key] = { id: key, filename: key, loaded: true, exports };
    t.after(() => {
      if (previous) require.cache[key] = previous;
      else delete require.cache[key];
    });
  }
  const { topReferralsHandler } = require('../handlers/referralSystem');
  const ctx = {
    from: { id: 99 },
    callbackQuery: {},
    answerCbQuery: async () => {},
    replyWithPhoto: async ({ source }, { caption, reply_markup }) => {
      calls.push('photo');
      const photo = await loadImage(source);
      const background = await loadImage(path.join(__dirname, '..', 'images', 'top_refs.jpg'));
      assert.equal(photo.width, background.width);
      assert.match(caption, /Fixture.*711/u);
      assert.match(caption, /Test &amp; Caller — 1 реферал/);
      assert.doesNotMatch(caption, /tg:\/\/user\?id=99/);
      assert.equal(reply_markup.inline_keyboard[1][0].callback_data, 'top_referrals');
    },
    reply: async () => { calls.push('fallback'); },
  };
  await topReferralsHandler(ctx);
  assert.deepEqual(calls, ['99', 'photo']);
  ctx.replyWithPhoto = async () => { throw new Error('Fixture photo failure'); };
  t.mock.method(console, 'warn', () => {});
  await topReferralsHandler(ctx);
  assert.deepEqual(calls, ['99', 'photo', '99', 'fallback']);
});
