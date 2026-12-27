// Screens and turn flow. All rules live in rules.js.
(function () {
  'use strict';
  const R = window.Rules;
  const { CONFIG } = R;
  const KEY = 'shape-triples-rogue-v1';
  const app = document.getElementById('app');
  // Deep player tiles, one per seat.
  const SEATS = ['#f4a9bb', '#f5d584', '#9fe3bf', '#a9bdfa', '#d3b8f5'];

  let S = {
    names: ['Player 1', 'Player 2', 'Player 3', 'Player 4', 'Player 5'],
    count: 2, mode: 'classic', secs: 90, floors: 12, g: null, settings: 2,
  };
  let view = 'menu'; // menu | pass | turn | shop | over
  let sel = [], hints = [], hinted = false, busy = false;
  let tab = 'setup'; // setup | info, on the menu
  let quip = ''; // Biscuit's reaction to the last setup choice
  let ask = null; // open shop dialog: { type: 'sell' | 'swap', id }
  let due = 0, ticker = 0, toastTimer = 0, redraw = 0;

  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* play unsaved */ } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const nameOf = (i) => S.names[i] || 'Player ' + (i + 1);
  const me = () => S.g.players[S.g.turn];
  const solo = () => S.g.players.length === 1;
  // Solo best scores are kept per setup, so short and long runs don't compete.
  const bestKey = () => `${S.g.floors}-${S.g.mode}-${S.g.secs}`;
  const hearts = (n) => '♥'.repeat(n) + `<span class="lost">${'♥'.repeat(CONFIG.hearts - n)}</span>`;
  const timeOn = (floor) => R.turnSeconds(S.g.secs, floor, me().upgrades);
  const fullTime = () => S.g.turnState?.full || timeOn(me().floor) * 1000;
  // What counts during this turn: a chewed charm is off.
  const turnUps = () => R.activeUpgrades(me().upgrades, S.g.turnState.chewed);
  const scoreOf = (cards) => R.scoreSet(cards, turnUps(), S.g.turnState.underdog);
  const worth = (cards) => scoreOf(cards).total;
  const needs = (floor) => (R.minimumFor(floor) ? `matches worth ${R.minimumFor(floor)}+` : 'any match');

  // ---------- cards ----------
  const PATHS = {
    circle: 'M50 10A40 40 0 1 1 49.9 10Z',
    square: 'M15 15H85V85H15Z',
    triangle: 'M50 12L91 85H9Z',
    star: 'M50 7L62 36L93 38L69 58L77 89L50 72L23 89L31 58L7 38L38 36Z',
    hexagon: 'M50 8L87 29V71L50 92L13 71V29Z',
  };
  const glyph = (shape, color, fill) =>
    `<svg viewBox="0 0 100 100" class="glyph ${color}" aria-hidden="true"><path d="${PATHS[shape]}" fill="${
      fill === 'solid' ? 'currentColor' : fill === 'striped' ? `url(#stripe-${color})` : 'none'}"/></svg>`;
  const say = (c) => `${c.count} ${c.color} ${c.fill} ${c.shape}${c.count > 1 ? 's' : ''}`;
  const cardHTML = (c, i, cls = '') =>
    `<label class="card ${cls}" data-act="pick" data-i="${i}">${glyph(c.shape, c.color, c.fill).repeat(c.count)}
      <input type="checkbox" switch aria-label="${say(c)}" ${cls.includes('sel') ? 'checked' : ''} ${i < 0 ? 'disabled' : ''}></label>`;
  const boardHTML = () =>
    `<div class="board">${S.g.turnState.board.map((c, i) =>
      muddy(i) ? `<div class="card mud" data-i="${i}" role="img" aria-label="Muddy card">${PAW}</div>`
        : cardHTML(c, i, sel.includes(i) ? 'sel' : hints.includes(i) ? 'hint' : '')).join('')}</div>`;
  const muddy = (i) => S.g.turnState.mud?.includes(i);
  const PAW = `<svg viewBox="0 0 40 40" class="paw" aria-hidden="true"><ellipse cx="20" cy="27" rx="10" ry="8"/>
    <circle cx="7" cy="17" r="4.5"/><circle cx="15" cy="9" r="4.5"/><circle cx="25" cy="9" r="4.5"/><circle cx="33" cy="17" r="4.5"/></svg>`;

  function mark(picked = 'sel') {
    app.querySelectorAll('.board .card').forEach((el) => {
      const i = +el.dataset.i;
      const on = sel.includes(i);
      el.classList.remove('sel', 'good', 'bad', 'hint');
      if (on) el.classList.add(picked);
      else if (hints.includes(i)) el.classList.add('hint');
      const input = el.querySelector('input');
      if (input) input.checked = on;
    });
  }

  // ---------- flow ----------
  function newGame() {
    ask = null;
    S.g = {
      mode: S.mode, secs: S.secs, floors: S.floors, turn: 0, over: false,
      players: Array.from({ length: S.count }, (_, i) => ({
        name: nameOf(i), hearts: CONFIG.hearts, total: 0, wallet: 0, upgrades: {},
        floor: 1, path: [], done: false,
      })),
    };
    prepare();
  }

  // Every turn gets a fresh board, so watching the last player earns nothing.
  function prepare() {
    const g = S.g;
    const p = me();
    g.phase = 'pass';
    // A trick sent by another player lands now.
    const hex = p.hex || null;
    delete p.hex;
    const chewed = hex?.id === 'chew' ? R.chewPick(p.upgrades) : null;
    const ups = R.activeUpgrades(p.upgrades, chewed);
    const underdog = R.isUnderdog(g.players, g.turn);
    const counts = (cards) => R.scoreSet(cards, ups, underdog).total >= R.minimumFor(p.floor);
    const board = R.dealBoard(R.shapesFor(p.upgrades), g.mode, Math.random, counts);
    let seconds = R.turnSeconds(g.secs, p.floor, ups);
    if (hex?.id === 'leash') seconds = R.leashed(seconds);
    g.turnState = {
      board, hex, chewed, underdog,
      mud: hex?.id === 'mud' ? R.mudCards(board, g.mode, Math.random, counts) : [],
      full: seconds * 1000, left: seconds * 1000, started: false,
    };
    sel = []; hints = []; hinted = false;
    go('pass');
  }

  function go(next) {
    view = next;
    save();
    render();
  }

  function start() {
    const t = S.g.turnState;
    t.started = true;
    due = Date.now() + t.left;
    go('turn');
    clearInterval(ticker);
    ticker = setInterval(clock, 100);
    clock();
  }

  function clock() {
    if (view !== 'turn' || busy) return;
    const ms = Math.max(0, due - Date.now());
    const t = S.g.turnState;
    const changed = Math.ceil(ms / 1000) !== Math.ceil(t.left / 1000);
    t.left = ms;
    document.getElementById('time').textContent = Math.ceil(ms / 1000);
    document.getElementById('timebar').style.width = (100 * ms) / fullTime() + '%';
    app.querySelector('.turnbar').classList.toggle('low', ms <= 5000);
    if (t.mud?.length && ms <= fullTime() / 2) {
      t.mud = [];
      render();
    }
    if (changed) save();
    if (ms <= 0) finish(null);
  }

  // Stops the clock, keeps the time left and hides the cards.
  function pause() {
    if (view !== 'turn' || busy) return;
    clearInterval(ticker);
    S.g.turnState.left = Math.max(1, due - Date.now());
    sel = [];
    go('pass');
  }

  function finish(score) {
    clearInterval(ticker);
    busy = true;
    const p = me();
    if (score) { p.total += score.total; p.wallet += score.total; }
    else p.hearts--;
    p.path[p.floor - 1] = score ? 'clear' : 'miss';
    p.done = p.floor >= S.g.floors;
    S.g.phase = 'shop';
    S.g.last = { score };
    S.g.shop = {
      offers: R.rollShop(p, S.g.mode), rerollCost: 20, next: p.floor + 1,
      trick: R.rollTrick(S.g.players, S.g.turn),
    };
    ask = null;
    // The score is saved before the show starts, so the animation is only for watching.
    save();
    const done = () => { busy = false; sel = []; hints = []; go('shop'); };
    if (score) return showScore(score, done);
    toast('Time’s up', 1100, true);
    setTimeout(done, 1100);
  }

  // Plays a match like a slot machine: cards twitch as they add chips, traits and
  // combos pump the mult, then the two multiply into the player's total.
  // The clock is already stopped. Tapping hurries it along.
  function showScore(score, done) {
    const g = S.g;
    const cards = sel.map((i) => app.querySelector(`.board [data-i="${i}"]`));
    const below = [app.querySelector('.scores'), app.querySelector('.tools')];
    const height = below[1].getBoundingClientRect().bottom - below[0].getBoundingClientRect().top;
    const panel = document.createElement('div');
    panel.className = 'tally';
    panel.style.height = height + 'px';
    panel.innerHTML = `<p class="tally-label">Match!</p>
      <div class="tally-sum"><b class="chipsbox">0</b><i>×</i><b class="multbox">0</b></div>
      <p class="tally-total"><span>${esc(me().name)}: <b>${me().total - score.total}</b></span></p>`;
    below.forEach((el) => el.remove());
    app.querySelector('.play').appendChild(panel);
    const [label, chipsBox, multBox, totalLine] = ['.tally-label', '.chipsbox', '.multbox', '.tally-total']
      .map((s) => panel.querySelector(s));

    let fast = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let wake = null;
    const hurry = () => { fast = true; if (wake) wake(); };
    // Attached after this tap has finished, so the third card does not skip the show.
    setTimeout(() => app.addEventListener('pointerdown', hurry), 0);
    const wait = (ms) => new Promise((resolve) => {
      if (fast) ms = Math.min(ms, 30);
      const timer = setTimeout(resolve, ms);
      wake = () => { clearTimeout(timer); resolve(); };
    });
    const bump = (el) => { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); };
    const show = (n) => String(+n.toFixed(1));
    const roll = async (el, from, to, ms) => {
      const ticks = fast ? 1 : 18;
      for (let k = 1; k <= ticks; k++) {
        el.textContent = Math.round(from + (to - from) * (1 - (1 - k / ticks) ** 3));
        await wait(ms / ticks);
      }
      el.textContent = Math.round(to);
    };
    const pop = (card, text) => {
      const tag = document.createElement('span');
      tag.className = 'pop';
      tag.textContent = text;
      card.appendChild(tag);
      setTimeout(() => tag.remove(), 700);
    };

    (async () => {
      let chips = 0;
      let mult = 0;
      // Each step comes a little quicker than the last, to build up to the payoff.
      let beat = 480;
      await wait(350);
      for (const step of score.steps) {
        step.ids?.forEach((id) => {
          const charm = app.querySelector(`.play .charm[data-id="${id}"]`);
          if (charm) { charm.scrollIntoView({ block: 'nearest', inline: 'nearest' }); bump(charm); }
        });
        label.textContent = step.chips ? `${step.label} +${step.chips} chips` : step.label;
        if (step.chips) {
          chips += step.chips;
          bump(cards[step.card]);
          pop(cards[step.card], `+${step.chips}`);
          chipsBox.textContent = show(chips);
          bump(chipsBox);
        } else {
          mult = step.times ? mult * step.times : mult + step.mult;
          cards.forEach(bump);
          multBox.textContent = show(mult);
          bump(multBox);
          label.textContent += step.times ? ` ×${step.times} mult` : ` +${step.mult} mult`;
        }
        await wait(beat);
        beat = Math.max(220, beat - 40);
      }
      label.textContent = `${show(chips)} × ${show(mult)}`;
      panel.classList.add('slam');
      await wait(450);
      label.innerHTML = '<span class="won">+0</span>';
      const won = label.firstChild;
      won.textContent = '+' + score.total;
      bump(label);
      await wait(500);
      await roll(totalLine.querySelector('b'), me().total - score.total, me().total, 700);
      bump(totalLine);
      await wait(900);
      app.removeEventListener('pointerdown', hurry);
      if (S.g === g) done();
    })();
  }

  function pick(i) {
    if (view !== 'turn' || busy || muddy(i)) return;
    if (Date.now() >= due) return clock();
    clearTimeout(redraw);
    const at = sel.indexOf(i);
    if (at >= 0) sel.splice(at, 1);
    else {
      sel.push(i);
      navigator.vibrate?.(15);
    }
    if (sel.length < 3) return mark();
    const cards = sel.map((n) => S.g.turnState.board[n]);
    const reason = R.why(cards, S.g.mode);
    const value = reason ? 0 : worth(cards);
    const need = R.minimumFor(me().floor);
    if (!reason && value >= need) {
      mark('good');
      return finish(scoreOf(cards));
    }
    mark('bad');
    sel = [];
    toast(reason || `A match, but worth ${value}. This floor needs ${need}.`, 1800, true);
    redraw = setTimeout(() => { if (view === 'turn' && !busy && !sel.length) mark(); }, 700);
  }

  function hint() {
    if (view !== 'turn' || busy || hinted) return;
    const sets = R.findSets(S.g.turnState.board, S.g.mode).filter((s) => !s.some(muddy));
    if (!sets.length) return toast('Wait for the mud to dry.', 1500);
    // Point at the most valuable match for this player.
    const value = (s) => worth(s.map((i) => S.g.turnState.board[i]));
    const best = sets.sort((a, b) => value(b) - value(a))[0];
    hinted = true;
    hints = best.slice(0, turnUps().lantern ? 2 : 1);
    render();
    toast(hints.length > 1 ? 'These cards are part of a match.' : 'This card is part of a match.', 1500);
  }

  function toast(message, ms, bad) {
    const t = document.getElementById('toast');
    t.textContent = message;
    t.className = bad ? 'bad' : '';
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms);
  }

  // Players climb at their own pace, so turns go round whoever still has floors left.
  function advance() {
    ask = null;
    const g = S.g;
    const p = me();
    if (p.hearts > 0 && !p.done) {
      let next = p.floor + 1;
      // Checked again here, as a game saved under older rules may ask for a longer jump.
      if (g.shop.next > next && R.canSkip(next, p.path)) p.path[next++ - 1] = 'skip';
      p.floor = next;
    }
    const alive = g.players.filter((x) => x.hearts > 0).length;
    // A group game stops at one survivor; a solo run stops when the hearts are gone.
    const count = g.players.length;
    const next = alive <= (solo() ? 0 : 1) ? undefined
      : Array.from({ length: count }, (_, k) => (g.turn + 1 + k) % count)
        .find((i) => g.players[i].hearts > 0 && !g.players[i].done);
    if (next === undefined) {
      g.over = true; g.phase = 'over';
      if (solo()) {
        const before = (S.best || {})[bestKey()] || 0;
        g.record = g.players[0].total > before;
        g.best = Math.max(before, g.players[0].total);
        S.best = { ...S.best, [bestKey()]: g.best };
      }
      return go('over');
    }
    g.turn = next;
    prepare();
  }

  // The floors a player may move to: the next one, or the one after it to skip.
  function reachable(p) {
    const next = p.floor + 1;
    if (p.hearts <= 0 || p.done) return [];
    return R.canSkip(next, p.path) ? [next, next + 1] : [next];
  }

  function jump(floor) {
    if (!reachable(me()).includes(floor)) return;
    S.g.shop.next = floor;
    go('shop');
  }

  function mapHTML() {
    const g = S.g;
    const p = me();
    const can = reachable(p);
    const next = can.includes(g.shop.next) ? g.shop.next : p.floor + 1;
    const skipped = next - p.floor - 1;
    const node = (floor) => {
      const state = p.path[floor - 1] || (can.length && floor > p.floor && floor < next ? 'skip' : '');
      const target = can.length && floor === next;
      const boss = R.isBoss(floor);
      const others = g.players.map((o, i) => (o !== p && o.hearts > 0 && o.floor === floor
        ? `<i style="--seat:${SEATS[i]}"></i>` : '')).join('');
      const label = `${boss ? 'Boss floor' : 'Floor'} ${floor}${
        state ? `, ${state === 'clear' ? 'cleared' : state === 'miss' ? 'missed' : 'skipped'}` : ''}`;
      return `<button class="node ${state} ${boss ? 'boss' : ''} ${floor === p.floor ? 'here' : ''} ${target ? 'target' : ''}"
        data-act="jump" data-floor="${floor}" aria-label="${label}" aria-pressed="${!!target}" ${
        can.includes(floor) ? '' : 'disabled'}>${floor}${others ? `<span>${others}</span>` : ''}</button>`;
    };
    const size = CONFIG.floorsPerAct;
    const acts = Array.from({ length: g.floors / size }, (_, a) =>
      `<div class="act">${Array.from({ length: size }, (_, k) => node(a * size + k + 1)).join('')}</div>`).join('');
    const about = skipped ? `Skipping floor ${next - 1}: no points or shop for it.`
      : can.length > 1 ? `Tap ${next + 1} to skip floor ${next}. One skip per act.`
      : R.isBoss(next) ? 'No skipping a boss.' : 'This act’s skip is used.';
    return `<div class="map">${acts}</div>
      ${can.length ? `<p class="muted">${R.isBoss(next) ? 'Boss floor' : 'Floor'} ${next}: ${timeOn(next)} seconds, ${needs(next)}. ${about}</p>` : ''}`;
  }

  // Biscuit says something about what just changed hands.
  function said(text) {
    S.g.last.bought = true;
    S.g.last.says = text;
    ask = null;
    go('shop');
  }

  // Whether `old` can be sold to make room for `u` and leave enough to pay for it.
  const canSwap = (p, old, u) => !R.sellBlock(old, p.upgrades, u.id)
    && p.wallet + R.sellValue(old, p.upgrades) >= R.priceOf(u, p.upgrades);
  const mustSwap = (p, u) => R.needsSlot(u, p.upgrades) && R.slotsFull(p.upgrades);

  function buy(id) {
    const p = me();
    const u = R.upgradeById[id];
    const price = R.priceOf(u, p.upgrades);
    if (!R.canOffer(u, p, S.g.mode)) return;
    if (mustSwap(p, u)) {
      ask = { type: 'swap', id };
      return go('shop');
    }
    if (p.wallet < price) return;
    p.wallet -= price;
    if (u.kind === 'heart') p.hearts++;
    else p.upgrades[id] = (p.upgrades[id] || 0) + 1;
    S.g.shop.offers = S.g.shop.offers.filter((o) => o !== id);
    said('Sold! It suits you.');
  }

  function drop(id) {
    const p = me();
    p.wallet += R.sellValue(id, p.upgrades);
    delete p.upgrades[id];
  }

  function sell(id) {
    const p = me();
    if (!p.upgrades[id] || R.sellBlock(id, p.upgrades)) return;
    drop(id);
    // Level-ups and shape tags for the sold charm no longer apply.
    S.g.shop.offers = S.g.shop.offers.filter((o) => R.canOffer(R.upgradeById[o], p, S.g.mode));
    said('Back on my shelf.');
  }

  function swap(old) {
    const p = me();
    const u = R.upgradeById[ask?.id];
    if (!u || !p.upgrades[old] || !canSwap(p, old, u)) return;
    drop(old);
    p.wallet -= R.priceOf(u, p.upgrades);
    p.upgrades[u.id] = 1;
    S.g.shop.offers = S.g.shop.offers.filter((o) => o !== u.id && R.canOffer(R.upgradeById[o], p, S.g.mode));
    said('A fair trade. Mostly for me.');
  }

  function trick() {
    const p = me();
    const t = S.g.shop.trick;
    if (!t || p.wallet < t.price || S.g.players[t.target].hex) return;
    p.wallet -= t.price;
    S.g.players[t.target].hex = { id: t.id, from: S.g.turn };
    S.g.shop.trick = null;
    said(`Sent. ${esc(S.g.players[t.target].name)} won’t like that.`);
  }

  function reroll() {
    const p = me();
    if (p.wallet < S.g.shop.rerollCost) return;
    p.wallet -= S.g.shop.rerollCost;
    S.g.shop.rerollCost += 10;
    S.g.shop.offers = R.rollShop(p, S.g.mode);
    go('shop');
  }

  // ---------- Biscuit, the challenger and shopkeeper ----------
  const { Dog } = window;
  const host = (mood, speech, cls = '') =>
    `<div class="host ${cls}">${Dog(mood)}<div class="bubble">${speech}</div></div>`;
  // Picked by floor and seat, so a line holds still while the screen redraws.
  const line = (lines) => lines[(me().floor + S.g.turn) % lines.length];

  function challenge() {
    if (S.g.turnState.started) return host('idle', 'Catching your breath? Your cards are waiting.');
    const need = R.minimumFor(me().floor);
    const what = need ? `a match worth ${need}` : 'one match';
    const hex = S.g.turnState.hex;
    if (hex) return host('happy', `A present from ${esc(S.g.players[hex.from].name)}. Find ${what} anyway.`);
    if (R.isBoss(me().floor)) return host('smug', `Boss floor. No sneaking past me. Find ${what}.`);
    return host('smug', line([
      `Find ${what}. Bet you can’t.`,
      `I hid ${what} in there. Go fetch.`,
      `Floor ${me().floor} wants ${what}. Impress me.`,
    ]));
  }

  function keeper(score) {
    const p = me();
    const result = score
      ? `<b class="result">Match! +${score.total}${score.chips ? ` <small>(${score.chips} × ${+score.mult.toFixed(1)})</small>` : ''}</b>`
      : `<b class="result fail">${p.hearts <= 0 ? 'Out of hearts' : 'Time’s up. You lose a heart.'}</b>`;
    const [mood, says] = S.g.last.bought ? ['happy', S.g.last.says || 'Sold! It suits you.']
      : p.hearts <= 0 ? ['smug', 'Come back for a rematch.']
      : p.done ? ['shock', 'You climbed the whole thing!']
      : score ? ['happy', line(['Good nose! Spend it here.', 'Fine, you got me. Shop’s open.', 'Treats for you, points for me.'])]
      : ['smug', line(['I win that one. Need a little help?', 'Woof. Maybe buy an edge?'])];
    return host(mood, `${result}<span>${says}</span>`, S.g.last.bought ? 'bought' : '');
  }

  const QUIPS = {
    count: {
      1: 'Just you and me? I like those odds.', 2: 'A duel. Loser fetches.', 3: 'Three noses. Let’s see them work.',
      4: 'A whole pack. I’ll allow it.', 5: 'Five humans. I’ll need more treats.',
    },
    mode: { classic: 'Classic: all same or all different.', strict: 'All different? Picky. I respect it.' },
    secs: { 30: '30 seconds? Bold pup.', 60: 'A minute. Fair enough.', 90: '90 seconds. Time to overthink.' },
    floors: { 8: 'A quick walk, then.', 12: 'A proper walk. Good.', 16: 'The long walk. Bring snacks.' },
  };

  // ---------- charms ----------
  const icon = (body) => `<svg viewBox="0 0 40 40" class="icon" aria-hidden="true">${body}</svg>`;
  const dot = (x, y, color, r = 6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--${color})"/>`;
  const ICONS = {
    prism: icon(dot(20, 10, 'red') + dot(10, 28, 'blue') + dot(30, 28, 'gold')),
    onehue: icon(dot(20, 10, 'blue') + dot(10, 28, 'blue') + dot(30, 28, 'blue')),
    menagerie: icon('<g fill="none" stroke="var(--peri)" stroke-width="3" stroke-linejoin="round"><circle cx="20" cy="10" r="7"/><path d="M4 23h13v13H4zM30 22l8 14H22z"/></g>'),
    echo: icon('<g fill="var(--peri)"><path d="M3 15h10v10H3zM15 15h10v10H15zM27 15h10v10H27z"/></g>'),
    ladder: icon('<g fill="var(--gold)"><rect x="4" y="25" width="9" height="11" rx="2"/><rect x="16" y="15" width="9" height="21" rx="2"/><rect x="28" y="4" width="9" height="32" rx="2"/></g>'),
    spectrum: icon('<path d="M20 2l5 13 13 5-13 5-5 13-5-13-13-5 13-5z" fill="var(--gold)"/>' + dot(20, 20, 'red', 5)),
    hourglass: icon('<path d="M10 5h20L22 20l8 15H10l8-15z" fill="none" stroke="var(--gold)" stroke-width="3" stroke-linejoin="round"/><path d="M15 32l5-7 5 7z" fill="var(--gold)"/>'),
    lantern: icon('<path d="M15 9a5 5 0 0 1 10 0M11 11h18M13 34h14" fill="none" stroke="var(--peri)" stroke-width="3" stroke-linecap="round"/><rect x="12" y="13" width="16" height="19" rx="5" fill="var(--gold)"/>'),
    heart: icon('<path d="M20 35C-6 18 8 0 20 12 32 0 46 18 20 35z" fill="var(--red)"/>'),
  };
  const art = (u) => ICONS[u.id]
    || (u.attr === 'color' ? icon(`<path d="M20 3C28 15 32 20 32 26a12 12 0 0 1-24 0c0-6 4-11 12-23z" fill="var(--${u.value})"/>`)
      : u.attr === 'fill' ? glyph('circle', 'blue', u.value)
      : glyph(u.value, 'gold', u.kind === 'unlock' ? 'striped' : 'solid'));

  // Everything bought is a charm: an icon the owner can tap to read, and sell in the shop.
  function charms(p, chewed) {
    const owned = R.heldIds(p.upgrades).map((id) => {
      const u = R.upgradeById[id];
      const l = p.upgrades[id];
      return `<button class="charm ${id === chewed ? 'chewed' : ''}" data-act="charm" data-id="${id}" aria-label="${
        esc(u.name)}${l > 1 ? `, level ${l}` : ''}${id === chewed ? ', chewed' : ''}">${art(u)}${l > 1 ? `<small>${l}</small>` : ''}</button>`;
    });
    const empty = '<span class="slot" role="img" aria-label="Empty charm slot"></span>';
    return `<div class="charms">${owned.join('')}${empty.repeat(Math.max(0, CONFIG.charmSlots - owned.length))}</div>`;
  }

  // The shop's sell and swap dialogs.
  function sheet() {
    if (!ask) return '';
    const p = me();
    const u = R.upgradeById[ask.id];
    let body = '';
    if (ask.type === 'sell') {
      if (!p.upgrades[ask.id]) return '';
      const why = R.sellBlock(ask.id, p.upgrades);
      body = `<b>${esc(u.name)}${p.upgrades[ask.id] > 1 ? ` <em>level ${p.upgrades[ask.id]}</em>` : ''}</b><p>${esc(u.text)}</p>
        <button class="primary" data-act="sell" data-id="${ask.id}" ${why ? 'disabled' : ''}>${
          why ? esc(why) : `Sell for ${R.sellValue(ask.id, p.upgrades)}`}</button>`;
    } else {
      body = `<b>Charms are full</b><p>Sell one to take ${esc(u.name)} (${R.priceOf(u, p.upgrades)}).</p>
        ${R.heldIds(p.upgrades).map((id) => {
          const old = R.upgradeById[id];
          const why = R.sellBlock(id, p.upgrades, u.id);
          return `<button class="item" data-act="swap" data-id="${id}" ${canSwap(p, id, u) ? '' : 'disabled'}>
            <span class="art">${art(old)}</span>
            <span><b>${old.name}${p.upgrades[id] > 1 ? ` <em>level ${p.upgrades[id]}</em>` : ''}</b><span>${why ? esc(why) : old.text}</span></span>
            <span class="price">+${R.sellValue(id, p.upgrades)}</span></button>`;
        }).join('')}`;
    }
    return `<div class="sheet" role="dialog" aria-modal="true"><div>${body}<button data-act="close">Keep what I have</button></div></div>`;
  }

  let tipTimer = 0;
  function closeTip() {
    clearTimeout(tipTimer);
    app.querySelector('.tip')?.remove();
  }
  // Added to the page directly, so picked cards and the clock carry on untouched.
  function showTip(el) {
    const open = app.querySelector('.tip')?.dataset.id;
    closeTip();
    const { id } = el.dataset;
    if (open === id) return;
    const u = R.upgradeById[id];
    const level = me().upgrades[id];
    if (view === 'shop') {
      ask = { type: 'sell', id };
      return render();
    }
    const off = view !== 'over' && S.g.turnState.chewed === id;
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.dataset.id = id;
    tip.setAttribute('role', 'status');
    tip.innerHTML = `<b>${esc(u.name)}${level > 1 ? ` <em>level ${level}</em>` : ''}</b><span>${off ? 'Chewed. It does nothing this turn.' : esc(u.text)}</span>`;
    app.querySelector('section').appendChild(tip);
    const row = el.closest('.charms').getBoundingClientRect();
    tip.style.top = Math.max(8, row.top - tip.offsetHeight - 6) + 'px';
    tipTimer = setTimeout(closeTip, 5000);
  }

  // ---------- screens ----------
  function setup() {
    const g = S.g;
    const going = g && !g.over;
    return `<fieldset><legend>Players</legend>${seg('count', [1, 2, 3, 4, 5].map((n) => [n, n]))}</fieldset>
      <fieldset><legend>Names</legend><div class="names">${SEATS.slice(0, S.count).map((c, i) =>
        `<input id="name${i}" data-name="${i}" style="--seat:${c}" maxlength="14" autocomplete="off"
          aria-label="Name of player ${i + 1}" value="${esc(S.names[i])}">`).join('')}</div></fieldset>
      <fieldset><legend>Matching rule</legend>${seg('mode', [['classic', 'Classic'], ['strict', 'All different']])}</fieldset>
      <fieldset><legend>Seconds per turn</legend>${seg('secs', [[30, '30'], [60, '60'], [90, '90']])}</fieldset>
      <fieldset><legend>Run length</legend>${seg('floors', [[8, '8 floors'], [12, '12 floors'], [16, '16 floors']])}</fieldset>
      <div class="go">
        ${going ? '<button class="primary" data-act="resume">Resume game</button>' : ''}
        <button class="${going ? '' : 'primary'}" data-act="start">${g ? 'New game' : 'Deal the cards'}</button>
      </div>`;
  }

  function info() {
    return `<ul>
        <li>Biscuit, the robot dog, sets each floor’s challenge and runs your shop.</li>
        <li>Find one match on your own board before time runs out, or lose one of ${CONFIG.hearts} hearts.</li>
        <li>A match scores chips × mult. Cards add chips, and each differing trait adds mult.</li>
        <li>Spend points on up to ${CONFIG.charmSlots} charms. Tap one in the shop to sell it for half. Spending never lowers your score.</li>
        <li>Trailing in a group? Biscuit sells tricks to use on the leader, and far-behind last place gets +${CONFIG.underdogMult} mult.</li>
        <li>The clock shrinks, and from floor ${CONFIG.floorsPerAct} a match must be worth a minimum.</li>
        <li>Every ${CONFIG.floorsPerAct}th floor is a boss floor, with a higher minimum.</li>
        <li>Once per act, you can skip a floor from the shop map, without its points or shop. Boss floors can’t be skipped.</li>
        <li>One hint per turn. Tap during scoring to hurry it.</li>
      </ul>
      <h2>What counts as a match</h2>
      <p><b>Classic:</b> number, shape, color and fill are each all the same or all different.</p>
      ${example([[1, 'circle', 'red', 'solid'], [2, 'square', 'red', 'solid'], [3, 'triangle', 'red', 'solid']])}
      <p><b>All different:</b> number, shape and color must all differ. Fill doesn’t matter.</p>
      ${example([[1, 'circle', 'red', 'solid'], [2, 'square', 'blue', 'striped'], [3, 'triangle', 'gold', 'outlined']])}`;
  }

  const seg = (key, options) =>
    `<div class="seg">${options.map(([v, label]) =>
      `<button data-act="opt" data-key="${key}" data-v="${v}" aria-pressed="${S[key] === v}">${label}</button>`).join('')}</div>`;

  const example = (spec) => `<div class="example">${spec.map(([count, shape, color, fill]) =>
    cardHTML({ count, shape, color, fill }, -1)).join('')}</div>`;

  // What is different about this turn: a trick from another player, or the underdog bonus.
  function notes(t) {
    const out = [];
    if (t.hex) {
      const what = t.hex.id === 'chew' && t.chewed ? `${R.upgradeById[t.chewed].name} is chewed up for this turn.`
        : R.TRICKS[t.hex.id].hit;
      out.push(`<p class="note hex"><b>${esc(S.g.players[t.hex.from].name)} sent ${R.TRICKS[t.hex.id].name}</b>${what}</p>`);
    }
    if (t.underdog) out.push(`<p class="note"><b>Underdog</b>+${CONFIG.underdogMult} mult on your match this turn.</p>`);
    return out.join('');
  }

  const screens = {
    menu() {
      const tabs = `<div class="tabs">${[['setup', 'New game'], ['info', 'How to play']].map(([v, label]) =>
        `<button data-act="tab" data-v="${v}" aria-pressed="${tab === v}">${label}</button>`).join('')}</div>`;
      return `<section class="menu">
        <header class="title"><h1>Terino</h1>${Dog(quip ? 'happy' : 'smug', true)}
          <div class="bubble" role="status">${tab === 'info' ? 'Read up. I won’t go easy.' : quip || 'Who’s brave enough to climb?'}</div></header>
        ${tabs}
        ${tab === 'info' ? info() : setup()}
      </section>`;
    },

    pass() {
      const p = me();
      const t = S.g.turnState;
      return `<section class="pass center" style="--seat:${SEATS[S.g.turn]}">
        <p class="floor">${R.isBoss(p.floor) ? 'Boss floor' : 'Floor'} ${p.floor} of ${S.g.floors}: ${needs(p.floor)}</p>
        ${challenge()}
        <p>${t.started ? 'Paused. Still your turn,' : solo() ? 'Get ready,' : 'Pass the phone to'}</p>
        <h1>${esc(p.name)}</h1>
        <p class="hearts">${hearts(p.hearts)}</p>
        <p><b>${p.total}</b> points · <b>${p.wallet}</b> to spend</p>
        ${notes(t)}
        ${charms(p, t.chewed)}
        ${CONFIG.previewDuringHandoff ? boardHTML() : ''}
        <button class="primary" data-act="ready">Start my ${Math.ceil(t.left / 1000)} seconds</button>
        <button data-act="menu">Menu</button>
      </section>`;
    },

    turn() {
      const g = S.g;
      const t = g.turnState;
      return `<section class="play">
        <div class="turnbar" style="--seat:${SEATS[g.turn]}">
          <span class="who">${esc(me().name)}</span><span class="hearts">${hearts(me().hearts)}</span>
          <span class="clock" id="time">${Math.ceil(t.left / 1000)}</span>
          <i id="timebar" style="width:${(100 * t.left) / fullTime()}%"></i>
        </div>
        ${boardHTML()}
        ${R.heldIds(me().upgrades).length ? charms(me(), t.chewed) : ''}
        <div class="scores">${g.players.map((p, i) =>
          `<div style="--seat:${SEATS[i]}" class="${p.hearts ? '' : 'out'}"><span>${esc(p.name)}</span><b>${p.total}</b></div>`).join('')}</div>
        <div class="tools"><button data-act="menu">Menu</button><p>${Dog('smug', true)}<span>${R.isBoss(me().floor) ? 'Boss' : 'Floor'} ${me().floor}/${g.floors}${R.minimumFor(me().floor) ? `<br>needs ${R.minimumFor(me().floor)}+` : ''}</span></p>
          <button data-act="hint" ${hinted ? 'disabled' : ''}>Hint</button></div>
      </section>`;
    },

    shop() {
      const p = me();
      const { score } = S.g.last;
      const out = p.hearts <= 0;
      const stop = out || p.done;
      const items = S.g.shop.offers.map((id) => {
        const u = R.upgradeById[id];
        const price = R.priceOf(u, p.upgrades);
        const level = p.upgrades[id] || 0;
        const full = mustSwap(p, u);
        const affordable = full ? R.heldIds(p.upgrades).some((old) => canSwap(p, old, u)) : p.wallet >= price;
        return `<button class="item" data-act="buy" data-id="${id}" ${!affordable || !R.canOffer(u, p, S.g.mode) ? 'disabled' : ''}>
          <span class="art">${art(u)}</span>
          <span><b>${u.name}${level ? ` <em>level ${level + 1}</em>` : full ? ' <em>swap</em>' : ''}</b><span>${u.text}</span></span>
          <span class="price">${price}</span>
        </button>`;
      }).join('');
      const t = S.g.shop.trick;
      const prank = t ? `<button class="item trick" data-act="trick" ${p.wallet < t.price ? 'disabled' : ''}>
          <span class="art">${PAW}</span>
          <span><b>${R.TRICKS[t.id].name} <em>on ${esc(S.g.players[t.target].name)}</em></b><span>${R.TRICKS[t.id].text}</span></span>
          <span class="price">${t.price || 'Free'}</span>
        </button>` : '';
      return `<section class="shop">
        <div class="turnbar" style="--seat:${SEATS[S.g.turn]}"><span class="who">${esc(p.name)}</span>
          <span class="hearts">${hearts(Math.max(0, p.hearts))}</span></div>
        ${keeper(score)}
        ${mapHTML()}
        ${stop ? '' : `<div class="row"><h2>Biscuit’s charms</h2><span class="price">${p.wallet} to spend</span></div>
          <div class="items">${prank}${items || '<p class="muted">Sold out.</p>'}</div>
          ${charms(p)}`}
        <div class="go">${stop ? '' : `<button data-act="reroll" ${p.wallet < S.g.shop.rerollCost ? 'disabled' : ''}>Restock (${S.g.shop.rerollCost})</button>`}
          <button class="primary" data-act="done">${!stop && S.g.shop.next > p.floor + 1 ? `Skip to floor ${S.g.shop.next}`
          : !solo() ? 'Pass phone' : stop ? 'See results' : 'Next floor'}</button></div>
        ${stop ? '' : sheet()}
      </section>`;
    },

    over() {
      if (solo()) {
        const p = S.g.players[0];
        return `<section class="center">
          ${p.hearts > 0 ? host('shock', 'You beat me! Rematch?') : host('smug', 'The floors got you. Rematch?')}
          <h1>${p.hearts > 0 ? 'Run cleared!' : `Fell on floor ${p.floor}`}</h1>
          <div class="big">${p.total}</div>
          <p class="muted">${S.g.record ? 'New best for this setup' : `Best for this setup: ${S.g.best}`}</p>
          ${charms(p)}
          <button class="primary" data-act="menu">Play again</button>
        </section>`;
      }
      const ranked = S.g.players.slice().sort((a, b) => (b.hearts > 0) - (a.hearts > 0) || b.total - a.total);
      const tied = ranked.filter((p) => p.total === ranked[0].total && (p.hearts > 0) === (ranked[0].hearts > 0));
      return `<section class="center">
        ${host('happy', 'Good game, everyone. Rematch?')}
        <h1>${tied.length > 1 ? (tied.length > 2 ? 'It’s a tie' : `${tied.map((p) => esc(p.name)).join(' and ')} tie`) : `${esc(ranked[0].name)} wins`}</h1>
        <ol class="ranks">${ranked.map((p) =>
          `<li style="--seat:${SEATS[S.g.players.indexOf(p)]}"><span>${esc(p.name)} ${p.hearts > 0 ? '' : '(out)'}</span><b>${p.total}</b></li>`).join('')}</ol>
        <button class="primary" data-act="menu">Play again</button>
      </section>`;
    },
  };

  const DEALT = '.board .card, .items .item, .map .node, .names input, .example .card, .ranks li, .menu li, .charm';
  let shown = '';
  let settle = 0;
  function render() {
    app.innerHTML = screens[view]();
    app.dataset.screen = view;
    const key = view === 'menu' ? `menu-${tab}` : view === 'shop' ? `shop-${S.g.shop.rerollCost}` : view;
    if (key === shown) return;
    shown = key;
    window.scrollTo(0, 0);
    const section = app.querySelector('section');
    section.classList.add('enter');
    [...section.children].forEach((el, i) => el.style.setProperty('--i', i));
    section.querySelectorAll(DEALT).forEach((el, i) => el.style.setProperty('--i', i));
    clearTimeout(settle);
    // Drop the class once dealt, so it cannot override the scoring twitches.
    settle = setTimeout(() => section.classList.remove('enter'), 1100);
  }

  const actions = {
    charm: showTip,
    tab(el) { tab = el.dataset.v; render(); },
    opt(el) {
      const { key, v } = el.dataset;
      S[key] = key === 'mode' ? v : +v;
      quip = QUIPS[key][v];
      go('menu');
    },
    start: newGame,
    resume() { go(S.g.phase); },
    menu() {
      if (busy) return;
      pause();
      tab = 'setup';
      quip = '';
      go('menu');
    },
    ready: start,
    pick: (el) => pick(+el.dataset.i),
    hint,
    buy: (el) => buy(el.dataset.id),
    sell: (el) => sell(el.dataset.id),
    swap: (el) => swap(el.dataset.id),
    close() { ask = null; render(); },
    trick,
    reroll,
    done: advance,
    jump: (el) => jump(+el.dataset.floor),
  };

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    // A click on a card's label is followed by one on its switch; act on that one only.
    if (el?.classList.contains('card') && e.target.tagName !== 'INPUT') return;
    if (el?.dataset.act !== 'charm') closeTip();
    if (el && !el.disabled) actions[el.dataset.act](el);
  });
  app.addEventListener('input', (e) => {
    if (e.target.dataset.name === undefined) return;
    S.names[+e.target.dataset.name] = e.target.value.trim();
    save();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  function boot(data) {
    let d = data;
    if (!d?.names) {
      try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) { d = null; }
    }
    // Settings saved under the old 30 second default move to the new one.
    if (d?.names) S = { ...S, ...d, ...(d.settings === 2 ? {} : { secs: 90, settings: 2 }) };
    // Games saved when everyone shared one floor.
    const g = S.g;
    if (g && g.floor) {
      g.players.forEach((p, i) => {
        const played = !g.over && i < g.turn;
        Object.assign(p, { floor: Math.min(g.floors, g.floor + (played ? 1 : 0)), path: [], done: false });
      });
      if (g.shop) g.shop.next = g.players[g.turn].floor + 1;
      delete g.floor;
    }
    view = 'menu';
    render();
  }
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => S);
  hot?.ready ? hot.ready(boot) : boot(hot?.data);
})();
