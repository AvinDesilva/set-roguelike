// The pixel ripple that answers a press, the dithered backdrop and the fills the art is shaded with.
(function (root) {
  'use strict';
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const PIXEL = 6; // screen pixels per art pixel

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
  layer('fx').appendChild(canvas);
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

  // Captured, so it is read before the game redraws the screen.
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-act], button');
    if (!el || el.disabled) return;
    // A card's click comes twice, from its face and from its switch. Ripple once.
    if (el.classList.contains('card') && e.target.tagName !== 'INPUT') return;
    const box = el.getBoundingClientRect();
    // A keyboard press has no point of its own.
    last = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY }
      : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    burst(ACTS[el.dataset.act] || (el.matches('.primary') ? 3 : 1), tint(el));
  }, true);

  root.FX = { burst };
})(this);
