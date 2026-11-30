'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

test('Double and Dice parse each Latin or Cyrillic K as three zeroes', async t => {
  const cases = [
    ['1k', 1000], ['1K', 1000], ['1к', 1000], ['1К', 1000],
    ['2kК', 2_000_000], ['1,5 k', 1500], ['1.001К', 1001],
    ['1KкKк', 1_000_000_000_000],
  ];
  const accepted = [];
  const stubs = new Map([
    [require.resolve('../db'), {
      isDoubleChat: async () => true,
      getUserById: async () => ({ username: 'Fixture', balance: 2_000_000_000_000 }),
    }],
    [require.resolve('../games/doubleGame'), {
      doubleGame: {
        round: { hash: 'fixture', endTime: Date.now() + 60_000 },
        handleBet: async (...args) => { accepted.push(args); return { success: true }; },
      },
    }],
  ]);
  for (const [path, exports] of stubs) {
    const previous = require.cache[path];
    require.cache[path] = { id: path, filename: path, loaded: true, exports };
    t.after(() => {
      if (previous) require.cache[path] = previous;
      else delete require.cache[path];
    });
  }
  const { doubleStakeCommand, doubleHandler, parseBetAmount: parseDouble } = require('../handlers/double');
  const { parseBetAmount: parseDice } = require('../games/diceGame');

  for (const [index, [input, expected]] of cases.entries()) {
    const command = '2 ' + input;
    assert.match(command, doubleStakeCommand);
    assert.equal(parseDice(input), expected);
    await doubleHandler({
      chat: { id: -1 },
      from: { id: index + 1 },
      message: { text: command },
      update: { update_id: index + 100 },
      reply: () => {},
    });
    assert.equal(accepted.length, index + 1);
    assert.equal(accepted[index][3], expected);
  }
  assert.equal(parseDouble('всё', '', 1234), 1234);
  assert.match('game 1K', doubleStakeCommand);
  for (const input of ['1kk2', '1,2.3k', '0k', '1kkkkkk']) {
    assert.throws(() => parseDice(input));
    assert.throws(() => parseDouble(input, '', 1234));
  }
});
