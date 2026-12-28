// The water ripple that spreads from a pressed button, the dithered backdrop and the fills the art is shaded with.
(function (root) {
  'use strict';
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const PIXEL = 6; // screen pixels per art pixel
  // The stepped timings everything moves with, from dither.css.
  const [PACE, SNAP] = ['--pace', '--snap'].map((name) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'steps(6)');

  // A canvas is rounded up to whole art pixels, so it sits in a layer that clips it to the
  // screen. Otherwise a phone can widen the page to fit it.
  function layer(id) {
    const el = document.createElement('div');
    el.id = id;
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    return el;
  }

  // ---------- dithered fills ----------
  // How brightly each solid is lit at a point, from -1 (shadow) to 1 (highlight). The light is
  // at the top left. Points run from 0 to 1 across the shape's own box.
  const facets = (levels, cx, cy, start) => (x, y) => {
    const turn = (Math.atan2(y - cy, x - cx) / (2 * Math.PI) + 1 - start) % 1;
    return levels[Math.floor(turn * levels.length)];
  };
  const SOLIDS = {
    // A ball.
    circle(x, y) {
      const [a, b] = [x * 2 - 1, y * 2 - 1];
      return (-0.5 * a - 0.62 * b + 0.6 * Math.sqrt(Math.max(0, 1 - a * a - b * b))) * 1.7 - 0.45;
    },
    // A block with cut edges around a flat top.
    square(x, y) {
      const edge = Math.min(x, y, 1 - x, 1 - y);
      if (edge > 0.2) return 0;
      return edge === y ? 0.9 : edge === x ? 0.5 : edge === 1 - x ? -0.6 : -0.95;
    },
    // A pyramid seen from above its front edge: two faces.
    triangle: (x, y) => (x < 0.5 + (y - 0.3) * 0.16 ? 0.7 - y * 0.55 : -0.35 - y * 0.5),
    // Ten facets, two to a point, rising to the middle.
    star: facets([-0.7, -0.2, -0.95, -0.1, -0.5, 0.75, 0.2, 0.95, 0.3, 0.6], 0.5, 0.53, -0.05),
    // A cut gem: six facets around the middle.
    hexagon: facets([-0.75, -0.95, -0.3, 0.45, 0.95, 0.1], 0.5, 0.5, 1 / 12),
  };
  const INKS = {
    red: ['#f4768f', '#ffc4ce', '#a83560'], blue: ['#6da6ff', '#c0dbff', '#345ab8'], gold: ['#f2c14e', '#ffeab3', '#aa711c'],
  };
  function pattern(id, [base, light, dark], lit, N) {
    const runs = { [light]: '', [dark]: '' };
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const v = lit((x + 0.5) / N, (y + 0.5) / N);
        if (Math.abs(v) * 16 > BAYER[(y % 4) * 4 + (x % 4)] + 0.5) runs[v > 0 ? light : dark] += `M${x} ${y}h1v1h-1z`;
      }
    return `<pattern id="${id}" width="1" height="1" viewBox="0 0 ${N} ${N}" preserveAspectRatio="none">
      <rect width="${N}" height="${N}" fill="${base}"/>${Object.entries(runs).map(([ink, d]) =>
      `<path d="${d}" fill="${ink}" shape-rendering="crispEdges"/>`).join('')}</pattern>`;
  }
  const slope = (x, y) => (0.75 - x - y) * 0.9;
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${
    Object.keys(SOLIDS).flatMap((shape) => Object.keys(INKS).map((ink) =>
      pattern(`solid-${shape}-${ink}`, INKS[ink], SOLIDS[shape], 18))).join('')
    + pattern('dither-white', ['#f4f6ff', '#ffffff', '#a0abdf'], slope, 28)
    + pattern('dither-ear', ['#a9bdfa', '#cfdbff', '#6575c2'], slope, 16)}</defs></svg>`);

  // ---------- backdrop ----------
  // A lamp above the top of the screen, its light broken into pixels.
  const back = document.createElement('canvas');
  layer('backdrop').appendChild(back);
  let painted = '';
  function light() {
    const ART = 3;
    // The largest height seen, so a keyboard opening does not repaint it.
    const w = Math.ceil(innerWidth / ART);
    const h = Math.ceil(Math.max(innerHeight, screen.height) / ART);
    if (painted === `${w}x${h}`) return;
    painted = `${w}x${h}`;
    back.width = w;
    back.height = h;
    back.style.width = w * ART + 'px';
    back.style.height = h * ART + 'px';
    const g = back.getContext('2d');
    g.fillStyle = '#0b1030';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b2459';
    const tall = Math.ceil(innerHeight / ART);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const lamp = 0.8 - Math.hypot((x - w / 2) / w, (y + tall * 0.08) / (tall * 0.55)) * 0.8;
        if (lamp * 16 > BAYER[(y % 4) * 4 + (x % 4)] + 0.5) g.fillRect(x, y, 1, 1);
      }
  }
  light();
  addEventListener('resize', light);

  // ---------- ripple ----------
  // The page is water and the buttons and cards are lily pads on it. Pressing one sends rings
  // out from its own edge. They run under the other pads, which bob as the front goes by.
  // Bigger moments reach further, last longer, send more rings and rock the pads harder.
  const TIERS = {
    1: { reach: 60, ms: 320, band: 12, rings: 2, bob: 1.5 }, // menus and small buttons
    2: { reach: 130, ms: 430, band: 18, rings: 2, bob: 3 }, // picking a card
    3: { reach: 280, ms: 600, band: 26, rings: 3, bob: 4 }, // committing: deal, start, buy, sell
    4: { reach: 1, ms: 800, band: 40, rings: 4, bob: 6 }, // a match (reach is a share of the screen)
    5: { reach: 1.1, ms: 1150, band: 52, rings: 5, bob: 8 }, // a boss beaten or a run cleared
  };
  const GAP = 0.13; // how far each ring starts behind the one before, as a share of the time
  const ACTS = {
    pick: 2, hint: 2, reroll: 2, skip: 2, jump: 2, claim: 3,
    start: 3, resume: 3, ready: 3, buy: 3, sell: 3, swap: 3, trick: 3, done: 3,
    signin: 3, signup: 3, google: 3, enter: 3, begin: 3,
  };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.createElement('canvas');
  layer('fx').appendChild(canvas);
  const ctx = canvas.getContext('2d');
  let live = [];
  let frame = 0;
  let last = []; // the outline of the last pad pressed

  // Where a pad sits and how round it is. Taken at once, as the game may redraw it away.
  const outline = (el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const round = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    return { left, top, width, height, round: Math.min(round, width / 2, height / 2) };
  };
  // Distance from a point to a pad's edge; zero or less is under the pad.
  function toEdge(x, y, p) {
    const dx = Math.abs(x - p.left - p.width / 2) - p.width / 2 + p.round;
    const dy = Math.abs(y - p.top - p.height / 2) - p.height / 2 + p.round;
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - p.round;
  }

  // `pads`: the elements pressed, or nothing for the last one. Several make one joined wave.
  function burst(tier, color = '#e9eaff', pads) {
    if (still()) return;
    const from = pads ? pads.filter(Boolean).map(outline) : last;
    pads?.filter(Boolean).forEach(dull); // the game is about to move these itself
    if (!from.length) return;
    const t = TIERS[tier];
    const w = Math.ceil(innerWidth / PIXEL);
    const h = Math.ceil(innerHeight / PIXEL);
    if (canvas.width !== w || canvas.height !== h) {
      live = [];
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = w * PIXEL + 'px';
      canvas.style.height = h * PIXEL + 'px';
    }
    // Worked out once, so each frame only compares numbers.
    const far = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        far[y * w + x] = Math.min(...from.map((p) => toEdge((x + 0.5) * PIXEL, (y + 0.5) * PIXEL, p)));
    const reach = t.reach > 2 ? t.reach : t.reach * Math.hypot(innerWidth, innerHeight);
    live.push({ ...t, reach, color, from, far, front: 0, born: performance.now() });
    if (!frame) frame = requestAnimationFrame(draw);
  }

  // ---------- shine ----------
  const shines = new Map(); // element: its shine in progress
  const TIP = 11; // degrees

  // A redraw can replace the button that was pressed. This finds the one that took its place.
  const twin = (el) => {
    const data = Object.entries(el.dataset).map(([k, v]) =>
      `[data-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${CSS.escape(v)}"]`).join('');
    return data && document.querySelector(`#app ${el.tagName.toLowerCase()}${data}`);
  };

  // Tips a pad toward where it was pressed and runs the rainbow across it from that side, for as
  // long as its ripple lasts. `held`: a finger is on it, so keep its edges until that lifts.
  function shine(el, ms = 430, at = null, held = false) {
    if (shines.has(el) && !held) return;
    dull(el);
    const p = outline(el);
    // -1 to 1 across the pad, from the middle.
    const x = at ? Math.max(-1, Math.min(1, ((at.x - p.left) / p.width) * 2 - 1)) : -1;
    const y = at ? Math.max(-1, Math.min(1, ((at.y - p.top) / p.height) * 2 - 1)) : 0;
    const s = { ms, x, y, width: p.width, held, born: performance.now() };
    dress(el, s);
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function dress(el, s) {
    s.band = el.appendChild(document.createElement('dither-shine'));
    s.band.setAttribute('aria-hidden', 'true');
    s.band.classList.toggle('held', s.held);
    shines.set(el, s);
    if (still()) return;
    // Wide pads tip less, or their ends would swing too far.
    const deg = TIP * Math.min(1, 130 / s.width);
    const turn = (k) => `perspective(${Math.max(420, s.width * 2)}px) rotateX(${-s.y * deg * k}deg) rotateY(${(s.x < 0 ? -1 : 1) * deg * k}deg)`;
    s.tilt = el.animate([{ transform: turn(0), easing: SNAP }, { transform: turn(1), offset: 0.2, easing: SNAP }, { transform: turn(-0.7), offset: 0.55, easing: SNAP }, { transform: turn(0) }],
      { duration: s.ms });
    s.tilt.currentTime = Math.max(0, performance.now() - s.born);
  }
  function dull(el) {
    const s = shines.get(el);
    if (!s) return;
    s.tilt?.cancel();
    s.band.remove();
    shines.delete(el);
  }
  // Moves every shine to where its ripple's front is, in whole tiles so the pixels stay on their grid.
  function gleam(now) {
    for (const [el, s] of [...shines]) {
      const t = Math.max(0, now - s.born) / s.ms;
      if (!el.isConnected) {
        dull(el);
        const next = t < 1 && twin(el);
        if (next && !shines.has(next)) dress(next, Object.assign(s, { held: false }));
        continue;
      }
      if (t >= 1 || still()) {
        s.band.style.removeProperty('--at');
        if (!s.held) dull(el);
        continue;
      }
      const run = (s.width + 80) * (1 - (1 - t) ** 2);
      const left = Math.round((s.x < 0 ? run - 80 : s.width - run) / 8) * 8;
      s.band.style.setProperty('--at', `${left}px`);
    }
  }
  // After the click that follows, so the press still lands.
  const release = () => setTimeout(() => {
    shines.forEach((s) => { s.held = false; s.band.classList.remove('held'); });
    if (shines.size && !frame) frame = requestAnimationFrame(draw);
  }, 0);
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);

  // Rocks the pads the front reached since the last frame.
  function rock(r, front) {
    document.querySelectorAll('section:not(.enter) :is(button, .card)').forEach((el) => {
      if (el.closest('.tabs, .rivals')) return;
      const b = el.getBoundingClientRect();
      const gap = Math.min(...r.from.map((p) => Math.hypot(
        Math.max(p.left - b.right, b.left - p.left - p.width, 0), Math.max(p.top - b.bottom, b.top - p.top - p.height, 0))));
      if (gap <= Math.max(r.front, 1) || gap > front) return;
      const dip = r.bob * (1 - 0.7 * (gap / r.reach));
      el.animate([{ translate: '0 0', easing: SNAP }, { translate: `0 ${-dip}px`, easing: SNAP }, { translate: `0 ${dip * 0.6}px`, easing: SNAP }, { translate: '0 0' }],
        { duration: 340, composite: 'add' });
    });
    r.front = front;
  }

  function draw(now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    live = live.filter((r) => now - r.born < r.ms);
    const w = canvas.width;
    for (const r of live) {
      const age = Math.max(0, now - r.born) / r.ms;
      // Each ring: where its front is and how strong it still is.
      const rings = [];
      for (let k = 0; k < r.rings; k++) {
        const t = age * (1 + GAP * (r.rings - 1)) - GAP * k;
        if (t > 0 && t < 1) rings.push([r.reach * (1 - (1 - t) ** 2), (1 - t) ** 1.2 * (1 - 0.15 * k) * 16]);
      }
      if (rings.length && rings[0][0] > r.front) rock(r, rings[0][0]);
      ctx.fillStyle = r.color;
      for (let i = 0; i < r.far.length; i++) {
        const d = r.far[i];
        if (d < -PIXEL) continue;
        const x = i % w;
        const y = (i - x) / w;
        const bar = BAYER[(y % 4) * 4 + (x % 4)] + 0.5;
        for (const [front, strength] of rings) {
          // Densest at the leading edge, thinning out behind it.
          const behind = (front - d) / r.band;
          if (behind >= 0 && behind < 1 && (1 - behind) * strength > bar) { ctx.fillRect(x, y, 1, 1); break; }
        }
      }
    }
    gleam(now);
    const moving = live.length || [...shines.values()].some((s) => !s.held || now - s.born < s.ms);
    frame = moving ? requestAnimationFrame(draw) : 0;
  }

  // A press ripples in the colour of what was pressed.
  function tint(el) {
    if (el.classList.contains('card')) {
      const glyph = el.querySelector('.glyph');
      return glyph ? getComputedStyle(glyph).color : '#e9eaff';
    }
    if (el.matches('.primary, [aria-pressed="true"]')) return getComputedStyle(el).backgroundColor;
    return '#8da5f8';
  }

  function press(e) {
    const el = e.target.closest?.('[data-act], button');
    if (!el || el.disabled || el.querySelector('input:disabled')) return;
    last = [outline(el)];
    const tier = ACTS[el.dataset.act] || (el.matches('.primary') ? 3 : 1);
    shine(el, TIERS[tier].ms, e.clientX ? { x: e.clientX, y: e.clientY } : null, e.type === 'pointerdown');
    burst(tier, tint(el));
  }
  // The water moves as the pad goes down, not when it is let go.
  document.addEventListener('pointerdown', (e) => { if (e.isPrimary && !e.button) press(e); }, true);
  // Keyboards and screen readers click without a pointer. A card's label and switch both
  // report a click, so only the switch counts.
  document.addEventListener('click', (e) => {
    if (e.detail === 0 && !(e.target.tagName !== 'INPUT' && e.target.closest?.('.card'))) press(e);
  }, true);

  root.FX = { burst, shine, PACE };
})(this);
