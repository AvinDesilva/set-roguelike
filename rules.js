// Pure game rules: cards, matches, scoring, shop. No DOM, so it runs in Node tests too.
(function (root) {
  'use strict';

  const CONFIG = {
    hearts: 4,
    boardSize: 12,
    minSets: 3,
    // The clock loses this many seconds every `floorsPerSqueeze` floors.
    squeezeSeconds: 3,
    floorsPerSqueeze: 3,
    minSeconds: 10,
    // From these floors on, a match only counts if it is worth this much. Upgrades
    // raise what matches are worth, so they make deep floors easier. [floor, points]
    minimums: [[9, 22], [6, 19], [3, 16]],
    // false: the next player's board stays hidden until they tap Start.
    // true: they may study it while taking the phone.
    previewDuringHandoff: false,
  };

  const BASE_SHAPES = ['circle', 'square', 'triangle'];
  const EXTRA_SHAPES = ['star', 'hexagon'];
  const COLORS = ['red', 'blue', 'gold'];
  const FILLS = ['solid', 'striped', 'outlined'];
  const COUNTS = [1, 2, 3];
  const ATTRS = ['count', 'shape', 'color', 'fill'];
  const TRAIT = { count: 'number', shape: 'shape', color: 'color', fill: 'fill' };

  const cardKey = (c) => ATTRS.map((a) => c[a]).join('-');
  const same = (cards, k) => new Set(cards.map((c) => c[k])).size === 1;

  // '' for a match, otherwise the reason it fails.
  // classic: every trait all same or all different.
  // strict: number, shape and color all different; fill is ignored.
  function why(cards, mode) {
    for (const k of mode === 'strict' ? ['count', 'shape', 'color'] : ATTRS) {
      const v = cards.map((c) => c[k]);
      const n = new Set(v).size;
      if (n === 3 || (n === 1 && mode !== 'strict')) continue;
      if (n === 1) return `All three have the same ${TRAIT[k]}.`;
      const two = v.find((x) => v.filter((y) => y === x).length === 2);
      const one = v.find((x) => x !== two);
      return k === 'count'
        ? `Check the number: two cards show ${two}, one shows ${one}.`
        : `Check the ${TRAIT[k]}: two are ${two}, one is ${one}.`;
    }
    return '';
  }
  const isSet = (cards, mode) => why(cards, mode) === '';

  function findSets(board, mode) {
    const sets = [];
    for (let i = 0; i < board.length; i++)
      for (let j = i + 1; j < board.length; j++)
        for (let k = j + 1; k < board.length; k++)
          if (isSet([board[i], board[j], board[k]], mode)) sets.push([i, j, k]);
    return sets;
  }

  function shuffle(list, rng) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  const shapesFor = (upgrades) => BASE_SHAPES.concat(EXTRA_SHAPES.filter((s) => upgrades['unlock-' + s]));
  const valuesFor = (shapes) => ({ count: COUNTS, shape: shapes, color: COLORS, fill: FILLS });

  function makeDeck(shapes) {
    const deck = [];
    for (const shape of shapes)
      for (const color of COLORS)
        for (const fill of FILLS)
          for (const count of COUNTS) deck.push({ count, shape, color, fill });
    return deck;
  }

  // Three cards that are guaranteed to match.
  function makeSet(shapes, mode, rng) {
    const cards = [{}, {}, {}];
    for (const k of ATTRS) {
      const values = shuffle(valuesFor(shapes)[k], rng);
      let pick;
      if (mode === 'strict') pick = k === 'fill' ? cards.map(() => values[Math.floor(rng() * values.length)]) : values;
      else pick = rng() < 0.5 ? [values[0], values[0], values[0]] : values;
      cards.forEach((c, i) => (c[k] = pick[i]));
    }
    return cards;
  }

  function plantBoard(shapes, mode, rng) {
    for (;;) {
      const chosen = new Map();
      for (let i = 0; i < 200 && chosen.size < CONFIG.minSets * 3; i++) {
        const trio = makeSet(shapes, mode, rng);
        if (new Set(trio.map(cardKey)).size < 3 || trio.some((c) => chosen.has(cardKey(c)))) continue;
        trio.forEach((c) => chosen.set(cardKey(c), c));
      }
      const rest = shuffle(makeDeck(shapes).filter((c) => !chosen.has(cardKey(c))), rng);
      const board = shuffle([...chosen.values(), ...rest].slice(0, CONFIG.boardSize), rng);
      if (findSets(board, mode).length >= CONFIG.minSets) return board;
    }
  }

  // Extra shapes make random matches rarer, so deals are retried until the board
  // holds enough of them, and planted by hand if luck never cooperates.
  // `counts` says whether a match is good enough for the floor; at least one must be.
  function dealBoard(shapes, mode, rng = Math.random, counts = () => true) {
    const playable = (board) => {
      const sets = findSets(board, mode);
      return sets.length >= CONFIG.minSets && sets.some((s) => counts(s.map((i) => board[i])));
    };
    const deck = makeDeck(shapes);
    for (let attempt = 0; attempt < 100; attempt++) {
      const board = shuffle(deck, rng).slice(0, CONFIG.boardSize);
      if (playable(board)) return board;
    }
    for (;;) {
      const board = plantBoard(shapes, mode, rng);
      if (playable(board)) return board;
    }
  }

  const UPGRADES = [];
  const add = (u) => UPGRADES.push({ max: 3, ...u });
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  for (const color of COLORS)
    add({ id: 'color-' + color, kind: 'card', attr: 'color', value: color, per: 4, price: 25,
      name: cap(color) + ' dye', text: `+4 for every ${color} card in your match.` });
  for (const shape of BASE_SHAPES.concat(EXTRA_SHAPES))
    add({ id: 'shape-' + shape, kind: 'card', attr: 'shape', value: shape, per: 4, price: 25,
      needs: EXTRA_SHAPES.includes(shape) ? 'unlock-' + shape : null,
      name: cap(shape) + ' charm', text: `+4 for every ${shape} card in your match.` });
  for (const fill of FILLS)
    add({ id: 'fill-' + fill, kind: 'card', attr: 'fill', value: fill, per: 3, price: 20,
      name: cap(fill) + ' polish', text: `+3 for every ${fill} card in your match.` });
  // classicOnly: in the all-different rule these would be impossible or automatic.
  const combo = (id, name, mult, price, text, test, classicOnly) =>
    add({ id, kind: 'combo', name, mult, price, text, test, classicOnly });
  combo('prism', 'Prism', 0.4, 30, 'Three different colors: +40%.', (s) => !same(s, 'color'), true);
  combo('onehue', 'One hue', 0.6, 30, 'Three cards of one color: +60%.', (s) => same(s, 'color'), true);
  combo('menagerie', 'Menagerie', 0.4, 30, 'Three different shapes: +40%.', (s) => !same(s, 'shape'), true);
  combo('echo', 'Echo', 0.6, 30, 'Three cards of one shape: +60%.', (s) => same(s, 'shape'), true);
  combo('ladder', 'Ladder', 0.4, 30, 'Cards showing 1, 2 and 3: +40%.', (s) => !same(s, 'count'), true);
  combo('spectrum', 'Full spectrum', 1.5, 45, 'All four traits different: +150%.',
    (s) => ATTRS.every((k) => new Set(s.map((c) => c[k])).size === 3));
  for (const shape of EXTRA_SHAPES)
    add({ id: 'unlock-' + shape, kind: 'unlock', value: shape, price: 35, max: 1,
      name: 'New shape: ' + shape, text: `${cap(shape)}s join your boards, worth +5 each. Matches get harder to spot.` });
  add({ id: 'hourglass', kind: 'tool', price: 30, name: 'Hourglass', text: '+8 seconds on every turn.' });
  add({ id: 'lantern', kind: 'tool', price: 25, max: 1, name: 'Lantern', text: 'Your hint lights two cards instead of one.' });
  add({ id: 'heart', kind: 'heart', price: 40, max: 99, name: 'Spare heart', text: 'Win back a lost heart.' });

  const upgradeById = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

  function scoreSet(cards, upgrades) {
    const base = 10 + 3 * ATTRS.filter((k) => !same(cards, k)).length;
    let bonus = 5 * cards.filter((c) => EXTRA_SHAPES.includes(c.shape)).length;
    let mult = 1;
    for (const [id, level] of Object.entries(upgrades)) {
      const u = upgradeById[id];
      if (!u || !level) continue;
      if (u.kind === 'card') bonus += cards.filter((c) => c[u.attr] === u.value).length * u.per * level;
      if (u.kind === 'combo' && u.test(cards)) mult += u.mult * level;
    }
    return { base, bonus, mult, total: Math.round((base + bonus) * mult) };
  }

  const priceOf = (u, upgrades) =>
    u.kind === 'heart' ? u.price : Math.round(u.price * (1 + 0.6 * (upgrades[u.id] || 0)));

  function canOffer(u, player, mode) {
    if (u.kind === 'heart') return player.hearts < CONFIG.hearts;
    if (u.classicOnly && mode === 'strict') return false;
    if (u.needs && !player.upgrades[u.needs]) return false;
    return (player.upgrades[u.id] || 0) < u.max;
  }

  const rollShop = (player, mode, rng = Math.random, size = 4) =>
    shuffle(UPGRADES.filter((u) => canOffer(u, player, mode)), rng).slice(0, size).map((u) => u.id);

  const turnSeconds = (base, floor, upgrades) =>
    Math.max(CONFIG.minSeconds,
      base - CONFIG.squeezeSeconds * Math.floor((floor - 1) / CONFIG.floorsPerSqueeze)) +
    8 * (upgrades.hourglass || 0);

  const minimumFor = (floor) => (CONFIG.minimums.find(([from]) => floor >= from) || [0, 0])[1];

  const api = {
    CONFIG, BASE_SHAPES, EXTRA_SHAPES, COLORS, FILLS, ATTRS, UPGRADES, upgradeById,
    cardKey, why, isSet, findSets, shapesFor, makeDeck, makeSet, plantBoard, dealBoard,
    scoreSet, priceOf, canOffer, rollShop, turnSeconds, minimumFor,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Rules = api;
})(this);
