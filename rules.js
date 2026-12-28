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
    // A run is split into acts. The last floor of each is a boss floor, which can't be
    // skipped, and at most one other floor per act can be.
    floorsPerAct: 4,
    // What a match must be worth to count, per act: [normal floors, boss floor].
    // Upgrades raise what matches are worth, so they make deep floors easier.
    // Keep these at 60 or less, the best a match can score without upgrades.
    minimums: [[0, 30], [30, 45], [45, 60], [45, 60]],
    // Every card in a match is worth this many chips before upgrades.
    cardChips: 5,
    // Heart refills aside, a player can hold this many charms. Levels share a slot.
    charmSlots: 3,
    // Catch-up, multiplayer only. `gap` is how many points behind the player is.
    // Trick for sale against whoever is ahead by `trickGap`; free at `freeTrickGap`.
    trickGap: 40,
    freeTrickGap: 120,
    trickPrice: 30,
    // Last place and this far behind the leader: bonus mult on every match.
    underdogGap: 60,
    underdogMult: 1,
    // With the time bonus on, the most a match can earn for speed.
    speedBonus: 20,
    // Boss gimmicks, in seconds.
    darkEvery: 4,
    zoomEvery: 8,
    fuseCost: 10,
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
  // `counts` says whether a match is good enough for the floor; at least `want` must be.
  function dealBoard(shapes, mode, rng = Math.random, counts = () => true, want = 1) {
    const playable = (board) => {
      const sets = findSets(board, mode);
      return sets.length >= CONFIG.minSets && sets.filter((s) => counts(s.map((i) => board[i]))).length >= want;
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
  // Each charm is a piece of pet gear from the future. Ids stay plain for saved games.
  const DYES = { red: 'Laser dot', blue: 'Plasma frisbee', gold: 'Quantum kibble' };
  const TAGS = { circle: 'Hover ball', square: 'Warp box', triangle: 'Cyber cheese', star: 'Star treat', hexagon: 'Nano honeycomb' };
  const POLISH = { solid: 'Chrome bone', striped: 'Neon yarn', outlined: 'Bubble ring' };
  for (const color of COLORS)
    add({ id: 'color-' + color, kind: 'card', attr: 'color', value: color, per: 3, price: 60,
      name: DYES[color], text: `+3 chips for every ${color} card in your match.` });
  for (const shape of BASE_SHAPES.concat(EXTRA_SHAPES))
    add({ id: 'shape-' + shape, kind: 'card', attr: 'shape', value: shape, per: 3, price: 60,
      needs: EXTRA_SHAPES.includes(shape) ? 'unlock-' + shape : null,
      name: TAGS[shape], text: `+3 chips for every ${shape} card in your match.` });
  for (const fill of FILLS)
    add({ id: 'fill-' + fill, kind: 'card', attr: 'fill', value: fill, per: 2, price: 48,
      name: POLISH[fill], text: `+2 chips for every ${fill} card in your match.` });
  // classicOnly: in the all-different rule these would be impossible or automatic.
  const combo = (id, name, mult, price, text, test, classicOnly) =>
    add({ id, kind: 'combo', name, mult, price, text, test, classicOnly });
  combo('prism', 'Holo feathers', 1, 70, 'Three different colors: +1 mult.', (s) => !same(s, 'color'), true);
  combo('onehue', 'Chameleon chip', 2, 70, 'Three cards of one color: +2 mult.', (s) => same(s, 'color'), true);
  combo('menagerie', 'Treat dispenser', 1, 70, 'Three different shapes: +1 mult.', (s) => !same(s, 'shape'), true);
  combo('echo', 'Sonar squeaker', 2, 70, 'Three cards of one shape: +2 mult.', (s) => same(s, 'shape'), true);
  combo('ladder', 'Anti-grav cat tree', 1, 70, 'Cards showing 1, 2 and 3: +1 mult.', (s) => !same(s, 'count'), true);
  add({ id: 'spectrum', kind: 'combo', name: 'Galaxy aquarium', times: 0.5, price: 110,
    text: 'All four traits different: ×1.5 mult.',
    test: (s) => ATTRS.every((k) => new Set(s.map((c) => c[k])).size === 3) });
  for (const shape of EXTRA_SHAPES)
    add({ id: 'unlock-' + shape, kind: 'unlock', value: shape, price: 85, max: 1,
      name: shape === 'star' ? 'Star beacon' : 'Hive beacon', text: `${cap(shape)}s join your boards, +3 chips each. Matches get harder to spot.` });
  add({ id: 'hourglass', kind: 'tool', price: 70, name: 'Stasis nap pod', text: '+8 seconds on every turn.' });
  add({ id: 'lantern', kind: 'tool', price: 60, max: 1, name: 'Firefly drone', text: 'Your hint lights two cards instead of one.' });
  add({ id: 'heart', kind: 'heart', price: 95, max: 99, name: 'Belly-rub bot', text: 'Win back a lost heart.' });

  const upgradeById = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

  // A match scores chips × mult. `steps` lists each contribution in the order the
  // screen plays them: cards add chips, differing traits and combos add mult.
  function scoreSet(cards, upgrades, underdog = false) {
    const steps = [];
    const owned = Object.entries(upgrades).map(([id, level]) => [upgradeById[id], level]).filter(([u, l]) => u && l);
    let chips = 0;
    let mult = 0;
    cards.forEach((card, i) => {
      let add = CONFIG.cardChips + (EXTRA_SHAPES.includes(card.shape) ? 3 : 0);
      const names = [];
      const ids = [];
      for (const [u, level] of owned)
        if (u.kind === 'card' && card[u.attr] === u.value) { add += u.per * level; names.push(u.name); ids.push(u.id); }
      chips += add;
      steps.push({ card: i, chips: add, label: names.join(' + ') || 'Card', ids });
    });
    for (const k of ATTRS)
      if (!same(cards, k)) { mult += 1; steps.push({ mult: 1, label: `${cap(TRAIT[k])}s differ` }); }
    for (const [u, level] of owned)
      if (u.kind === 'combo' && u.mult && u.test(cards)) {
        mult += u.mult * level;
        steps.push({ mult: u.mult * level, label: u.name, ids: [u.id] });
      }
    if (underdog) {
      mult += CONFIG.underdogMult;
      steps.push({ mult: CONFIG.underdogMult, label: 'Underdog' });
    }
    for (const [u, level] of owned)
      if (u.kind === 'combo' && u.times && u.test(cards)) {
        const times = 1 + u.times * level;
        mult *= times;
        steps.push({ times, label: u.name, ids: [u.id] });
      }
    return { chips, mult, total: Math.round(chips * mult), steps };
  }

  // Points for finding a match fast: the share of the turn's clock still left, so 30, 60
  // and 90 second turns all pay the same. Added after mult, and never counts toward a
  // floor's minimum.
  const speedBonus = (left, full) => Math.round(CONFIG.speedBonus * Math.min(1, Math.max(0, left / full)));

  const priceOf = (u, upgrades) =>
    u.kind === 'heart' ? u.price : Math.round(u.price * (1 + 0.6 * (upgrades[u.id] || 0)));

  function canOffer(u, player, mode) {
    if (u.kind === 'heart') return player.hearts < CONFIG.hearts;
    if (u.classicOnly && mode === 'strict') return false;
    if (u.needs && !player.upgrades[u.needs]) return false;
    return (player.upgrades[u.id] || 0) < u.max;
  }

  const heldIds = (upgrades) => Object.keys(upgrades).filter((id) => upgradeById[id] && upgrades[id] > 0);
  const slotsFull = (upgrades) => heldIds(upgrades).length >= CONFIG.charmSlots;
  // A new charm needs a free slot. Levelling one up, or a heart, does not.
  const needsSlot = (u, upgrades) => u.kind !== 'heart' && !upgrades[u.id];

  // Half of everything paid for the charm, across its levels.
  const sellValue = (id, upgrades) => {
    let paid = 0;
    for (let level = 0; level < (upgrades[id] || 0); level++) paid += priceOf(upgradeById[id], { [id]: level });
    return Math.floor(paid / 2);
  };

  // Why a charm can't be sold right now, or ''. `incoming` is a charm about to replace it.
  function sellBlock(id, upgrades, incoming) {
    const user = heldIds(upgrades).concat(incoming || []).find((o) => upgradeById[o].needs === id);
    return user ? `${upgradeById[user].name} needs it.` : '';
  }

  function rollShop(player, mode, rng = Math.random, size = 4) {
    const pool = shuffle(UPGRADES.filter((u) => canOffer(u, player, mode)), rng);
    const offers = pool.slice(0, size);
    // With every slot taken, keep at least one level-up on the shelf.
    const held = (u) => player.upgrades[u.id] > 0;
    if (slotsFull(player.upgrades) && !offers.some(held)) {
      const levelUp = pool.find(held);
      if (levelUp) offers[offers.length - 1] = levelUp;
    }
    return offers.map((u) => u.id);
  }

  // ---------- bosses ----------
  const GIMMICKS = {
    dark: { name: 'Lights out', text: `One row is always dark, and the dark moves every ${CONFIG.darkEvery} seconds.` },
    zoom: { name: 'Zoomies', text: `Cards swap places every ${CONFIG.zoomEvery} seconds.` },
    fuse: { name: 'Short fuse', text: `Every wrong pick burns ${CONFIG.fuseCost} seconds.` },
    jam: { name: 'Power cut', text: 'Your charms and hint are switched off.' },
    fetch: { name: 'Double fetch', text: 'Find two different matches. The better one scores.' },
  };

  // One gimmick per boss, in a new order every run and never twice in one.
  const rollBosses = (floors, rng = Math.random) =>
    shuffle(Object.keys(GIMMICKS), rng).slice(0, floors / CONFIG.floorsPerAct);

  // Where each card of the board goes when some of them swap: three pairs trade places.
  function zoomies(size, rng = Math.random) {
    const to = Array.from({ length: size }, (_, i) => i);
    const picked = shuffle(to, rng).slice(0, 6);
    for (let k = 0; k < 6; k += 2) [to[picked[k]], to[picked[k + 1]]] = [picked[k + 1], picked[k]];
    return to;
  }

  // ---------- catch-up ----------
  const TRICKS = {
    mud: { name: 'Muddy paws', text: 'Three of their cards stay muddy for half the clock.',
      hit: 'Three of your cards are muddy for half the clock.' },
    leash: { name: 'Short leash', text: 'Their next turn is a third shorter.',
      hit: 'This turn is a third shorter.' },
    chew: { name: 'Chew toy', text: 'Their best charm is off for their next turn.',
      hit: 'One of your charms is off this turn.' },
  };

  // Unlocked shapes change the board itself, so they can't be chewed.
  const chewable = (upgrades) => heldIds(upgrades).filter((id) => upgradeById[id].kind !== 'unlock');

  // The highest level charm, picked at random among equals.
  function chewPick(upgrades, rng = Math.random) {
    const ids = chewable(upgrades);
    const top = Math.max(...ids.map((id) => upgrades[id]));
    return shuffle(ids.filter((id) => upgrades[id] === top), rng)[0] || null;
  }

  const activeUpgrades = (upgrades, chewed) => (chewed ? { ...upgrades, [chewed]: 0 } : upgrades);

  // Who player `i` may trick: the highest scorer still climbing and far enough ahead.
  // One trick at a time can be waiting for them, so a table can't pile on.
  function trickTarget(players, i) {
    let best = null;
    players.forEach((p, j) => {
      if (j === i || p.hearts <= 0 || p.done || p.total - players[i].total < CONFIG.trickGap) return;
      if (best === null || p.total > players[best].total) best = j;
    });
    return best === null || players[best].hex ? null : best;
  }

  // `charmsOff` says a player's coming turn has no charms anyway, so chewing one is no use.
  function rollTrick(players, i, rng = Math.random, charmsOff = () => false) {
    const target = players[i].hearts > 0 && !players[i].done ? trickTarget(players, i) : null;
    if (target === null) return null;
    const ids = Object.keys(TRICKS).filter((id) => id !== 'chew'
      || (chewable(players[target].upgrades).length && !charmsOff(players[target])));
    const free = players[target].total - players[i].total >= CONFIG.freeTrickGap;
    return { id: shuffle(ids, rng)[0], target, price: free ? 0 : CONFIG.trickPrice };
  }

  function isUnderdog(players, i) {
    const others = players.filter((p, j) => j !== i && p.hearts > 0);
    if (!others.length) return false;
    const mine = players[i].total;
    return others.every((p) => p.total >= mine) && Math.max(...others.map((p) => p.total)) - mine >= CONFIG.underdogGap;
  }

  // Three cards to muddy that leave at least one counting match in the clear.
  function mudCards(board, mode, rng = Math.random, counts = () => true) {
    const open = shuffle(findSets(board, mode), rng).find((s) => counts(s.map((i) => board[i])));
    return shuffle(board.map((_, i) => i).filter((i) => !open.includes(i)), rng).slice(0, 3);
  }

  const leashed = (seconds) => Math.max(8, Math.round((seconds * 2) / 3));

  const turnSeconds = (base, floor, upgrades) =>
    Math.max(CONFIG.minSeconds,
      base - CONFIG.squeezeSeconds * Math.floor((floor - 1) / CONFIG.floorsPerSqueeze)) +
    8 * (upgrades.hourglass || 0);

  const actOf = (floor) => Math.ceil(floor / CONFIG.floorsPerAct);
  const isBoss = (floor) => floor % CONFIG.floorsPerAct === 0;
  const minimumFor = (floor) =>
    CONFIG.minimums[Math.min(actOf(floor), CONFIG.minimums.length) - 1][isBoss(floor) ? 1 : 0];
  // `path` holds what happened on each floor so far, starting with floor 1.
  const canSkip = (floor, path) =>
    !isBoss(floor) && !path.some((state, i) => state === 'skip' && actOf(i + 1) === actOf(floor));

  const api = {
    CONFIG, BASE_SHAPES, EXTRA_SHAPES, COLORS, FILLS, ATTRS, UPGRADES, upgradeById,
    cardKey, why, isSet, findSets, shapesFor, makeDeck, makeSet, plantBoard, dealBoard,
    heldIds, slotsFull, needsSlot, sellValue, sellBlock, TRICKS, chewable, chewPick, activeUpgrades,
    GIMMICKS, rollBosses, zoomies, trickTarget, rollTrick, isUnderdog, mudCards, leashed,
    scoreSet, speedBonus, priceOf, canOffer, rollShop, turnSeconds, minimumFor, actOf, isBoss, canSkip,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Rules = api;
})(this);
