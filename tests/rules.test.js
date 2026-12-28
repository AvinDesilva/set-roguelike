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

test('the time bonus pays for the share of the clock left', () => {
  assert.strictEqual(R.speedBonus(90000, 90000), R.CONFIG.speedBonus);
  assert.strictEqual(R.speedBonus(15000, 30000), R.speedBonus(45000, 90000));
  assert.strictEqual(R.speedBonus(-50, 30000), 0);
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

test('three charm slots: levels share one, and selling pays back half', () => {
  const upgrades = { 'color-red': 2, onehue: 1, heart: 0 };
  assert.ok(!R.slotsFull(upgrades));
  upgrades.lantern = 1;
  assert.ok(R.slotsFull(upgrades));
  assert.ok(R.needsSlot(R.upgradeById.echo, upgrades));
  assert.ok(!R.needsSlot(R.upgradeById['color-red'], upgrades));
  assert.ok(!R.needsSlot(R.upgradeById.heart, upgrades));
  assert.strictEqual(R.sellValue('color-red', upgrades), (60 + 96) / 2);
  assert.ok(R.sellBlock('unlock-star', { 'unlock-star': 1, 'shape-star': 1 }));
  assert.ok(R.sellBlock('unlock-star', { 'unlock-star': 1 }, 'shape-star'));
  assert.strictEqual(R.sellBlock('unlock-star', { 'unlock-star': 1 }), '');
  for (let seed = 1; seed < 40; seed++) {
    const offers = R.rollShop({ hearts: 4, upgrades }, 'classic', seeded(seed));
    assert.ok(offers.some((id) => upgrades[id] > 0));
  }
});

test('tricks only go from a trailing player to one ahead, one at a time', () => {
  const p = (total, more) => ({ total, hearts: 4, done: false, upgrades: {}, ...more });
  assert.strictEqual(R.rollTrick([p(100), p(70)], 1), null);
  assert.strictEqual(R.rollTrick([p(100)], 0), null);
  const t = R.rollTrick([p(100), p(200), p(50)], 2);
  assert.deepStrictEqual([t.target, t.price, t.id !== 'chew'], [1, R.CONFIG.freeTrickGap <= 150 ? 0 : 30, true]);
  assert.strictEqual(R.rollTrick([p(100), p(50)], 1).price, R.CONFIG.trickPrice);
  assert.strictEqual(R.rollTrick([p(100, { hex: { id: 'mud' } }), p(0)], 1), null);
  assert.strictEqual(R.rollTrick([p(100, { done: true }), p(0)], 1), null);
  assert.strictEqual(R.chewPick({ echo: 1, onehue: 2, 'unlock-star': 3 }), 'onehue');
});

test('the underdog bonus is for a distant last place', () => {
  const p = (total, hearts = 4) => ({ total, hearts });
  assert.ok(R.isUnderdog([p(100), p(30)], 1));
  assert.ok(!R.isUnderdog([p(100), p(50)], 1));
  assert.ok(!R.isUnderdog([p(200), p(30), p(10)], 1));
  assert.ok(!R.isUnderdog([p(30)], 0));
  assert.strictEqual(R.scoreSet(ladder, {}, true).total, 45);
});

test('each boss in a run has a different gimmick', () => {
  for (const floors of [8, 12, 16]) {
    const bosses = R.rollBosses(floors, seeded(floors));
    assert.strictEqual(new Set(bosses).size, floors / 4);
    assert.ok(bosses.every((id) => R.GIMMICKS[id]));
  }
  const upgrades = { echo: 1 };
  const players = [{ total: 100, hearts: 4, upgrades }, { total: 0, hearts: 4, upgrades: {} }];
  for (let seed = 1; seed < 30; seed++) assert.notStrictEqual(R.rollTrick(players, 1, seeded(seed), () => true).id, 'chew');
});

test('zoomies swap three pairs and lose no card', () => {
  const to = R.zoomies(12, seeded(3));
  assert.strictEqual(new Set(to).size, 12);
  assert.strictEqual(to.filter((now, was) => now !== was).length, 6);
  to.forEach((now, was) => assert.strictEqual(to[now], was));
});

test('a Double fetch board has two matches that count', () => {
  const rng = seeded(9);
  const counts = (cards) => R.scoreSet(cards, {}).total >= 60;
  for (const mode of ['classic', 'strict'])
    for (const shapes of [R.BASE_SHAPES, ALL])
      for (let i = 0; i < 25; i++) {
        const board = R.dealBoard(shapes, mode, rng, counts, 2);
        assert.ok(R.findSets(board, mode).filter((s) => counts(s.map((n) => board[n]))).length >= 2);
      }
});

test('mud always leaves a counting match in the clear', () => {
  const rng = seeded(5);
  const counts = (cards) => R.scoreSet(cards, {}).total >= 60;
  for (const mode of ['classic', 'strict'])
    for (let i = 0; i < 100; i++) {
      const board = R.dealBoard(R.BASE_SHAPES, mode, rng, counts);
      const mud = R.mudCards(board, mode, rng, counts);
      assert.strictEqual(new Set(mud).size, 3);
      assert.ok(R.findSets(board, mode).some((s) => !s.some((n) => mud.includes(n)) && counts(s.map((n) => board[n]))));
    }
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
