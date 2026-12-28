// The pixel ripple that answers a press, the dithered backdrop and the fills the art is shaded with.
(function (root) {
  'use strict';
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const PIXEL = 6; // screen pixels per art pixel

  // ---------- dithered fills ----------
  // Base colour, a lit top-left corner and a shadowed bottom-right, all by threshold.
  function pattern(id, base, light, dark) {
    const N = 14;
    let cells = '';
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const t = (x + y) / (2 * N - 2);
        const bar = (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
        const fill = (t - 0.5) * 2.2 > bar ? dark : (0.34 - t) * 2.2 > bar ? light : null;
        if (fill) cells += `<rect x="${x / N}" y="${y / N}" width="${1.04 / N}" height="${1.04 / N}" fill="${fill}"/>`;
      }
    return `<pattern id="dither-${id}" width="1" height="1" patternContentUnits="objectBoundingBox">
      <rect width="1" height="1" fill="${base}"/><g shape-rendering="crispEdges">${cells}</g></pattern>`;
  }
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${
    pattern('red', '#f4768f', '#ffb3c0', '#b8436b') + pattern('blue', '#6da6ff', '#abd0ff', '#3f68c4')
    + pattern('gold', '#f2c14e', '#ffe29a', '#bd8526') + pattern('white', '#f4f6ff', '#ffffff', '#a9b4e4')
    + pattern('ear', '#a9bdfa', '#cfdbff', '#6f80c8')}</defs></svg>`);

  // ---------- backdrop ----------
  // A lamp above the top of the screen, its light broken into pixels.
  const back = document.createElement('canvas');
  back.id = 'backdrop';
  back.setAttribute('aria-hidden', 'true');
  document.body.appendChild(back);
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
    g.fillStyle = '#222c6e';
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
  // Bigger moments reach further, last longer and send more rings.
  const TIERS = {
    1: { reach: 46, ms: 260, band: 14, rings: 1 }, // menus and small buttons
    2: { reach: 92, ms: 360, band: 22, rings: 1 }, // picking a card
    3: { reach: 210, ms: 560, band: 36, rings: 1 }, // committing: deal, start, buy, sell
    4: { reach: 1, ms: 800, band: 64, rings: 2 }, // a match (reach is a share of the screen)
    5: { reach: 1.1, ms: 1200, band: 80, rings: 3 }, // a boss beaten or a run cleared
  };
  const ACTS = {
    pick: 2, hint: 2, reroll: 2, skip: 2, jump: 2, claim: 3,
    start: 3, resume: 3, ready: 3, buy: 3, sell: 3, swap: 3, trick: 3, done: 3,
    signin: 3, signup: 3, google: 3, enter: 3, begin: 3,
  };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.createElement('canvas');
  canvas.id = 'fx';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  let live = [];
  let frame = 0;
  let last = { x: innerWidth / 2, y: innerHeight / 2 };

  function burst(tier, color = '#f1f2ff', at = last) {
    if (still()) return;
    const t = TIERS[tier];
    const w = Math.ceil(innerWidth / PIXEL);
    const h = Math.ceil(innerHeight / PIXEL);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = w * PIXEL + 'px';
      canvas.style.height = h * PIXEL + 'px';
    }
    const reach = t.reach > 2 ? t.reach : t.reach * Math.hypot(innerWidth, innerHeight);
    live.push({ ...t, reach: reach / PIXEL, band: t.band / PIXEL, x: at.x / PIXEL, y: at.y / PIXEL, color, born: performance.now() });
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function ring(r, radius, strength) {
    const outer = radius + 1;
    const inner = Math.max(0, radius - r.band);
    const top = Math.max(0, Math.floor(r.y - outer));
    const bottom = Math.min(canvas.height - 1, Math.ceil(r.y + outer));
    const left = Math.max(0, Math.floor(r.x - outer));
    const right = Math.min(canvas.width - 1, Math.ceil(r.x + outer));
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const d = Math.hypot(x + 0.5 - r.x, y + 0.5 - r.y);
        if (d > radius || d < inner) continue;
        // Densest at the leading edge, thinning out behind it.
        if (((d - inner) / (radius - inner)) * strength * 16 > BAYER[(y % 4) * 4 + (x % 4)]) ctx.fillRect(x, y, 1, 1);
      }
  }

  function draw(now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    live = live.filter((r) => now - r.born < r.ms);
    for (const r of live) {
      const age = Math.max(0, now - r.born) / r.ms;
      ctx.fillStyle = r.color;
      for (let k = 0; k < r.rings; k++) {
        const t = age * (1 + 0.25 * (r.rings - 1)) - 0.25 * k;
        if (t <= 0 || t >= 1) continue;
        ctx.globalAlpha = 0.85 - 0.45 * t;
        ring(r, r.reach * (1 - (1 - t) ** 2.4), 1 - t * t);
      }
    }
    frame = live.length ? requestAnimationFrame(draw) : 0;
  }

  // A press ripples in the colour of what was pressed.
  function tint(el) {
    if (el.classList.contains('card')) {
      const glyph = el.querySelector('.glyph');
      return glyph ? getComputedStyle(glyph).color : '#f1f2ff';
    }
    if (el.matches('.primary, [aria-pressed="true"]')) return getComputedStyle(el).backgroundColor;
    return '#e9eaff';
  }

  if (typeof document.addEventListener === 'function') {
    // Captured, so it is read before the game redraws the screen.
    document.addEventListener('click', (e) => {
      const el = e.target.closest?.('[data-act]');
      if (!el || el.disabled) return;
      // A card's click comes twice, from its face and from its switch. Ripple once.
      if (el.classList.contains('card') && e.target.tagName !== 'INPUT') return;
      const box = el.getBoundingClientRect();
      // A keyboard press has no point of its own.
      last = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY }
        : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      burst(ACTS[el.dataset.act] || 1, tint(el));
    }, true);
  }

  root.FX = { burst };
})(this);
