// Biscuit: the robot pup who challenges every run and runs the shop.
// Original inline SVG art: a few glossy white shapes and a little light-up screen for a face.
(function (root) {
  'use strict';

  const line = '#0b1030';
  const white = '#f4f6ff';
  const lit = '#4fe0e8';

  // Biscuit has no mouth: the two lights on the screen do all the talking.
  const solid = (body) => `<g class="eyes" fill="${lit}" stroke="none">${body}</g>`;
  const glint = (x, y) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${white}"/>`;
  const oval = (x) => `<ellipse cx="${x}" cy="76" rx="10" ry="15"/>${glint(x + 3, 69)}`;
  // Half shut under a slanted lid, the inner corner lowest.
  const squint = (x, tilt) => `<path d="M${x - 14} ${74 - tilt}L${x + 14} ${74 + tilt}A14 13 0 0 1 ${x - 14} ${74 - tilt}Z"/>`;
  const arch = (x) => `<path d="M${x - 13} 83q13-24 26 0" fill="none" stroke="${lit}" stroke-width="8"/>`;
  const wide = (x) => `<circle cx="${x}" cy="76" r="15"/><circle cx="${x}" cy="76" r="6" fill="${line}"/>${glint(x + 7, 69)}`;
  const FACES = {
    idle: solid(oval(78) + oval(122)),
    smug: solid(squint(78, -4) + squint(122, 4)),
    happy: arch(78) + arch(122),
    shock: solid(wide(77) + wide(123)),
  };

  const head = (mood) => `<g class="dog-head">
    <rect x="22" y="40" width="30" height="66" rx="15" fill="#a9bdfa" transform="rotate(14 37 46)"/>
    <rect x="148" y="40" width="30" height="66" rx="15" fill="#a9bdfa" transform="rotate(-14 163 46)"/>
    <rect x="40" y="22" width="120" height="100" rx="46" fill="${white}"/>
    <rect x="55" y="48" width="90" height="56" rx="24" fill="${line}" stroke="none"/>
    ${FACES[mood] || FACES.idle}
  </g>`;

  function dog(mood = 'idle', headOnly = false) {
    const open = (box, cls) => `<svg viewBox="${box}" class="dog ${cls}" role="img" aria-label="Biscuit the robot dog"
      stroke="${line}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">`;
    if (headOnly) return `${open('16 16 168 112', 'dog-face')}${head(mood)}</svg>`;
    return `${open('10 4 180 196', 'dog-full')}
      <g class="dog-bob">
        <g class="antenna"><path d="M144 156q22-4 24-28" fill="none" stroke="${white}" stroke-width="8"/><circle cx="168" cy="124" r="9" fill="#f4a9bb"/></g>
        <rect x="56" y="112" width="88" height="68" rx="32" fill="${white}"/>
        <circle class="led" cx="100" cy="147" r="10" fill="#f5d584"/>
        ${head(mood)}
      </g>
      <ellipse cx="72" cy="186" rx="20" ry="11" fill="#a9bdfa"/><ellipse cx="128" cy="186" rx="20" ry="11" fill="#a9bdfa"/>
    </svg>`;
  }

  root.Dog = dog;
})(this);
