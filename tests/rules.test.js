const test = require('node:test');
const assert = require('node:assert');
const R = require('../rules.js');

const card = (count, shape, color, fill) => ({ count, shape, color, fill });
const ALL = R.BASE_SHAPES.concat(R.EXTRA_SHAPES);
const seeded = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const ladder = [card(1, 'circle', 'red', 'solid'), card(2, 'square', 'red', 'solid'), card(3, 'triangle', 'red', 'solid')];

test('classic and all-different rules', () => {
  assert.ok(R.isSet(ladder, 'classic'));
  assert.strictEqual(R.why(ladder, 'strict'), 'All three have the same color.');
  const bad = [card(1, 'circle', 'red', 'solid'), card(2, 'square', 'red', 'solid'), card(3, 'square', 'red', 'solid')];
  assert.strictEqual(R.why(bad, 'classic'), 'Check the shape: two are square, one is circle.');
});

test('every board has distinct cards and enough matches', () => {
  for (const mode of ['classic', 'strict'])
    for (const shapes of [R.BASE_SHAPES, R.BASE_SHAPES.concat('star'), ALL]) {
      const rng = seeded(shapes.length + mode.length);
      for (let i = 0; i < 100; i++) {
        for (const board of [R.dealBoard(shapes, mode, rng), R.plantBoard(shapes, mode, rng)]) {
          assert.strictEqual(new Set(board.map(R.cardKey)).size, R.CONFIG.boardSize);
          assert.ok(R.findSets(board, mode).length >= R.CONFIG.minSets);
        }
      }
    }
});

test('a match scores chips times mult, raised by upgrades', () => {
  const score = (u) => R.scoreSet(ladder, u);
  assert.deepStrictEqual([score({}).chips, score({}).mult, score({}).total], [15, 2, 30]);
  assert.strictEqual(score({ 'color-red': 1 }).total, 48);
  assert.strictEqual(score({ 'shape-circle': 2 }).total, 42);
  assert.strictEqual(score({ onehue: 1 }).total, 60);
  assert.strictEqual(score({ prism: 1 }).total, 30);
  const allDiff = [card(1, 'circle', 'red', 'solid'), card(2, 'square', 'blue', 'striped'), card(3, 'triangle', 'gold', 'outlined')];
  assert.strictEqual(R.scoreSet(allDiff, { spectrum: 1, prism: 1 }).total, 15 * 7.5 + 0.5 | 0);
});

test('the scoring steps add up to the total', () => {
  const r = R.scoreSet(ladder, { 'color-red': 2, onehue: 1, echo: 1 });
  let chips = 0;
  let mult = 0;
  for (const s of r.steps) {
    chips += s.chips || 0;
    mult = s.times ? mult * s.times : mult + (s.mult || 0);
  }
  assert.strictEqual(Math.round(chips * mult), r.total);
});

test('shop only offers what a player can use', () => {
  const player = { hearts: R.CONFIG.hearts, upgrades: { 'color-red': 3 } };
  const offers = (mode) => R.rollShop(player, mode, seeded(1), 100);
  for (const id of ['heart', 'color-red', 'shape-star']) assert.ok(!offers('classic').includes(id));
  assert.ok(offers('classic').includes('onehue'));
  assert.ok(!offers('strict').includes('onehue'));
  player.upgrades['unlock-star'] = 1;
  assert.ok(offers('classic').includes('shape-star'));
  assert.ok(R.shapesFor(player.upgrades).includes('star'));
});

test('boss floors end each act, and only one other floor per act can be skipped', () => {
  assert.deepStrictEqual([1, 4, 5, 8, 12, 16].map(R.isBoss), [false, true, false, true, true, true]);
  assert.ok(R.canSkip(2, ['clear']));
  assert.ok(!R.canSkip(4, ['clear', 'clear', 'clear']));
  assert.ok(!R.canSkip(3, ['clear', 'skip']));
  assert.ok(R.canSkip(5, ['clear', 'skip', 'clear', 'clear']));
});

test('deep floors need a more valuable match, and every board has one', () => {
  assert.deepStrictEqual([1, 3, 4, 5, 8, 9, 12, 13, 16].map(R.minimumFor), [0, 0, 30, 30, 45, 45, 60, 45, 60]);
  const rng = seeded(11);
  for (const mode of ['classic', 'strict'])
    for (let i = 0; i < 100; i++) {
      const counts = (cards) => R.scoreSet(cards, {}).total >= 60;
      const board = R.dealBoard(R.BASE_SHAPES, mode, rng, counts);
      assert.ok(R.findSets(board, mode).some((s) => counts(s.map((n) => board[n]))));
    }
});

test('the clock tightens with depth but never below the floor', () => {
  assert.strictEqual(R.turnSeconds(90, 1, {}), 90);
  assert.strictEqual(R.turnSeconds(30, 1, {}), 30);
  assert.strictEqual(R.turnSeconds(30, 4, {}), 27);
  assert.strictEqual(R.turnSeconds(15, 16, { hourglass: 1 }), 18);
});
