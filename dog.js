// Biscuit: the dog in the walker who challenges every run and runs the shop.
// Original inline SVG art in the game's style: flat pastels, thick navy line.
(function (root) {
  'use strict';

  const line = '#0b1030';

  const FACES = {
    idle: `<g class="eyes"><circle cx="85" cy="66" r="5.5"/><circle cx="115" cy="66" r="5.5"/></g>
      <path d="M90 85q5 6 10 0q5 6 10 0" fill="none"/>`,
    smug: `<g class="eyes"><path d="M79 66h12a6 6 0 0 1-12 0zM109 66h12a6 6 0 0 1-12 0z"/></g>
      <path d="M76 56l18 5M124 52l-18 7M90 87q12 7 23-5" fill="none"/>`,
    happy: `<path d="M78 68q7-10 14 0M108 68q7-10 14 0" fill="none"/>
      <path d="M87 84h26q-2 17-13 17t-13-17z"/><path d="M93 96q7-8 14 0q-7 7-14 0z" fill="#f4a9bb" stroke="none"/>`,
    shock: `<g class="eyes" fill="#fff"><circle cx="85" cy="64" r="9"/><circle cx="115" cy="64" r="9"/></g>
      <circle cx="85" cy="65" r="3"/><circle cx="115" cy="65" r="3"/><ellipse cx="100" cy="90" rx="6" ry="8"/>`,
  };

  // A wraparound visor: tinted so the face still reads, with a light sweeping across it.
  const VISOR = `<g class="visor">
    <path d="M62 55L96 52L100 56L104 52L138 55L135 73L112 77L100 69L88 77L65 73Z" fill="#4fe0e8" fill-opacity="0.4"/>
    <path class="glint" d="M76 58l-6 12M84 58l-3 6" fill="none" stroke="#fff" stroke-width="3"/>
    <path d="M67 57h26M107 57h26" fill="none" stroke="#bffaff" stroke-width="2"/>
    <rect x="53" y="55" width="11" height="19" rx="4" fill="#c6d2fb"/><rect x="136" y="55" width="11" height="19" rx="4" fill="#c6d2fb"/>
    <circle cx="58.5" cy="64.5" r="2.5" fill="#4fe0e8" stroke="none"/><circle class="led" cx="141.5" cy="64.5" r="2.5" fill="#f4768f" stroke="none"/>
  </g>`;

  // Arms and legs are a wide navy stroke with a narrower colored one inside.
  const limb = (d, color = '#c6d2fb') =>
    `<path d="${d}" fill="none" stroke="${line}" stroke-width="20"/><path d="${d}" fill="none" stroke="${color}" stroke-width="9"/>`;

  const head = (mood) => `<g class="dog-head">
    <path d="M70 44Q42 34 36 66Q33 86 47 90Q62 88 68 66Z" fill="#f2bd8a"/>
    <path d="M128 42Q132 12 156 14Q166 34 146 60Z" fill="#f2bd8a"/>
    <path d="M100 26q13-1 19 7q13 1 17 13q11 7 8 20q7 12-3 21q-1 14-16 17q-9 9-25 8q-16 1-25-8q-15-3-16-17q-10-9-3-21q-3-13 8-20q4-12 17-13q6-8 19-7z" fill="#fff8ee"/>
    <ellipse cx="115" cy="64" rx="15" ry="16" fill="#f2bd8a" stroke="none"/>
    <path d="M90 28q4-14 16-12q-6 6-2 11" fill="#fff8ee"/>
    <g fill="${line}">${FACES[mood] || FACES.idle}<ellipse cx="100" cy="79" rx="7" ry="5"/></g>
    ${VISOR}
  </g>`;

  function dog(mood = 'idle', headOnly = false) {
    const open = (box, cls) => `<svg viewBox="${box}" class="dog ${cls}" role="img" aria-label="Biscuit the robot dog"
      stroke="${line}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">`;
    if (headOnly) return `${open('30 8 140 108', 'dog-face')}${head(mood)}</svg>`;
    return `${open('0 0 200 204', 'dog-full')}
      <g class="dog-bob">
        ${limb('M74 160L52 172L58 188')}${limb('M126 160L148 172L142 188')}
        ${limb('M48 128Q18 124 20 150')}${limb('M152 128Q182 124 180 150')}
        <path d="M6 164q0-17 14-17t14 17l-9-6l-5 9l-5-9zM166 164q0-17 14-17t14 17l-9-6l-5 9l-5-9z" fill="#f5d584"/>
        <g class="antenna"><path d="M48 110L30 66" fill="none" stroke="#c6d2fb" stroke-width="5"/><circle cx="29" cy="62" r="9" fill="#f4a9bb"/></g>
        ${head(mood)}
        <path d="M72 102q28 18 56 0l-4 16H76z" fill="#f4a9bb"/><circle cx="100" cy="117" r="7" fill="#f5d584"/>
        <path d="M40 116h120q-4 54-60 54t-60-54z" fill="#a9bdfa"/>
        <rect x="32" y="108" width="136" height="17" rx="8.5" fill="#c6d2fb"/>
        <ellipse cx="72" cy="108" rx="14" ry="10" fill="#fff8ee"/><ellipse cx="128" cy="108" rx="14" ry="10" fill="#fff8ee"/>
        <path d="M68 108v7M76 108v7M124 108v7M132 108v7" stroke-width="3"/>
        <path d="M100 135l5 9 10 2-7 7 2 10-10-5-10 5 2-10-7-7 10-2z" fill="#9fe3bf"/>
      </g>
      <ellipse cx="56" cy="192" rx="22" ry="9" fill="#d3b8f5"/><ellipse cx="144" cy="192" rx="22" ry="9" fill="#d3b8f5"/>
    </svg>`;
  }

  root.Dog = dog;
})(this);
