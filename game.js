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
  const fullTime = () => timeOn(me().floor) * 1000;
  const worth = (cards) => R.scoreSet(cards, me().upgrades).total;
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
    `<button class="card ${cls}" data-act="pick" data-i="${i}" aria-label="${say(c)}">${
      glyph(c.shape, c.color, c.fill).repeat(c.count)}</button>`;
  const boardHTML = (mark = 'sel') =>
    `<div class="board">${S.g.turnState.board.map((c, i) =>
      cardHTML(c, i, sel.includes(i) ? mark : hints.includes(i) ? 'hint' : '')).join('')}</div>`;

  function chips(p) {
    const owned = Object.entries(p.upgrades).filter(([, l]) => l);
    return owned.length
      ? `<ul class="chips">${owned.map(([id, l]) =>
        `<li>${esc(R.upgradeById[id].name)}${l > 1 ? ' ×' + l : ''}</li>`).join('')}</ul>`
      : '<p class="muted">No upgrades yet.</p>';
  }

  // ---------- flow ----------
  function newGame() {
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
    g.phase = 'pass';
    g.turnState = {
      board: R.dealBoard(R.shapesFor(me().upgrades), g.mode, Math.random,
        (cards) => worth(cards) >= R.minimumFor(me().floor)),
      left: fullTime(), started: false,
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
    S.g.shop = { offers: R.rollShop(p, S.g.mode), rerollCost: 8, next: p.floor + 1 };
    save();
    toast(score ? `Match! +${score.total}` : 'Time’s up', 1100, !score);
    setTimeout(() => { busy = false; sel = []; hints = []; go('shop'); }, 1100);
  }

  function pick(i) {
    if (view !== 'turn' || busy) return;
    if (Date.now() >= due) return clock();
    clearTimeout(redraw);
    const at = sel.indexOf(i);
    if (at >= 0) sel.splice(at, 1);
    else sel.push(i);
    if (sel.length < 3) return render();
    const cards = sel.map((n) => S.g.turnState.board[n]);
    const reason = R.why(cards, S.g.mode);
    const value = reason ? 0 : worth(cards);
    const need = R.minimumFor(me().floor);
    if (!reason && value >= need) {
      render('good');
      return finish(R.scoreSet(cards, me().upgrades));
    }
    render('bad');
    sel = [];
    toast(reason || `A match, but worth ${value}. This floor needs ${need}.`, 1800, true);
    redraw = setTimeout(() => { if (view === 'turn' && !busy && !sel.length) render(); }, 700);
  }

  function hint() {
    if (view !== 'turn' || busy || hinted) return;
    const sets = R.findSets(S.g.turnState.board, S.g.mode);
    // Point at the most valuable match for this player.
    const value = (s) => worth(s.map((i) => S.g.turnState.board[i]));
    const best = sets.sort((a, b) => value(b) - value(a))[0];
    hinted = true;
    hints = best.slice(0, me().upgrades.lantern ? 2 : 1);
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
    const g = S.g;
    const p = me();
    if (p.hearts > 0 && !p.done) {
      for (let f = p.floor + 1; f < g.shop.next; f++) p.path[f - 1] = 'skip';
      p.floor = g.shop.next;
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

  // Tapping a later floor on the map picks where to go; floors in between are skipped.
  function jump(floor) {
    const p = me();
    if (floor <= p.floor || floor > S.g.floors) return;
    S.g.shop.next = floor;
    go('shop');
  }

  function mapHTML() {
    const g = S.g;
    const p = me();
    const next = g.shop.next;
    const open = p.hearts > 0 && !p.done;
    const nodes = Array.from({ length: g.floors }, (_, k) => {
      const floor = k + 1;
      const state = p.path[k]
        || (open && floor > p.floor && floor < next ? 'skip' : '');
      const target = open && floor === next;
      const others = g.players.map((o, i) => (o !== p && o.hearts > 0 && o.floor === floor
        ? `<i style="--seat:${SEATS[i]}"></i>` : '')).join('');
      const label = `Floor ${floor}${state ? `, ${state === 'clear' ? 'cleared' : state === 'miss' ? 'missed' : 'skipped'}` : ''}`;
      return `<button class="node ${state} ${floor === p.floor ? 'here' : ''} ${target ? 'target' : ''}" data-act="jump"
        data-floor="${floor}" aria-label="${label}" aria-pressed="${target}" ${open && floor > p.floor ? '' : 'disabled'}>${floor}${
        others ? `<span>${others}</span>` : ''}</button>`;
    }).join('');
    const skipped = next - p.floor - 1;
    return `<div class="map" style="--cols:${g.floors > 8 ? g.floors / 2 : g.floors}">${nodes}</div>
      ${open ? `<p class="muted">Floor ${next}: ${timeOn(next)} seconds, ${needs(next)}. ${
        skipped ? `Skipping ${skipped}: no points or shop for ${skipped > 1 ? 'those floors' : 'that floor'}.`
          : next < g.floors ? 'Tap a later floor to skip ahead.' : ''}</p>` : ''}`;
  }

  function buy(id) {
    const p = me();
    const u = R.upgradeById[id];
    const price = R.priceOf(u, p.upgrades);
    if (p.wallet < price || !R.canOffer(u, p, S.g.mode)) return;
    p.wallet -= price;
    if (u.kind === 'heart') p.hearts++;
    else p.upgrades[id] = (p.upgrades[id] || 0) + 1;
    S.g.shop.offers = S.g.shop.offers.filter((o) => o !== id);
    go('shop');
  }

  function reroll() {
    const p = me();
    if (p.wallet < S.g.shop.rerollCost) return;
    p.wallet -= S.g.shop.rerollCost;
    S.g.shop.rerollCost += 4;
    S.g.shop.offers = R.rollShop(p, S.g.mode);
    go('shop');
  }

  // ---------- screens ----------
  const seg = (key, options) =>
    `<div class="seg">${options.map(([v, label]) =>
      `<button data-act="opt" data-key="${key}" data-v="${v}" aria-pressed="${S[key] === v}">${label}</button>`).join('')}</div>`;

  const example = (spec) => `<div class="example">${spec.map(([count, shape, color, fill]) =>
    cardHTML({ count, shape, color, fill }, -1)).join('')}</div>`;

  const screens = {
    menu() {
      const g = S.g;
      return `<section>
        <h1>Shape triples<small>roguelike</small></h1>
        <p class="muted">Play solo or pass one phone around. Find a match on your own board, then spend your points making your next one worth more.</p>
        <fieldset><legend>Players</legend>${seg('count', [1, 2, 3, 4, 5].map((n) => [n, n]))}</fieldset>
        <fieldset><legend>Names</legend><div class="names">${SEATS.slice(0, S.count).map((c, i) =>
          `<input id="name${i}" data-name="${i}" style="--seat:${c}" maxlength="14" autocomplete="off"
            aria-label="Name of player ${i + 1}" value="${esc(S.names[i])}">`).join('')}</div></fieldset>
        <fieldset><legend>Matching rule</legend>${seg('mode', [['classic', 'Classic'], ['strict', 'All different']])}</fieldset>
        <p class="muted">${S.mode === 'classic'
          ? 'Number, shape, color and fill must each be all the same or all different.'
          : 'Number, shape and color must all be different on the three cards. Fill doesn’t matter.'}</p>
        <fieldset><legend>Seconds per turn</legend>${seg('secs', [[30, '30'], [60, '60'], [90, '90']])}</fieldset>
        <fieldset><legend>Run length</legend>${seg('floors', [[8, '8 floors'], [12, '12 floors'], [16, '16 floors']])}</fieldset>
        <div class="go">
          ${g && !g.over ? '<button class="primary" data-act="resume">Resume game</button>' : ''}
          <button class="${g && !g.over ? '' : 'primary'}" data-act="start">${g ? 'New game' : 'Deal the cards'}</button>
        </div>
        <h2>How a run goes</h2>
        <ul>
          <li>Each turn you get a fresh board, hidden until you tap Start.</li>
          <li>Find one match before the clock runs out, or lose a heart. Lose all ${CONFIG.hearts} and you’re out.</li>
          <li>A match scores points. Spend them in your shop on dyes, charms, combos and new shapes. Spending never lowers your score.</li>
          <li>Floors get harder. The clock loses ${CONFIG.squeezeSeconds} seconds every ${CONFIG.floorsPerSqueeze} floors, and from floor 3 a match has to be worth a minimum to count. Upgrades make that easier.</li>
          <li>In the shop you can skip ahead on the map. Skipped floors can’t cost you a heart, but they give no points and no shop.</li>
          <li>You get one hint per turn.</li>
        </ul>
        <h2>What counts as a match</h2>
        <p>Cards vary by number, shape, color and fill. In the classic rule, each trait must be the same on all three cards or different on all three. With extra shapes, “different” means any three of them.</p>
        ${example([[1, 'circle', 'red', 'solid'], [2, 'square', 'blue', 'striped'], [3, 'triangle', 'gold', 'outlined']])}
        <p>A match in either rule: everything is different.</p>
        ${example([[1, 'circle', 'red', 'solid'], [2, 'square', 'red', 'solid'], [3, 'triangle', 'red', 'solid']])}
        <p>Classic match: color and fill are the same, number and shape are all different.</p>
      </section>`;
    },

    pass() {
      const p = me();
      const t = S.g.turnState;
      return `<section class="pass center" style="--seat:${SEATS[S.g.turn]}">
        <p class="floor">Floor ${p.floor} of ${S.g.floors}: ${needs(p.floor)}</p>
        <p>${t.started ? 'Paused. Still your turn,' : solo() ? 'Get ready,' : 'Pass the phone to'}</p>
        <h1>${esc(p.name)}</h1>
        <p class="hearts">${hearts(p.hearts)}</p>
        <p><b>${p.total}</b> points · <b>${p.wallet}</b> to spend</p>
        ${chips(p)}
        ${CONFIG.previewDuringHandoff ? boardHTML() : ''}
        <button class="primary" data-act="ready">Start my ${Math.ceil(t.left / 1000)} seconds</button>
        <button data-act="menu">Menu</button>
      </section>`;
    },

    turn(mark) {
      const g = S.g;
      const t = g.turnState;
      return `<section class="play">
        <div class="turnbar" style="--seat:${SEATS[g.turn]}">
          <span class="who">${esc(me().name)}</span><span class="hearts">${hearts(me().hearts)}</span>
          <span class="clock" id="time">${Math.ceil(t.left / 1000)}</span>
          <i id="timebar" style="width:${(100 * t.left) / fullTime()}%"></i>
        </div>
        ${boardHTML(mark)}
        <div class="scores">${g.players.map((p, i) =>
          `<div style="--seat:${SEATS[i]}" class="${p.hearts ? '' : 'out'}"><span>${esc(p.name)}</span><b>${p.total}</b></div>`).join('')}</div>
        <div class="tools"><button data-act="menu">Menu</button><p>Floor ${me().floor}/${g.floors}${R.minimumFor(me().floor) ? `<br>needs ${R.minimumFor(me().floor)}+` : ''}</p>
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
        const art = u.attr === 'color' ? glyph('circle', u.value, 'solid')
          : u.attr === 'shape' || u.kind === 'unlock' ? glyph(u.value, 'gold', u.kind === 'unlock' ? 'striped' : 'solid')
          : u.attr === 'fill' ? glyph('circle', 'blue', u.value)
          : `<span class="symbol">${u.kind === 'combo' ? '✦' : u.kind === 'heart' ? '♥' : '⧗'}</span>`;
        return `<button class="item" data-act="buy" data-id="${id}" ${p.wallet < price || !R.canOffer(u, p, S.g.mode) ? 'disabled' : ''}>
          <span class="art">${art}</span>
          <span><b>${u.name}${level ? ` <em>level ${level + 1}</em>` : ''}</b><span>${u.text}</span></span>
          <span class="price">${price}</span>
        </button>`;
      }).join('');
      return `<section>
        <div class="turnbar" style="--seat:${SEATS[S.g.turn]}"><span class="who">${esc(p.name)}</span>
          <span class="hearts">${hearts(Math.max(0, p.hearts))}</span></div>
        <p class="result ${score ? '' : 'fail'}">${score
          ? `Match! +${score.total}${score.mult > 1 ? ` <small>(${score.base + score.bonus} × ${+score.mult.toFixed(1)})</small>` : ''}`
          : out ? 'Out of hearts' : 'Time’s up. You lose a heart.'}</p>
        ${mapHTML()}
        ${stop ? '' : `<div class="row"><h2>Shop</h2><span class="price">${p.wallet} to spend</span></div>
          ${items || '<p class="muted">Sold out.</p>'}
          <button data-act="reroll" ${p.wallet < S.g.shop.rerollCost ? 'disabled' : ''}>Restock (${S.g.shop.rerollCost})</button>
          ${chips(p)}`}
        <div class="go"><button class="primary" data-act="done">${!stop && S.g.shop.next > p.floor + 1 ? `Skip to floor ${S.g.shop.next}`
          : !solo() ? 'Done, pass the phone' : stop ? 'See results' : 'Next floor'}</button></div>
      </section>`;
    },

    over() {
      if (solo()) {
        const p = S.g.players[0];
        return `<section class="center">
          <h1>${p.hearts > 0 ? 'Run cleared!' : `Fell on floor ${p.floor}`}</h1>
          <div class="big">${p.total}</div>
          <p class="muted">${S.g.record ? 'New best for this setup' : `Best for this setup: ${S.g.best}`}</p>
          ${chips(p)}
          <button class="primary" data-act="menu">Play again</button>
        </section>`;
      }
      const ranked = S.g.players.slice().sort((a, b) => (b.hearts > 0) - (a.hearts > 0) || b.total - a.total);
      const tied = ranked.filter((p) => p.total === ranked[0].total && (p.hearts > 0) === (ranked[0].hearts > 0));
      return `<section class="center">
        <h1>${tied.length > 1 ? `${tied.map((p) => esc(p.name)).join(' and ')} tie` : `${esc(ranked[0].name)} wins`}</h1>
        <ol class="ranks">${ranked.map((p) =>
          `<li style="--seat:${SEATS[S.g.players.indexOf(p)]}"><span>${esc(p.name)} ${p.hearts > 0 ? '' : '(out)'}</span><b>${p.total}</b></li>`).join('')}</ol>
        <button class="primary" data-act="menu">Play again</button>
      </section>`;
    },
  };

  let shown = '';
  function render(mark) {
    app.innerHTML = screens[view](mark);
    app.dataset.screen = view;
    if (view !== shown) { shown = view; window.scrollTo(0, 0); }
  }

  const actions = {
    opt(el) {
      const { key, v } = el.dataset;
      S[key] = key === 'mode' ? v : +v;
      go('menu');
    },
    start: newGame,
    resume() { go(S.g.phase); },
    menu() {
      if (busy) return;
      pause();
      go('menu');
    },
    ready: start,
    pick: (el) => pick(+el.dataset.i),
    hint,
    buy: (el) => buy(el.dataset.id),
    reroll,
    done: advance,
    jump: (el) => jump(+el.dataset.floor),
  };

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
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
