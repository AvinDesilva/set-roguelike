// Screens and turn flow. All rules live in rules.js.
(function () {
  'use strict';
  const R = window.Rules;
  const { CONFIG } = R;
  const KEY = 'shape-triples-rogue-v1';
  const app = document.getElementById('app');
  const { Online, Friends, Rooms } = window;
  // Deep player tiles, one per seat.
  const SEATS = ['#f4a9bb', '#f5d584', '#9fe3bf', '#a9bdfa', '#d3b8f5'];

  let S = {
    names: ['Player 1', 'Player 2', 'Player 3', 'Player 4', 'Player 5'],
    count: 2, mode: 'classic', secs: 90, floors: 12, speed: 0, g: null, settings: 2,
  };
  let view = 'menu'; // menu | join | lobby | pass | turn | shop | over
  let invite = null; // the game an invite link points to, while the name is being typed
  let entering = false, leaving = false;
  let sel = [], hints = [], hinted = false, busy = false;
  let tab = 'setup'; // setup | info, on the menu
  let quip = ''; // Biscuit's reaction to the last setup choice
  let ask = null; // open shop dialog: { type: 'sell' | 'swap', id }
  let peek = false; // the other players are showing, on the ready screen
  let due = 0, ticker = 0, toastTimer = 0, redraw = 0;

  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* play unsaved */ } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const nameOf = (i) => S.names[i] || 'Player ' + (i + 1);
  const me = () => S.g.players[S.g.turn];
  const solo = () => S.g.players.length === 1;
  // A group game on separate phones. `S.g.turn` is then always this phone's player.
  const apart = () => !!S.g?.room;
  // Who catch-up is judged against (see Rooms.sameTurns).
  const rivalry = () => (apart() ? Rooms.sameTurns(S.g.players, S.g.turn) : S.g.players);
  const freshPlayer = () => ({
    hearts: CONFIG.hearts, total: 0, wallet: 0, upgrades: {}, floor: 1, path: [], done: false, hist: [],
  });
  // Solo best scores are kept per setup, so short and long runs don't compete.
  const bestKey = () => `${S.g.floors}-${S.g.mode}-${S.g.secs}${S.g.speed ? '-speed' : ''}`;
  const hearts = (n) => '♥'.repeat(n) + `<span class="lost">${'♥'.repeat(CONFIG.hearts - n)}</span>`;
  // The id of the boss gimmick on a floor, if it has one.
  const gimmick = (floor) => (R.isBoss(floor) ? S.g.bosses[R.actOf(floor) - 1] : null);
  const upsOn = (floor) => (gimmick(floor) === 'jam' ? {} : me().upgrades);
  const timeOn = (floor) => R.turnSeconds(S.g.secs, floor, upsOn(floor));
  const fullTime = () => S.g.turnState?.full || timeOn(me().floor) * 1000;
  // What counts during this turn: a chewed charm is off.
  const turnUps = () => R.activeUpgrades(upsOn(me().floor), S.g.turnState.chewed);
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
  // Its shadow is a second, dark copy of the shape. A CSS drop-shadow filter is slow on phones.
  const glyph = (shape, color, fill) => {
    const path = (cls, solid, stripe) => `<path class="${cls}" d="${PATHS[shape]}" fill="${
      fill === 'solid' ? solid : fill === 'striped' ? `url(#stripe-${stripe})` : 'none'}"/>`;
    return `<svg viewBox="0 0 100 100" class="glyph ${color}" aria-hidden="true">${
      path('shade', 'currentColor', 'shade')}${path('', `url(#solid-${shape}-${color})`, color)}</svg>`;
  };
  // A card's shapes, in one line. The card's own proportions decide between a row and a column.
  const pips = (c) => `<span class="pips">${glyph(c.shape, c.color, c.fill).repeat(c.count)}</span>`;
  const say = (c) => `${c.count} ${c.color} ${c.fill} ${c.shape}${c.count > 1 ? 's' : ''}`;
  const cardHTML = (c, i, cls = '') =>
    `<label class="card ${cls}" data-act="pick" data-i="${i}">${pips(c)}
      <input type="checkbox" switch aria-label="${say(c)}" ${cls.includes('sel') ? 'checked' : ''} ${i < 0 ? 'disabled' : ''}></label>`;
  const boardHTML = () =>
    `<div class="board">${S.g.turnState.board.map((c, i) =>
      muddy(i) ? `<div class="card mud" data-i="${i}" role="img" aria-label="Muddy card">${PAW}</div>`
        : cardHTML(c, i, (sel.includes(i) ? 'sel' : hints.includes(i) ? 'hint' : '') + (isDark(i) ? ' dark' : ''))).join('')}</div>`;
  // Steps of `every` seconds played so far this turn.
  const beats = (every) => Math.floor((fullTime() - S.g.turnState.left) / (every * 1000));
  // Lights out: the dark row moves down the board.
  const isDark = (i) => gimmick(me().floor) === 'dark' && Math.floor(i / 3) === beats(CONFIG.darkEvery) % 4;
  const muddy = (i) => S.g.turnState.mud?.includes(i);
  const PAW = `<svg viewBox="0 0 40 40" class="paw" aria-hidden="true"><ellipse cx="20" cy="27" rx="10" ry="8"/>
    <circle cx="7" cy="17" r="4.5"/><circle cx="15" cy="9" r="4.5"/><circle cx="25" cy="9" r="4.5"/><circle cx="33" cy="17" r="4.5"/></svg>`;

  // The picked cards on the board, for the ripple to spread from.
  const pads = () => sel.map((i) => app.querySelector(`.board [data-i="${i}"]`));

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
    if (apart()) dropRoom();
    ask = null;
    S.g = {
      mode: S.mode, secs: S.secs, floors: S.floors, speed: S.speed, turn: 0, over: false,
      // Only a solo run counts for an account, and only the one signed in when it began.
      account: S.count === 1 && Online.ready ? Online.user()?.id : null,
      bosses: R.rollBosses(S.floors),
      players: Array.from({ length: S.count }, (_, i) => ({ name: nameOf(i), ...freshPlayer() })),
    };
    prepare();
  }

  // Every turn gets a fresh board, so watching the last player earns nothing.
  function prepare() {
    const g = S.g;
    const p = me();
    g.phase = 'pass';
    // A trick sent by another player lands now.
    let hex = p.hex || null;
    delete p.hex;
    // On separate phones it waits on the server until the next turn is dealt.
    if (apart() && g.pending && g.pending.n !== g.applied) {
      const from = g.players.findIndex((o) => o.seat === g.pending.from);
      if (from >= 0 && R.TRICKS[g.pending.id]) hex = { id: g.pending.id, from };
      g.applied = g.took = g.pending.n;
    }
    const chewed = hex?.id === 'chew' ? R.chewPick(p.upgrades) : null;
    const ups = R.activeUpgrades(upsOn(p.floor), chewed);
    const underdog = R.isUnderdog(rivalry(), g.turn);
    const counts = (cards) => R.scoreSet(cards, ups, underdog).total >= R.minimumFor(p.floor);
    const board = R.dealBoard(R.shapesFor(p.upgrades), g.mode, Math.random, counts,
      gimmick(p.floor) === 'fetch' ? 2 : 1);
    let seconds = R.turnSeconds(g.secs, p.floor, ups);
    if (hex?.id === 'leash') seconds = R.leashed(seconds);
    g.turnState = {
      board, hex, chewed, underdog,
      mud: hex?.id === 'mud' ? R.mudCards(board, g.mode, Math.random, counts) : [],
      full: seconds * 1000, left: seconds * 1000, started: false,
      zoomed: 0, // Zoomies so far
      found: null, // the first match of a Double fetch
    };
    sel = []; hints = []; hinted = false;
    go('pass');
  }

  function go(next) {
    view = next;
    peek = false;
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
    // Written only when they change, so most ticks leave the page alone.
    const [time, bar] = [document.getElementById('time'), document.getElementById('timebar')];
    const secs = String(Math.ceil(ms / 1000));
    if (time.textContent !== secs) time.textContent = secs;
    const width = Math.round((200 * ms) / fullTime()) / 2 + '%';
    if (bar.style.width !== width) bar.style.width = width;
    app.querySelector('.turnbar').classList.toggle('low', ms <= 5000);
    if (t.mud?.length && ms <= fullTime() / 2) {
      t.mud = [];
      render();
    }
    if (gimmick(me().floor) === 'dark')
      app.querySelectorAll('.board .card').forEach((el) => el.classList.toggle('dark', isDark(+el.dataset.i)));
    if (gimmick(me().floor) === 'zoom' && beats(CONFIG.zoomEvery) > t.zoomed && ms > 0) zoom();
    if (changed) save();
    if (ms <= 0) finish(null);
  }

  // Zoomies: some cards trade places. Picks, hints and mud travel with their cards.
  function zoom() {
    const t = S.g.turnState;
    t.zoomed = beats(CONFIG.zoomEvery);
    const to = R.zoomies(t.board.length);
    const rects = [...app.querySelectorAll('.board .card')].map((el) => el.getBoundingClientRect());
    const board = [];
    t.board.forEach((c, i) => (board[to[i]] = c));
    t.board = board;
    [sel, hints, t.mud] = [sel, hints, t.mud].map((list) => list.map((i) => to[i]));
    clearTimeout(redraw);
    render();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    to.forEach((now, was) => {
      if (now === was) return;
      const el = app.querySelector(`.board [data-i="${now}"]`);
      const box = el.getBoundingClientRect();
      el.style.zIndex = 1;
      const run = el.animate([
        { transform: `translate(${rects[was].left - box.left}px, ${rects[was].top - box.top}px)` },
        { transform: 'none' },
      ], { duration: 430, easing: window.FX?.PACE || 'ease-out' });
      run.onfinish = () => { el.style.zIndex = ''; };
    });
  }

  // Stops the clock, keeps the time left and hides the cards.
  function pause() {
    if (view !== 'turn' || busy) return;
    clearInterval(ticker);
    S.g.turnState.left = Math.max(1, due - Date.now());
    sel = [];
    go('pass');
  }

  // `spare` is the match of a Double fetch that didn't score.
  function finish(score, spare) {
    clearInterval(ticker);
    busy = true;
    const p = me();
    if (score && S.g.speed) {
      const speed = R.speedBonus(due - Date.now(), fullTime());
      score = { ...score, speed, total: score.total + speed };
    }
    if (score) { p.total += score.total; p.wallet += score.total; }
    else p.hearts--;
    p.path[p.floor - 1] = score ? 'clear' : 'miss';
    p.hist?.push(p.total);
    p.done = p.floor >= S.g.floors;
    S.g.phase = 'shop';
    S.g.last = { score };
    S.g.shop = {
      offers: R.rollShop(p, S.g.mode), rerollCost: 20, next: p.floor + 1,
      trick: R.rollTrick(rivalry(), S.g.turn, Math.random, (o) => gimmick(o.floor) === 'jam'),
    };
    ask = null;
    // A match sends a wave across the screen; beating a boss or finishing the climb, a bigger one.
    if (score) window.FX?.burst(R.isBoss(p.floor) || p.done ? 5 : 4, R.isBoss(p.floor) || p.done ? '#f2c14e' : '#7be0a4', pads());
    // The score is saved before the show starts, so the animation is only for watching.
    save();
    if (apart()) sync();
    const done = () => { busy = false; sel = []; hints = []; go('shop'); };
    if (score) return showScore(score, spare, done);
    toast('Time’s up', 1100, true);
    setTimeout(done, 1100);
  }

  // The winning cards, shown in place of the board.
  const face = (i, cls = 'card') => {
    const c = S.g.turnState.board[i];
    return `<div class="${cls}" role="img" aria-label="${say(c)}">${pips(c)}</div>`;
  };

  // Every other match on the board that would have counted, best first.
  function otherMatches(used) {
    const t = S.g.turnState;
    const key = (s) => s.slice().sort((a, b) => a - b).join();
    const skip = used.map(key);
    return R.findSets(t.board, S.g.mode)
      .filter((s) => !skip.includes(key(s)))
      .map((s) => ({ cards: s, total: worth(s.map((i) => t.board[i])) }))
      .filter((m) => m.total >= R.minimumFor(me().floor))
      .sort((a, b) => b.total - a.total);
  }

  // Shows only as many of the other matches as fit, and says how many are left.
  function trim(others) {
    const list = others.querySelector('ul');
    const over = () => others.scrollHeight > others.clientHeight + 1 && list.children.length;
    let cut = 0;
    for (; over(); cut++) list.lastChild.remove();
    if (!cut) return;
    const title = others.querySelector('h2');
    const say = () => { title.textContent = `Other matches, and ${cut} more`; };
    // The longer heading can wrap, so check the fit again with it in place.
    for (say(); over(); cut++, say()) list.lastChild.remove();
  }

  // Swaps the board for the picked cards, the sum and the matches that were missed.
  function winScreen(spare) {
    const play = app.querySelector('.play');
    const from = sel.map((i) => app.querySelector(`.board [data-i="${i}"]`).getBoundingClientRect());
    const missed = otherMatches(spare ? [sel, spare] : [sel]);
    const win = document.createElement('div');
    win.className = 'win';
    win.innerHTML = `<div class="chosen">${sel.map((i) => face(i, 'card good')).join('')}</div>${
      spare ? `<div class="chosen spare">${spare.map((i) => face(i)).join('')}<span>+${
        worth(spare.map((i) => S.g.turnState.board[i]))}</span></div>` : ''}
      <div class="tally"></div>
      <div class="others ${missed.length <= 4 ? 'few' : ''}"><h2>${missed.length ? 'Other matches' : 'No other matches counted'}</h2><ul>${missed.map((m) =>
        `<li>${m.cards.map((i) => face(i, 'mini')).join('')}<b>+${m.total}</b></li>`).join('')}</ul></div>
      <button class="primary next">Continue</button>`;
    play.querySelectorAll(':scope > .board, :scope > .scores, :scope > .tools').forEach((el) => el.remove());
    play.classList.add('winning');
    const charmRow = play.querySelector(':scope > .charms');
    play.appendChild(win);
    if (charmRow) win.querySelector('.tally').after(charmRow);

    // The picked cards fly from their places on the board.
    const cards = [...win.querySelector('.chosen').querySelectorAll('.card')];
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cards.forEach((el, k) => {
        const to = el.getBoundingClientRect();
        el.animate([
          { transform: `translate(${from[k].left - to.left}px, ${from[k].top - to.top}px) scale(${from[k].width / to.width}, ${from[k].height / to.height})`, transformOrigin: '0 0' },
          { transform: 'none', transformOrigin: '0 0' },
        ], { duration: 380, easing: window.FX?.PACE || 'ease-out' });
      });
    }
    return { cards, panel: win.querySelector('.tally'), others: win.querySelector('.others') };
  }

  // Plays a match like a slot machine: cards swell as they add chips, traits and
  // combos pump the mult, then the two multiply into the player's total.
  // The clock is already stopped. Tapping hurries it along, and Continue leaves at any point.
  function showScore(score, spare, done) {
    const g = S.g;
    const { cards, panel, others } = winScreen(spare);
    const term = (cls, unit, value) => `<span class="term ${cls}"><b>${value}</b><small>${unit}</small></span>`;
    // One equation that fills in from left to right: chips × mult (+ time) = points.
    panel.innerHTML = `<p class="tally-label">${gimmick(me().floor) === 'fetch' ? 'Your better match scores' : 'Match!'}</p>
      <div class="tally-sum">${term('chipsbox', 'chips', 0)}<i>×</i>${term('multbox', 'mult', 0)}${
        score.speed ? `<i>+</i>${term('timebox', 'time', '?')}` : ''}<i>=</i>${term('totalbox', 'points', '?')}</div>
      <p class="tally-total"><span>${esc(me().name)}: <b>${me().total - score.total}</b></span></p>`;
    // Only now is the sum at full height, leaving the real space for the list.
    trim(others);
    const [label, chipsBox, multBox, timeBox, totalBox, totalLine] =
      ['.tally-label', '.chipsbox b', '.multbox b', '.timebox b', '.totalbox b', '.tally-total']
        .map((s) => panel.querySelector(s));

    let fast = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let wake = null;
    const hurry = () => { fast = true; if (wake) wake(); };
    // Attached after this tap has finished, so the third card does not skip the show.
    setTimeout(() => app.addEventListener('pointerdown', hurry), 0);
    let timer = 0;
    const wait = (ms) => new Promise((resolve) => {
      if (fast) ms = Math.min(ms, 30);
      timer = setTimeout(resolve, ms);
      wake = () => { clearTimeout(timer); resolve(); };
    });
    const button = app.querySelector('.win .next');
    button.addEventListener('click', () => {
      clearTimeout(timer); // the show stops here
      app.removeEventListener('pointerdown', hurry);
      if (S.g === g) done();
    }, { once: true });
    const bump = (el) => { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); };
    const lift = (card) => { bump(card); window.FX?.shine(card); };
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
      let beat = 300;
      await wait(250);
      button.classList.add('shown');
      for (const step of score.steps) {
        step.ids?.forEach((id) => {
          const charm = app.querySelector(`.play .charm[data-id="${id}"]`);
          if (charm) { charm.scrollIntoView({ block: 'nearest', inline: 'nearest' }); bump(charm); }
        });
        label.textContent = step.chips ? `${step.label} +${step.chips} chips` : step.label;
        if (step.chips) {
          chips += step.chips;
          lift(cards[step.card]);
          pop(cards[step.card], `+${step.chips}`);
          chipsBox.textContent = show(chips);
          bump(chipsBox.parentNode);
        } else {
          mult = step.times ? mult * step.times : mult + step.mult;
          cards.forEach(lift);
          multBox.textContent = show(mult);
          bump(multBox.parentNode);
          label.textContent += step.times ? ` ×${step.times} mult` : ` +${step.mult} mult`;
        }
        await wait(beat);
        beat = Math.max(150, beat - 30);
      }
      if (score.speed) {
        label.textContent = `Time bonus +${score.speed}`;
        timeBox.textContent = score.speed;
        bump(timeBox.parentNode);
        await wait(350);
      }
      label.textContent = 'Multiply!';
      await wait(250);
      await roll(totalBox, 0, score.total, 400);
      panel.classList.add('slam');
      window.FX?.burst(3, '#f2c14e', [panel]);
      bump(totalBox.parentNode);
      await wait(150);
      await roll(totalLine.querySelector('b'), me().total - score.total, me().total, 250);
      bump(totalLine);
      app.removeEventListener('pointerdown', hurry);
      // Nothing moves on without Continue, so there is time to read it all.
      others.classList.add('shown');
      label.textContent = '';
      button.focus({ preventScroll: true });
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
      let spare = null;
      if (gimmick(me().floor) === 'fetch') {
        const t = S.g.turnState;
        const same = t.found && sel.every((n) => t.found.includes(n));
        if (!t.found || same) {
          mark('good');
          if (!same) window.FX?.burst(3, '#7be0a4', pads());
          if (!same) t.found = sel.slice();
          sel = []; hints = [];
          save();
          toast(same ? 'You already fetched that one.' : 'One down. Fetch another!', 1500, same);
          redraw = setTimeout(() => { if (view === 'turn' && !busy) render(); }, 700);
          return;
        }
        // The better of the two scores.
        const first = t.found.map((n) => t.board[n]);
        if (worth(first) > value) [sel, spare] = [t.found.slice(), sel];
        else spare = t.found;
      }
      mark('good');
      return finish(scoreOf(sel.map((n) => S.g.turnState.board[n])), spare);
    }
    mark('bad');
    window.FX?.burst(3, '#f4768f', pads());
    sel = [];
    toast(reason || `A match, but worth ${value}. This floor needs ${need}.`, 1800, true);
    redraw = setTimeout(() => { if (view === 'turn' && !busy && !sel.length) mark(); }, 700);
    if (gimmick(me().floor) === 'fuse') {
      due -= CONFIG.fuseCost * 1000;
      const clockEl = document.getElementById('time');
      clockEl.classList.remove('burn'); void clockEl.offsetWidth; clockEl.classList.add('burn');
      clock();
    }
  }

  function hint() {
    if (view !== 'turn' || busy || hinted || gimmick(me().floor) === 'jam') return;
    const { found } = S.g.turnState;
    const sets = R.findSets(S.g.turnState.board, S.g.mode)
      .filter((s) => !s.some(muddy) && !(found && s.every((i) => found.includes(i))));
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
    if (apart()) {
      // Nobody takes a turn from anybody: carry on, or wait for the others to finish.
      if (!Rooms.isOver(g.players) && Rooms.climbing(p)) prepare();
      else {
        g.over = Rooms.isOver(g.players);
        g.phase = 'over';
        go('over');
      }
      return sync();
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
        post(g);
      }
      return go('over');
    }
    g.turn = next;
    prepare();
  }

  // Sends a finished solo run to the player's account. It waits on the phone if it can't go yet.
  function post(g) {
    const user = g.account && Online.user();
    if (!user || user.id !== g.account) return;
    // The leaderboard has no board for time-bonus runs yet, so they stay off it.
    if (g.speed) return;
    g.saved = 'Saving to your account…';
    const p = g.players[0];
    Online.submit({ floors: g.floors, mode: g.mode, secs: g.secs, score: p.total, cleared: p.hearts > 0 })
      .then((result) => {
        g.saved = {
          sent: `Saved for ${user.name}`,
          waiting: 'Not sent yet. It will go when you’re back online.',
          signedout: `You were signed out. Sign in as ${user.name} to send this score.`,
          rejected: 'The leaderboard didn’t accept this score.',
        }[result];
        if (S.g === g && view === 'over') go('over');
      });
  }

  // The floors a player may move to: the next one, or the one after it to skip.
  function reachable(p) {
    const next = p.floor + 1;
    if (p.hearts <= 0 || p.done) return [];
    return R.canSkip(next, p.path) ? [next, next + 1] : [next];
  }

  // Picking a floor, from the map or the skip button, gets a word from Biscuit.
  function jump(floor) {
    const p = me();
    if (!reachable(p).includes(floor) || floor === S.g.shop.next) return;
    S.g.shop.next = floor;
    said(floor > p.floor + 1 ? skipNews(p.floor, floor) : `Floor ${floor} it is. No shortcuts.`);
  }

  // How the floor being skipped to differs from the one just played.
  function skipNews(from, to) {
    const news = [];
    const [was, now] = [R.minimumFor(from), R.minimumFor(to)];
    if (R.isBoss(to)) news.push(`the boss brings ${R.GIMMICKS[gimmick(to)].name}`);
    if (now !== was) news.push(`matches must be worth ${now}+`);
    if (timeOn(to) !== timeOn(from)) news.push(`you get ${timeOn(to)} seconds, not ${timeOn(from)}`);
    return news.length ? `Skipping floor ${to - 1}? On floor ${to}, ${news.join(', ')}.`
      : `Skipping floor ${to - 1}? Floor ${to} plays like your last one.`;
  }

  function skip() {
    const p = me();
    const can = reachable(p);
    const next = p.floor + 1;
    if (can.length > 1) return jump(S.g.shop.next === can[1] ? can[0] : can[1]);
    // Boss floors and a spent skip both get the button shaken back.
    said(R.isBoss(next) ? `Uh-uh. Floor ${next} is a boss. Nobody sneaks past me.`
      : 'You used this act’s skip. Paws on the floor.', 'smug');
    app.querySelector('[data-act="skip"]').classList.add('refuse');
    navigator.vibrate?.([40, 60, 40]);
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
      ${can.length ? `<p class="muted">${R.isBoss(next) ? `Boss floor ${next}, ${R.GIMMICKS[gimmick(next)].name}` : `Floor ${next}`}: ${timeOn(next)} seconds, ${needs(next)}. ${about}</p>` : ''}`;
  }

  // Biscuit says something about what just changed hands.
  function said(text, mood = 'happy') {
    Object.assign(S.g.last, { bought: true, says: text, mood });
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

  async function trick() {
    const p = me();
    const t = S.g.shop.trick;
    if (!t || p.wallet < t.price || S.g.players[t.target].hex) return;
    if (apart()) return trickAway(p, t);
    p.wallet -= t.price;
    S.g.players[t.target].hex = { id: t.id, from: S.g.turn };
    S.g.shop.trick = null;
    said(`Sent. ${esc(S.g.players[t.target].name)} won’t like that.`);
  }

  // The same, for a player on another phone. The points come back if it can't be sent.
  async function trickAway(p, t) {
    const g = S.g;
    const target = g.players[t.target];
    p.wallet -= t.price;
    g.shop.trick = null;
    said(`Sent. ${esc(target.name)} won’t like that.`);
    let sent = false;
    try { sent = await Rooms.trick(g.room, target.seat, t.id); } catch (e) { /* refunded below */ }
    if (sent || S.g !== g) return;
    p.wallet += t.price;
    save();
    if (view === 'shop') render(true);
    toast('That trick didn’t get through. Points returned.', 2200, true);
  }

  // ---------- separate phones ----------
  const inviteLink = () => Rooms.linkFor(location.origin + location.pathname, S.g.room.code);

  // Asks what to call this player, to start a new game or to join the one in a link.
  function askName(code) {
    invite = code;
    go('join');
    document.getElementById('guest')?.focus();
  }

  async function enterRoom() {
    if (entering) return;
    S.guest = document.getElementById('guest')?.value ?? S.guest;
    const name = (S.guest || '').trim();
    if (!name) {
      document.getElementById('guest')?.focus();
      return toast('Type your name first.', 1500, true);
    }
    entering = true;
    const code = invite;
    const setup = { mode: S.mode, secs: S.secs, floors: S.floors, speed: S.speed, bosses: R.rollBosses(S.floors) };
    try {
      const room = code ? await Rooms.join(code, name) : await Rooms.create(name, setup);
      if (apart()) dropRoom();
      // A pass-the-phone or solo game in progress waits until this one is left.
      S.local = S.g;
      S.g = { room, ...setup, turn: 0, over: false, started: false, phase: 'lobby', players: [] };
      invite = null;
      go('lobby');
      sync();
    } catch (e) {
      toast(e.message, 2600, true);
    }
    entering = false;
  }

  // Lets go of the game on other phones and brings back whatever was on this one.
  function dropRoom() {
    const g = S.g;
    // Someone who has finished keeps their place in the results.
    if (!g.started || (!g.over && Rooms.climbing(me()))) Rooms.leave(g.room).catch(() => {});
    S.g = S.local || null;
    delete S.local;
    leaving = false;
    ask = null;
  }

  function leave() {
    clearInterval(ticker);
    if (apart()) dropRoom();
    invite = null;
    tab = 'setup';
    go('menu');
  }

  const signature = () => JSON.stringify([S.g.started, S.g.over,
    S.g.players.map((p) => [p.name, p.total, p.hearts, p.floor, p.done, p.gone, p.upgrades, p.idle > 120])]);

  // Tells the server where this player stands and hears where the others do.
  let syncing = false;
  let again = false;
  async function sync() {
    if (!apart() || document.hidden) return;
    const g = S.g;
    // Nothing left to hear once the results are final.
    if (g.over && g.reported && !g.players.some(Rooms.climbing)) return;
    if (syncing) return (again = true);
    syncing = true;
    again = false;
    const final = g.started && !Rooms.climbing(g.players[g.turn]);
    try {
      const res = await Promise.race([
        Rooms.sync(g.room, g.started ? Rooms.stateOf(g.players[g.turn]) : null, g.took ?? null),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
      ]);
      g.lost = 0;
      if (final) g.reported = true;
      if (S.g === g) heard(res);
    } catch (e) {
      if (S.g === g && !g.over) {
        if (e.message === 'That game has ended.') {
          if (!busy) {
            toast(e.message, 2600, true);
            leave();
          }
        } else if ((g.lost = (g.lost || 0) + 1) === 3) toast('Lost the connection. Still trying.', 2600, true);
      }
    }
    syncing = false;
    if (again) sync();
  }

  function heard(res) {
    const g = S.g;
    const before = signature();
    if (!g.started) {
      Object.assign(g, Rooms.cleanSetup(res.setup));
      g.players = res.players.map((p) => ({ seat: p.seat, name: String(p.name) }));
      g.room.host = res.players[0].seat === g.room.seat;
      if (res.started) {
        g.started = true;
        g.turn = g.players.findIndex((p) => p.seat === g.room.seat);
        g.players = g.players.map((p) => ({ ...p, ...freshPlayer(), gone: false }));
        prepare();
        return;
      }
    } else {
      g.players = Rooms.merge(g.players, res.players, g.room.seat, freshPlayer);
      g.pending = res.hex;
      if (g.took && res.hex?.n !== g.took) delete g.took;
      if (me().gone && !busy) {
        toast('The others finished without you.', 2600, true);
        return leave();
      }
      // Between turns is when a game that has been decided ends.
      if (!g.over && Rooms.isOver(g.players) && (view === 'pass' || (view === 'over'))) {
        g.over = true;
        g.phase = 'over';
        return go('over');
      }
    }
    save();
    if (signature() === before || busy) return;
    if (view === 'turn') {
      app.querySelectorAll('.scores > div').forEach((el, i) => {
        el.querySelector('b').textContent = g.players[i].total;
        el.classList.toggle('out', !g.players[i].hearts);
      });
    } else if (['lobby', 'pass', 'shop', 'over'].includes(view) && !ask && !app.querySelector('.tip')) render(true);
  }

  async function share() {
    const url = inviteLink();
    try {
      if (navigator.share) return await navigator.share({ title: 'Terino', text: 'Play Terino with me', url });
      await navigator.clipboard.writeText(url);
      toast('Link copied.', 1500);
    } catch (e) {
      if (e.name !== 'AbortError') toast('Couldn’t share. Let them scan the code.', 2200, true);
    }
  }

  function qr(text) {
    if (!window.qrcode) return '';
    const code = window.qrcode(0, 'M');
    code.addData(text);
    code.make();
    return `<div class="qr" role="img" aria-label="QR code that opens this game">${
      code.createSvgTag({ scalable: true, margin: 0 })}</div>`;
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

  const BOSS_LINES = {
    dark: 'Boss floor. I chewed through a cable. Mind the dark.',
    zoom: 'Boss floor. I had a lot of kibble. ZOOMIES!',
    fuse: 'Boss floor. I’m grumpy. Don’t guess.',
    jam: 'Boss floor. I unplugged your toys. Just you and your nose.',
    fetch: 'Boss floor. One fetch is for puppies. Bring me two.',
  };

  function challenge() {
    // On a boss floor the rule of its gimmick is part of what Biscuit says.
    const boss = R.GIMMICKS[gimmick(me().floor)];
    const rule = boss ? `<span class="rule"><b>${boss.name}.</b> ${boss.text}</span>` : '';
    if (S.g.turnState.started) return host('idle', 'Catching your breath? Your cards are waiting.' + rule);
    const need = R.minimumFor(me().floor);
    const what = need ? `a match worth ${need}` : 'one match';
    if (boss) return host('smug', BOSS_LINES[gimmick(me().floor)] + rule);
    const hex = S.g.turnState.hex;
    if (hex) return host('happy', `A present from ${esc(S.g.players[hex.from].name)}. Find ${what} anyway.`);
    return host('smug', line([
      `Find ${what}. Bet you can’t.`,
      `I hid ${what} in there. Go fetch.`,
      `Floor ${me().floor} wants ${what}. Impress me.`,
    ]));
  }

  function keeper(score) {
    const p = me();
    const result = score
      ? `<b class="result">Match! +${score.total}${score.chips ? ` <small><em class="c">${score.chips} chips</em> × <em class="m">${+score.mult.toFixed(1)} mult</em>${score.speed ? ` + ${score.speed} time` : ''}</small>` : ''}</b>`
      : `<b class="result fail">${p.hearts <= 0 ? 'Out of hearts' : 'Time’s up. You lose a heart.'}</b>`;
    const [mood, says] = S.g.last.bought ? [S.g.last.mood || 'happy', S.g.last.says || 'Sold! It suits you.']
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
    speed: { 0: 'No rush. Sniff it out.', 1: 'Faster paws, more points.' },
  };

  // ---------- charms ----------
  const icon = (body) => `<svg viewBox="0 0 40 40" class="icon" aria-hidden="true">${body}</svg>`;
  const dot = (x, y, color, r = 6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--${color})"/>`;
  // Icons are drawn on a 40 by 40 grid. Each shows the color, shape or fill it boosts.
  const fill = (color, d) => `<path d="${d}" fill="var(--${color})"/>`;
  const stroke = (color, d, width = 3) =>
    `<path d="${d}" fill="none" stroke="var(--${color})" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const navy = (d, width) => stroke('bg', d, width);
  const BONE = 'M12 16H28C27 8 39 7 37.5 15.5Q36.5 18.5 34 20Q36.5 21.5 37.5 24.5C39 33 27 32 28 24H12C13 32 1 33 2.5 24.5Q3.5 21.5 6 20Q3.5 18.5 2.5 15.5C1 7 13 8 12 16Z';
  // A short mast with signal rings, broadcasting the shape it unlocks.
  const beacon = (shape) => fill('peri', 'M13 37l4-13h6l4 13z') + fill(shape.color, shape.d)
    + stroke('peri', 'M9 5q-5 8 0 16M31 5q5 8 0 16');
  const ICONS = {
    // Laser pointer and the dot every cat chases.
    'color-red': icon(fill('muted', 'M3 30l14-14 7 7-14 14z') + stroke('red', 'M22 18l5-5', 2)
      + dot(31, 9, 'red', 6) + stroke('red', 'M31 19v3M21 9h-3M38 16l1 1', 2)),
    'color-blue': icon('<ellipse cx="22" cy="17" rx="16" ry="9" fill="var(--blue)"/><ellipse cx="22" cy="16" rx="8" ry="3.5" fill="none" stroke="var(--bg)" stroke-width="2"/>'
      + stroke('blue', 'M4 29h12M10 35h14')),
    // Glowing pellets in a pet bowl.
    'color-gold': icon(dot(13, 17, 'gold', 5) + dot(21, 13, 'gold', 5) + dot(28, 18, 'gold', 5)
      + fill('peri', 'M5 22h30l-4 13H9z') + stroke('gold', 'M20 2v3M8 6l2 3M32 6l-2 3', 2)),
    'shape-circle': icon(dot(20, 16, 'gold', 13) + navy('M8 16h24', 2.5) + dot(20, 16, 'bg', 3)
      + stroke('peri', 'M10 34q10 5 20 0M15 37q5 2 10 0', 2.5)),
    'shape-square': icon(fill('gold', 'M7 15h26v22H7z') + fill('gold', 'M7 15L2 7h13l5 8zM33 15l5-8H25l-5 8z')
      + fill('bg', 'M12 22l4 3h8l4-3v9H12z') + dot(17, 27, 'gold', 1.6) + dot(23, 27, 'gold', 1.6)),
    'shape-triangle': icon(fill('gold', 'M20 4l17 30H3z') + dot(20, 18, 'bg', 3) + dot(14, 29, 'bg', 3.5) + dot(26, 28, 'bg', 2.5)),
    'shape-star': icon(fill('gold', 'M20 2l5 11 12 2-9 9 3 13-11-7-11 7 3-13-9-9 12-2z') + dot(16, 20, 'bg', 1.8) + dot(24, 20, 'bg', 1.8)
      + navy('M17 25q3 2 6 0', 1.8)),
    'shape-hexagon': icon(fill('gold', 'M13 3l9 5v10l-9 5-9-5V8zM29 10l8 5v9l-8 5-9-5v-9zM16 23l8 5v7l-8 4-8-4v-7z')
      + navy('M13 3l9 5v10l-9 5-9-5V8zM29 10l8 5v9l-8 5-9-5v-9z', 2)),
    'fill-solid': icon(fill('blue', BONE) + stroke('ink', 'M14 18.5h12', 2)),
    'fill-striped': icon(dot(18, 18, 'blue', 15) + navy('M8 8q10 8 9 26M17 4q10 9 10 27M25 6q7 8 7 19', 2.5)
      + stroke('blue', 'M28 29q2 9 10 6', 2.5)),
    'fill-outlined': icon('<circle cx="18" cy="22" r="13" fill="none" stroke="var(--blue)" stroke-width="3.5"/>'
      + '<circle cx="32" cy="8" r="5" fill="none" stroke="var(--blue)" stroke-width="2.5"/>' + stroke('ink', 'M10 20q1-6 7-7', 2)),
    // A wand toy with one feather of each color.
    prism: icon(stroke('muted', 'M20 38V25') + fill('red', 'M19 25Q2 22 4 7q14 3 15 18z') + fill('blue', 'M20 24q-9-12 0-22 9 10 0 22z')
      + fill('gold', 'M21 25q1-15 15-18 2 15-15 18z')),
    onehue: icon(fill('blue', 'M10 10h20v20H10z') + stroke('blue', 'M15 3v6M25 3v6M15 31v6M25 31v6M3 15h6M3 25h6M31 15h6M31 25h6')
      + '<circle cx="20" cy="20" r="6" fill="var(--bg)"/>' + dot(20, 20, 'blue', 2.5)),
    menagerie: icon(fill('peri', 'M9 3h22v24H9z') + dot(15, 11, 'bg', 3.5) + fill('bg', 'M21 8h7v7h-7zM20 17l5 8H15z')
      + fill('gold', 'M6 30h28l-3 8H9z')),
    // A squeaky mouse sending out rings.
    echo: icon(fill('peri', 'M3 27q0-12 14-12t12 12z') + dot(11, 15, 'peri', 5) + dot(22, 24, 'bg', 1.8)
      + stroke('peri', 'M5 27q-4 8 8 8', 2) + stroke('gold', 'M30 17q4 5 0 10M34 13q7 9 0 18', 2.5)),
    ladder: icon(stroke('muted', 'M20 6v27') + stroke('gold', 'M5 31h13M22 21h13M8 11h13', 5) + dot(27, 15, 'peri', 4)
      + stroke('peri', 'M9 37h22')),
    spectrum: icon('<rect x="3" y="7" width="34" height="28" rx="8" fill="none" stroke="var(--peri)" stroke-width="3"/>'
      + fill('gold', 'M10 21q7-9 15 0-8 9-15 0zM23 21l8-6v12z') + dot(15, 20, 'bg', 1.6) + dot(10, 30, 'red', 2.5)
      + dot(30, 13, 'blue', 2.5) + stroke('peri', 'M10 3h20')),
    // A sleeping cat under a glass dome.
    hourglass: icon(stroke('blue', 'M5 30v-9a15 15 0 0 1 30 0v9') + fill('gold', 'M10 30q0-12 11-11 10 1 10 11z')
      + fill('gold', 'M9 23l1-8 5 4 5-3 1 8z') + navy('M11 23h3M17 23h2', 1.6) + fill('peri', 'M3 30h34v7H3z')),
    lantern: icon('<g fill="var(--blue)" opacity="0.8"><ellipse cx="10" cy="14" rx="9" ry="5" transform="rotate(30 10 14)"/><ellipse cx="30" cy="14" rx="9" ry="5" transform="rotate(-30 30 14)"/></g>'
      + dot(20, 16, 'peri', 6) + '<ellipse cx="20" cy="28" rx="8" ry="9" fill="var(--gold)"/>' + stroke('peri', 'M17 11l-3-7M23 11l3-7', 2)),
    // A robot hand bringing a heart.
    heart: icon(fill('red', 'M20 25C1 13 12-1 20 9c8-10 19 4 0 16z') + stroke('peri', 'M5 28q6 9 15 6l13-6', 5)
      + stroke('peri', 'M5 28v-4', 4)),
    'unlock-star': icon(beacon({ color: 'gold', d: 'M20 2l3 7 8 1-6 6 2 8-7-4-7 4 2-8-6-6 8-1z' })),
    'unlock-hexagon': icon(beacon({ color: 'gold', d: 'M20 3l10 6v11l-10 6-10-6V9z' })),
  };
  const art = (u) => ICONS[u.id];

  // Everything bought is a charm: an icon the owner can tap to read, and sell in the shop.
  function charms(p, chewed, allOff = false) {
    const off = (id) => allOff || id === chewed;
    const owned = R.heldIds(p.upgrades).map((id) => {
      const u = R.upgradeById[id];
      const l = p.upgrades[id];
      return `<button class="charm ${off(id) ? 'chewed' : ''}" data-act="charm" data-id="${id}" data-seat="${S.g.players.indexOf(p)}" aria-label="${
        esc(u.name)}${l > 1 ? `, level ${l}` : ''}${off(id) ? ', off this turn' : ''}">${art(u)}${l > 1 ? `<small>${l}</small>` : ''}</button>`;
    });
    const empty = '<span class="slot" role="img" aria-label="Empty charm slot"></span>';
    return `<div class="charms">${owned.join('')}${empty.repeat(Math.max(0, CONFIG.charmSlots - owned.length))}</div>`;
  }

  // Where everyone else stands, highest score first, to size up before a turn.
  function rivals() {
    if (!peek) return '';
    const others = S.g.players.map((p, seat) => ({ p, seat }))
      .filter(({ seat }) => seat !== S.g.turn)
      .sort((a, b) => b.p.total - a.p.total);
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Other players"><div>
      <ul class="rivals">${others.map(({ p, seat }) =>
      `<li style="--seat:${SEATS[seat]}" class="${p.hearts > 0 ? '' : 'out'}">
        <span><b>${esc(p.name)}</b><small>${
          p.hearts <= 0 ? 'Out' : p.done ? 'Finished' : `${R.isBoss(p.floor) ? 'Boss floor' : 'Floor'} ${p.floor}`}</small></span>
        <b>${p.total}</b>
        ${charms(p)}
      </li>`).join('')}</ul>
      <button data-act="close">Back</button></div></div>`;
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
    const open = app.querySelector('.tip')?.dataset.key;
    closeTip();
    const { id, seat } = el.dataset;
    const key = `${seat}-${id}`;
    if (open === key) return;
    const u = R.upgradeById[id];
    const level = S.g.players[seat].upgrades[id];
    if (view === 'shop') {
      ask = { type: 'sell', id };
      return render();
    }
    const mine = view !== 'over' && +seat === S.g.turn;
    const jammed = mine && gimmick(me().floor) === 'jam';
    const off = mine && S.g.turnState.chewed === id;
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.dataset.key = key;
    tip.setAttribute('role', 'status');
    tip.innerHTML = `<b>${esc(u.name)}${level > 1 ? ` <em>level ${level}</em>` : ''}</b><span>${jammed ? 'Power cut. It does nothing this turn.' : off ? 'Chewed. It does nothing this turn.' : esc(u.text)}</span>`;
    // Inside an open dialog, so screen readers can reach it.
    (el.closest('.sheet > div') || app.querySelector('section')).appendChild(tip);
    const row = el.closest('.charms').getBoundingClientRect();
    tip.style.top = Math.max(8, row.top - tip.offsetHeight - 6) + 'px';
    tipTimer = setTimeout(closeTip, 5000);
  }

  // ---------- screens ----------
  function setup() {
    const g = S.g;
    const going = g && !g.over;
    const invites = Rooms.ready; // friends can join on their own phones
    return `<fieldset><legend>Players</legend>${seg('count', [1, 2, 3, 4, 5].map((n) => [n, n]))}</fieldset>
      <fieldset><legend>Names</legend><div class="names">${SEATS.slice(0, S.count).map((c, i) =>
        `<input id="name${i}" data-name="${i}" style="--seat:${c}" maxlength="14" autocomplete="off"
          aria-label="Name of player ${i + 1}" value="${esc(S.names[i])}">`).join('')}</div></fieldset>
      <fieldset><legend>Matching rule</legend>${seg('mode', [['classic', 'Classic'], ['strict', 'All different']])}</fieldset>
      <fieldset><legend>Seconds per turn</legend>${seg('secs', [[30, '30'], [60, '60'], [90, '90']])}</fieldset>
      <fieldset><legend>Run length</legend>${seg('floors', [[8, '8 floors'], [12, '12 floors'], [16, '16 floors']])}</fieldset>
      <fieldset><legend>Time bonus</legend>${seg('speed', [[0, 'Off'], [1, 'On']])}</fieldset>
      <div class="go">
        ${going ? `<button class="primary" data-act="resume">${invites && !g.room ? 'Resume' : 'Resume game'}</button>` : ''}
        ${going && g.room ? `<button data-act="quit">${leaving ? 'Tap again to leave' : 'Leave game'}</button>`
          : `<button class="${going ? '' : 'primary'}" data-act="start">${g ? 'New game' : 'Deal the cards'}</button>
          ${invites ? '<button data-act="host">Invite friends</button>' : ''}`}
      </div>`;
  }

  function info() {
    return `<ul>
        <li>Biscuit, the robot dog, sets each floor’s challenge and runs your shop.</li>
        <li>Find one match on your own board before time runs out, or lose one of ${CONFIG.hearts} hearts.</li>
        <li>Friends can play on their own phones: they scan your code or open your link, and everyone climbs at once.</li>
        <li>A match scores chips × mult. Each card adds ${CONFIG.cardChips} chips and each differing trait adds 1 mult, so 15 × 2 = 30. Charms add more.</li>
        <li>With the time bonus on, a match earns up to ${CONFIG.speedBonus} extra points for the time left.</li>
        <li>Spend points on up to ${CONFIG.charmSlots} charms. Tap one in the shop to sell it for half. Spending never lowers your score.</li>
        <li>Trailing in a group? Biscuit sells tricks to use on the leader, and far-behind last place gets +${CONFIG.underdogMult} mult.</li>
        <li>The clock shrinks, and from floor ${CONFIG.floorsPerAct} a match must be worth a minimum.</li>
        <li>Every ${CONFIG.floorsPerAct}th floor is a boss floor, with a higher minimum and a gimmick of its own.</li>
        <li>Once per act, you can skip a floor from the shop, without its points or shop. Boss floors can’t be skipped.</li>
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
      const pages = [['setup', 'New game'], ...(Friends.ready ? [['friends', 'Friends']] : []), ['info', 'How to play']];
      const tabs = `<div class="tabs">${pages.map(([v, label]) =>
        `<button data-act="tab" data-v="${v}" aria-pressed="${tab === v}">${label}</button>`).join('')}</div>`;
      return `<section class="menu">
        <header class="title"><h1>Terino</h1>${Dog(quip ? 'happy' : 'smug', true)}
          <div class="bubble" role="status">${tab === 'info' ? 'Read up. I won’t go easy.' : tab === 'friends' ? Friends.quip() : quip || 'Who’s brave enough to climb?'}</div></header>
        ${tabs}
        ${tab === 'info' ? info() : tab === 'friends' ? Friends.html() : setup()}
      </section>`;
    },

    join() {
      return `<section class="center join">
        ${host('happy', invite ? 'Someone wants you in their pack. Who are you?' : 'Bringing friends? Who should I say you are?')}
        <input id="guest" class="field" data-guest maxlength="14" autocomplete="nickname" enterkeyhint="go"
          aria-label="Your name" placeholder="Your name" value="${esc(S.guest || Online.user()?.name || '')}">
        <button class="primary" data-act="enter">${invite ? 'Join game' : 'Get invite code'}</button>
        <button data-act="back">Back</button>
      </section>`;
    },

    lobby() {
      const g = S.g;
      return `<section class="lobby center">
        <h2>Scan to join</h2>
        ${qr(inviteLink())}
        <button data-act="share">Share link</button>
        <ul class="ranks">${g.players.map((p, i) =>
          `<li style="--seat:${SEATS[i]}"><span>${esc(p.name)}</span>${p.seat === g.room.seat ? '<small>You</small>' : ''}</li>`).join('')}</ul>
        <p class="muted">${g.floors} floors, ${g.secs} seconds, ${g.mode === 'strict' ? 'all different' : 'classic'}${g.speed ? ', time bonus' : ''}</p>
        ${g.room.host
          ? `<button class="primary" data-act="begin" ${g.players.length < 2 ? 'disabled' : ''}>${g.players.length < 2 ? 'Waiting for friends' : 'Start the game'}</button>`
          : '<p role="status">Waiting for the host to start.</p>'}
        <button data-act="leave">Leave</button>
      </section>`;
    },

    pass() {
      const p = me();
      const t = S.g.turnState;
      return `<section class="pass center" style="--seat:${SEATS[S.g.turn]}">
        <p class="floor">${R.isBoss(p.floor) ? 'Boss floor' : 'Floor'} ${p.floor} of ${S.g.floors}: ${needs(p.floor)}</p>
        ${challenge()}
        <p>${t.started ? 'Paused. Still your turn,' : solo() || apart() ? 'Get ready,' : 'Pass the phone to'}</p>
        <h1>${esc(p.name)}</h1>
        <p class="hearts">${hearts(p.hearts)}</p>
        <p><b>${p.total}</b> points · <b>${p.wallet}</b> to spend</p>
        ${notes(t)}
        ${charms(p, t.chewed, gimmick(p.floor) === 'jam')}
        ${CONFIG.previewDuringHandoff ? boardHTML() : ''}
        <button class="primary" data-act="ready">Start my ${Math.ceil(t.left / 1000)} seconds</button>
        <div class="under">${solo() ? '' : '<button data-act="rivals">Other players</button>'}<button data-act="menu">Menu</button></div>
        ${rivals()}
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
        ${R.heldIds(me().upgrades).length ? charms(me(), t.chewed, gimmick(me().floor) === 'jam') : ''}
        <div class="scores">${g.players.map((p, i) =>
          `<div style="--seat:${SEATS[i]}" class="${p.hearts ? '' : 'out'}"><span>${esc(p.name)}</span><b>${p.total}</b></div>`).join('')}</div>
        <div class="tools"><button data-act="menu">Menu</button><p>${Dog('smug', true)}<span>${R.isBoss(me().floor) ? 'Boss' : 'Floor'} ${me().floor}/${g.floors}${R.minimumFor(me().floor) ? `<br>needs ${R.minimumFor(me().floor)}+` : ''}${gimmick(me().floor) === 'fetch' ? `<br>${t.found ? 1 : 0} of 2` : ''}</span></p>
          <button data-act="hint" ${hinted || gimmick(me().floor) === 'jam' ? 'disabled' : ''}>Hint</button></div>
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
      const rival = t && S.g.players[t.target];
      const prank = rival && !rival.hex && Rooms.climbing(rival) ? `<button class="item trick" data-act="trick" ${p.wallet < t.price ? 'disabled' : ''}>
          <span class="art">${PAW}</span>
          <span><b>${R.TRICKS[t.id].name} <em>on ${esc(S.g.players[t.target].name)}</em></b><span>${R.TRICKS[t.id].text}</span></span>
          <span class="price">${t.price || 'Free'}</span>
        </button>` : '';
      const skipping = !stop && S.g.shop.next > p.floor + 1 && reachable(p).includes(S.g.shop.next);
      const barred = !stop && reachable(p).length < 2;
      return `<section class="shop">
        <div class="turnbar" style="--seat:${SEATS[S.g.turn]}"><span class="who">${esc(p.name)}</span>
          <span class="hearts">${hearts(Math.max(0, p.hearts))}</span></div>
        ${keeper(score)}
        ${mapHTML()}
        ${stop ? '' : `<div class="row"><h2>Biscuit’s charms</h2><span class="price">${p.wallet} to spend</span></div>
          <div class="items">${prank}${items || '<p class="muted">Sold out.</p>'}</div>
          ${charms(p)}`}
        <div class="go">${stop ? '' : `<button data-act="skip" class="${barred ? 'barred' : ''}">${
            skipping ? 'Undo skip' : `Skip floor ${p.floor + 1}`}</button>
          <button data-act="reroll" ${p.wallet < S.g.shop.rerollCost ? 'disabled' : ''}>Restock (${S.g.shop.rerollCost})</button>`}
          <button class="primary" data-act="done">${!stop && S.g.shop.next > p.floor + 1 ? `Skip to floor ${S.g.shop.next}`
          : !solo() && !apart() ? 'Pass phone' : stop ? 'See results' : 'Next floor'}</button></div>
        ${stop ? '' : sheet()}
      </section>`;
    },

    over() {
      const done = apart() ? 'leave' : 'menu';
      // On separate phones, the first to finish waits and watches the rest.
      if (apart() && !S.g.over) {
        const others = S.g.players.map((p, i) => ({ p, i })).filter(({ i }) => i !== S.g.turn);
        return `<section class="center">
          ${host('idle', 'You’re done climbing. Let’s watch the others.')}
          <div class="big">${me().total}</div>
          <ul class="ranks">${others.map(({ p, i }) =>
            `<li style="--seat:${SEATS[i]}"><span>${esc(p.name)} <small>${p.gone ? 'left' : p.hearts <= 0 ? 'out' : p.done ? 'finished'
              : `floor ${p.floor}`}</small></span><b>${p.total}</b></li>`).join('')}</ul>
          ${others.filter(({ p }) => Rooms.climbing(p) && p.idle > 120).map(({ p }) =>
            `<button data-act="without" data-seat="${p.seat}">Finish without ${esc(p.name)}</button>`).join('')}
          <button data-act="menu">Menu</button>
        </section>`;
      }
      if (solo()) {
        const p = S.g.players[0];
        return `<section class="center">
          ${p.hearts > 0 ? host('shock', 'You beat me! Rematch?') : host('smug', 'The floors got you. Rematch?')}
          <h1>${p.hearts > 0 ? 'Run cleared!' : `Fell on floor ${p.floor}`}</h1>
          <div class="big">${p.total}</div>
          <p class="muted">${S.g.record ? 'New best for this setup' : `Best for this setup: ${S.g.best}`}</p>
          ${S.g.saved ? `<p class="muted" role="status">${esc(S.g.saved)}</p>` : ''}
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
          `<li style="--seat:${SEATS[S.g.players.indexOf(p)]}"><span>${esc(p.name)} ${p.gone ? '(left)' : p.hearts > 0 ? '' : '(out)'}</span><b>${p.total}</b></li>`).join('')}</ol>
        <button class="primary" data-act="${done}">Play again</button>
      </section>`;
    },
  };

  const DEALT = '.board .card, .items .item, .map .node, .names input, .example .card, .ranks li, .menu li, .charm';
  let shown = '';
  let settle = 0;
  let entered = 0;
  const ENTRANCE = 1100; // ms, long enough for everything to be dealt in
  // `arrived`: the same screen drawn again because its data came in, so an entrance still
  // playing should carry on rather than be cut off.
  function render(arrived) {
    app.innerHTML = screens[view]();
    app.dataset.screen = view;
    const key = view === 'menu' ? `menu-${tab}` : view === 'shop' ? `shop-${S.g.shop.rerollCost}` : view;
    const since = Date.now() - entered;
    const carryOn = key === shown && arrived === true && since < ENTRANCE;
    if (key === shown && !carryOn) return;
    if (!carryOn) {
      shown = key;
      entered = Date.now();
      window.scrollTo(0, 0);
    }
    const section = app.querySelector('section');
    section.classList.add('enter');
    section.style.setProperty('--t', `${carryOn ? since : 0}ms`);
    [...section.children].forEach((el, i) => el.style.setProperty('--i', i));
    section.querySelectorAll(DEALT).forEach((el, i) => el.style.setProperty('--i', i));
    clearTimeout(settle);
    // Drop the class once dealt, so it cannot override the cards' own motion.
    settle = setTimeout(() => section.classList.remove('enter'), ENTRANCE - (carryOn ? since : 0));
  }

  const actions = {
    charm: showTip,
    tab(el) {
      tab = el.dataset.v;
      if (tab === 'friends') Friends.open(S, () => { if (view === 'menu' && tab === 'friends') render(true); });
      render();
    },
    ...Friends.actions,
    opt(el) {
      const { key, v } = el.dataset;
      S[key] = key === 'mode' ? v : +v;
      quip = QUIPS[key][v];
      go('menu');
    },
    start: newGame,
    resume() {
      leaving = false;
      go(S.g.phase);
      sync();
    },
    host: () => askName(null),
    enter: enterRoom,
    share,
    leave,
    // Backing out of the name screen leaves any game already under way alone.
    back() {
      invite = null;
      go('menu');
    },
    // Leaving a game in progress takes a second tap.
    quit() {
      if (leaving) return leave();
      leaving = true;
      render();
    },
    async begin() {
      try { await Rooms.start(S.g.room); } catch (e) { toast(e.message, 2600, true); }
      sync();
    },
    async without(el) {
      try { await Rooms.drop(S.g.room, +el.dataset.seat); } catch (e) { toast(e.message, 2600, true); }
      sync();
    },
    menu() {
      if (busy) return;
      leaving = false;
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
    rivals() { peek = true; render(); },
    close() { ask = null; peek = false; render(); },
    trick,
    reroll,
    done: advance,
    jump: (el) => jump(+el.dataset.floor),
    skip,
  };

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    // A click on a card's label is followed by one on its switch; act on that one only.
    if (el?.classList.contains('card') && e.target.tagName !== 'INPUT') return;
    if (el?.dataset.act !== 'charm') closeTip();
    if (el && !el.disabled) actions[el.dataset.act](el);
  });
  app.addEventListener('input', (e) => {
    Friends.input(e.target);
    if (e.target.dataset.guest !== undefined) { S.guest = e.target.value; save(); }
    if (e.target.dataset.name === undefined) return;
    S.names[+e.target.dataset.name] = e.target.value.trim();
    save();
  });
  app.addEventListener('change', (e) => Friends.change(e.target));
  app.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.dataset.field) Friends.enter(e.target);
    if (e.target.dataset.guest !== undefined) enterRoom();
  });
  window.addEventListener('online', () => Online.ready && Online.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else sync(); });
  setInterval(sync, 2000);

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
    // Games saved before bosses had gimmicks.
    if (g && !g.bosses) g.bosses = R.rollBosses(g.floors);
    view = 'menu';
    // Back from Google: go straight to the tab that was left.
    const back = Friends.ready && Friends.returning();
    if (back) {
      tab = 'friends';
      Friends.open(S, () => { if (view === 'menu' && tab === 'friends') render(true); });
    }
    // An invite link, or a game on separate phones that a reload interrupted.
    const code = Rooms.codeFrom(location.search);
    if (code) history.replaceState(null, '', location.pathname);
    if (code && !Rooms.ready) toast('This copy of the game can’t join others.', 2600, true);
    if (apart() && Rooms.ready && (!code || code === S.g.room.code)) {
      go(S.g.phase);
      sync();
    } else if (code && Rooms.ready) askName(code);
    else render();
    if (back) Friends.finish();
    // Sends any run that finished without a signal.
    if (Online.ready) Online.flush();
  }
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => S);
  hot?.ready ? hot.ready(boot) : boot(hot?.data);
})();
