// Copyright (c) 2026 Janat Yasser. All rights reserved.
/*
 * Draws the pictures of the README (docs/pictures/*.svg), each for wide screens and for phones.
 *
 *     cd docs/draw && npm install && node draw.mjs
 */
import { Picture, font, g, rect, circle, path, line, width, n } from './kit.mjs';

font('h', 'lexend', 800);
font('b', 'lexend', 600);
font('t', 'lexend', 400);

const MINT = '#8ff0c4',
  DEEP = '#0f2e2a',
  WHITE = '#ffffff',
  YELLOW = '#ffd34d',
  RED = '#ff5a4f',
  GREY = '#a9c4bd';
const SKIN = {
  a: ['#f3c6a2', '#dfa57c'],
  b: ['#c98a5e', '#ac6f45'],
  c: ['#8d5836', '#724326'],
  d: ['#e2a67b', '#c78758'],
  e: ['#6f4229', '#57301c'],
};

// ---------- hands ----------

/** A raised hand, palm to us. The wrist starts at (0, 0) and the fingers go up. Drawn as thick strokes in one colour, so the parts melt together. */
const POSES = {
  open: {
    palm: [-37, -98, 74, 84, 28],
    strokes: [
      [-28, -84, -42, -166, 21],
      [-9.5, -88, -14, -184, 21.5],
      [10, -88, 14, -180, 21.5],
      [28, -82, 41, -154, 19],
      [-26, -40, -66, -88, 21],
    ],
  },
  flat: {
    palm: [-37, -98, 74, 84, 28],
    strokes: [
      [-26.5, -84, -28, -168, 21],
      [-9, -88, -9.5, -182, 21],
      [9, -88, 9.5, -178, 21],
      [27, -82, 28, -160, 19],
      [-26, -40, -52, -104, 20],
    ],
  },
  one: {
    palm: [-37, -98, 74, 84, 26],
    strokes: [
      [-24, -84, -27, -184, 22.5],
      [-3, -88, -2, -102, 24],
      [15, -86, 16, -99, 23],
      [29, -80, 30, -92, 18],
      [-24, -36, 14, -62, 21],
    ],
  },
};
const shape = (pose, color, grow = 0) => {
  const {
    palm: [x, y, w, h, r],
    strokes,
  } = POSES[pose];
  return (
    rect(x - grow, y - grow, w + 2 * grow, h + 2 * grow, color, { rx: r + grow }) +
    rect(-25 - grow, -40, 50 + 2 * grow, 72, color) +
    strokes.map(([a, b, c, d, k]) => line(`M${a} ${b}L${c} ${d}`, color, k + 2 * grow)).join('')
  );
};
const creases = {
  open: 'M-26 -62C-8 -74 14 -72 30 -80M-24 -46C-6 -56 4 -44 4 -22',
  flat: 'M-26 -62C-8 -74 14 -72 30 -80M-22 -46C-6 -56 4 -44 4 -22',
  one: 'M8 -84V-98M23 -80V-91M-14 -84V-94M-20 -44C-6 -50 6 -56 18 -70',
};

function hand(p, { pose, skin, sleeve, trim, name, flip = false, extra = '' }, size, long, ghost = false) {
  const cuff = 34,
    wide = 42,
    body = [];
  if (ghost) {
    body.push(rect(-90, -230, 180, 262, 'url(#dash)', { mask: `url(#gone-${pose})` }));
    body.push(
      path(`M${-wide} ${cuff}h${2 * wide}V${long}h${-2 * wide}z`, 'none', {
        stroke: DEEP,
        strokeWidth: 4,
        strokeDasharray: '13 9',
      }),
    );
  } else {
    body.push(shape(pose, SKIN[skin][0]), line(creases[pose], SKIN[skin][1], 3.6), extra);
    body.push(
      path(`M${-wide + 4} ${cuff}h${2 * wide - 8}L${wide + 3} ${long}H${-wide - 3}z`, sleeve),
      rect(-wide - 1, cuff - 13, 2 * wide + 2, 24, trim, { rx: 9 }),
    );
  }
  return (
    g(body, { transform: `scale(${flip ? -size : size} ${size})` }) +
    p.text(name, 0, (cuff + 46) * size, size > 1 ? 21.5 : 17.5, 'b', ghost ? DEEP : WHITE, { anchor: 'middle' })
  );
}
const mask = (pose) =>
  `<mask id="gone-${pose}" maskUnits="userSpaceOnUse" x="-90" y="-230" width="180" height="270">${shape(pose, '#fff', 3.6)}${shape(pose, '#000', -0.6)}</mask>`;

const CLASS = [
  { name: 'Farah', pose: 'open', skin: 'a', sleeve: '#f0523d', trim: '#ffb3a4' },
  { name: 'Karim', pose: 'open', flip: true, gone: true },
  { name: 'Laila', pose: 'one', skin: 'c', sleeve: '#6b45e0', trim: '#c9b8ff' },
  {
    name: 'Mariam',
    pose: 'open',
    skin: 'd',
    sleeve: '#0c7f8f',
    trim: '#8fe0e8',
    flip: true,
    extra: rect(-27, -6, 54, 10, YELLOW, { rx: 5 }),
  },
  { name: 'Omar', pose: 'flat', skin: 'e', sleeve: '#e08a00', trim: '#ffe0a0' },
  {
    name: 'Youssef',
    pose: 'one',
    skin: 'b',
    sleeve: '#2458d8',
    trim: '#b7ccff',
    flip: true,
    extra:
      rect(-28, -8, 56, 15, DEEP, { rx: 4 }) +
      circle(0, 0, 13, WHITE, { stroke: DEEP, strokeWidth: 4 }) +
      line('M0 -6V0H5', DEEP, 2.6),
  },
  { name: 'Ziad', pose: 'open', skin: 'a', sleeve: '#d43d7c', trim: '#ffc3dc' },
];

function hero(phone) {
  const [w, h] = phone ? [640, 870] : [880, 540],
    shown = phone ? CLASS.filter((c) => c.name.length < 6) : CLASS;
  const p = new Picture(phone ? 'hero-phone' : 'hero', w, h, {
    bg: MINT,
    radius: phone ? 34 : 26,
    title: `Everyone here? A row of raised hands in colourful sleeves, each with a name on it: ${shown
      .filter((c) => !c.gone)
      .map((c) => c.name)
      .join(
        ', ',
      )}. Between them is one hand that is only a dashed outline. It belongs to Karim, who is missing. Attendly: attendance for a whole class in a few taps.`,
  });
  p.extra = `<pattern id="dash" width="17" height="17" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">${rect(0, 0, 11, 17, DEEP)}</pattern>${mask('open')}<clipPath id="card">${rect(0, 0, w, h, '#000', { rx: phone ? 34 : 26 })}</clipPath>`;
  const body = [];
  if (phone)
    body.push(
      p.text('Attendly', 43, 72, 28, 'b', DEEP),
      p.lines(['Everyone', 'here?'], 38, 186, 116, 'h', DEEP, 116, { ls: -0.05 }),
      p.lines(['Attendance for a whole class', 'in a few taps.'], 43, 366, 29, 't', DEEP, 40),
    );
  else
    body.push(
      p.text('Attendly', 41, 50, 20, 'b', DEEP),
      p.text('Everyone here?', 36, 138, 98, 'h', DEEP, { ls: -0.05 }),
      p.text('Attendance for a whole class in a few taps.', 42, 186, 22, 't', DEEP),
    );
  const seats = shown.map((c, k) =>
    phone
      ? { ...c, k, x: 84 + k * 120, y: [712, 700, 722, 694, 714][k], size: 1.06, long: 180 }
      : { ...c, k, x: 88 + k * 118, y: [434, 424, 444, 430, 420, 440, 428][k], size: 0.98, long: 150 },
  );
  // the names are called one after the other
  p.css = seats
    .map((s) => {
      const t = 50 + s.k * (phone ? 7 : 5.4);
      return `.h${s.k}{animation:h${s.k} 13s cubic-bezier(.3,1.4,.5,1) infinite}@keyframes h${s.k}{0%,42%{transform:none}46%,${n(t)}%{transform:translateY(${phone ? 420 : 320}px)}${n(t + 5)}%,100%{transform:none}}`;
    })
    .join('');
  body.push(
    `<g clip-path="url(#card)">${seats.map((s) => g(g(hand(p, { ...s, name: s.gone ? 'Karim?' : s.name }, s.size, s.long, s.gone), { class: `h${s.k}` }), { transform: `translate(${s.x} ${s.y})` })).join('')}</g>`,
  );
  p.save(body);
}

// ---------- a line, not a trapdoor ----------

/** Standing on (0, 0), about 170 tall. */
function person({ shirt, skin, hair, look }) {
  const [face, shade] = SKIN[skin],
    back =
      {
        long: path('M-31 -132C-34 -170 34 -170 31 -132V-92C31 -84 -31 -84 -31 -92Z', hair),
        curly: [
          [-22, -148, 13],
          [-8, -159, 14],
          [9, -159, 14],
          [23, -148, 13],
          [-27, -134, 10],
          [27, -134, 10],
        ]
          .map(([x, y, r]) => circle(x, y, r, hair))
          .join(''),
      }[look] ?? '';
  const front = {
    long: path(
      'M-25 -130C-24 -152 -8 -157 2 -155C16 -156 25 -148 25 -130C14 -134 6 -140 2 -147C-4 -138 -14 -132 -25 -130Z',
      hair,
    ),
    short: path(
      'M-27 -128C-31 -160 -12 -165 2 -163C20 -165 31 -152 27 -128C22 -134 20 -141 18 -145C4 -140 -12 -142 -19 -146C-20 -140 -23 -133 -27 -128Z',
      hair,
    ),
    curly: '',
  }[look];
  return [
    back,
    rect(-21, -40, 17, 36, '#4a7d73', { rx: 3 }),
    rect(4, -40, 17, 36, '#4a7d73', { rx: 3 }),
    rect(-25, -8, 22, 8, WHITE, { rx: 4 }),
    rect(3, -8, 22, 8, WHITE, { rx: 4 }),
    path('M-35 -36V-76C-35 -92 -23 -98 -12 -98H12C23 -98 35 -92 35 -76V-36Z', shirt),
    line('M-20 -36V-68M20 -36V-68', '#00000026', 3),
    rect(-9, -108, 18, 16, shade, { rx: 7 }),
    circle(0, -130, 25.5, face),
    front,
    circle(-9, -128, 2.7, DEEP),
    circle(9, -128, 2.7, DEEP),
    line('M-7 -118Q0 -112 7 -118', DEEP, 2.6),
  ].join('');
}

/** The rule of the app (standingFrom in config.php): excused lectures don't count, and "close" starts at 80% of the limit. */
const LIMIT = 20,
  HELD = 12;
const GROUP = [
  { name: 'Hana', missed: 0, shirt: '#ff8a5c', skin: 'd', hair: '#2b1a12', look: 'long' },
  { name: 'Adam', missed: 1, shirt: '#7c5cf0', skin: 'b', hair: '#1c1310', look: 'curly' },
  { name: 'Mariam', missed: 2, shirt: '#17a3b5', skin: 'a', hair: '#5b321c', look: 'long' },
  { name: 'Ziad', missed: 4, shirt: '#f2b01e', skin: 'c', hair: '#17100d', look: 'short' },
].map((s) => ({ ...s, rate: Math.round((s.missed / HELD) * 1000) / 10 }));

function limit(phone) {
  const [w, h] = phone ? [640, 936] : [880, 540],
    X = (rate) => (phone ? 78 + rate * 14.6 : 92 + rate * 20.4),
    floor = phone ? 616 : 390,
    end = w;
  const p = new Picture(phone ? 'limit-phone' : 'limit', w, h, {
    bg: DEEP,
    radius: phone ? 34 : 26,
    title: `A line, not a trapdoor. Four students stand on a coloured floor: the more lectures they miss, the further to the right. A white line marks the absence limit of ${LIMIT} percent. ${GROUP.map((s) => `${s.name} missed ${s.missed} of ${HELD}`).join(', ')}. Hana and Adam are fine, Mariam is close to the line and gets a warning, and Ziad is over it, where a teacher decides. Nobody is dropped automatically.`,
  });
  const body = [],
    bar = phone ? 34 : 26;
  body.push(
    phone
      ? p.lines(['A line, not', 'a trapdoor.'], 39, 122, 92, 'h', WHITE, 94, { ls: -0.05 })
      : p.text('A line, not a trapdoor.', 37, 104, 70, 'h', WHITE, { ls: -0.05 }),
  );
  body.push(
    phone
      ? p.lines(['Attendly warns early.', 'A teacher decides.'], 43, 282, 29, 't', GREY, 40)
      : p.text('Attendly warns early. A teacher decides. Nobody is dropped automatically.', 41, 146, 21, 't', GREY),
  );
  const near = X(LIMIT * 0.8),
    lim = X(LIMIT);
  p.extra = `<clipPath id="card">${rect(0, 0, w, h, '#000', { rx: phone ? 34 : 26 })}</clipPath>`;
  body.push(
    `<g clip-path="url(#card)">${rect(0, floor, near, bar, MINT)}${rect(near, floor, lim - near, bar, YELLOW)}${rect(lim, floor, end - lim, bar, RED)}</g>`,
  );
  body.push(
    rect(
      lim - (phone ? 4 : 3),
      floor - (phone ? 214 : 176),
      phone ? 8 : 6,
      (phone ? 214 : 176) + bar + (phone ? 12 : 10),
      WHITE,
      { rx: 3 },
    ),
    p.text(`limit: ${LIMIT}%`, lim + (phone ? 16 : 14), floor - (phone ? 188 : 158), phone ? 27 : 18, 'b', WHITE),
  );
  const f = phone ? 25 : 18,
    size = phone ? 1 : 1;
  GROUP.forEach((s, k) => {
    const x = X(s.rate),
      y = floor + bar;
    body.push(g(g(person(s), { transform: `translate(${n(x)} ${floor}) scale(${size})` }), { class: `w${k}` }));
    body.push(
      g(
        [
          p.text(s.name, x, y + f * 1.75, f, 'b', WHITE, { anchor: 'middle' }),
          p.text(
            phone ? `${s.missed} of ${HELD}` : `missed ${s.missed} of ${HELD}`,
            x,
            y + f * 3.05,
            f * 0.94,
            't',
            GREY,
            { anchor: 'middle' },
          ),
        ],
        { class: 'who' },
      ),
    );
  });
  const say = [
    ['fine', X(GROUP[0].rate) - (phone ? 30 : 34), 'start', MINT],
    [phone ? 'close' : 'close: one more is too many', X(GROUP[2].rate), 'middle', YELLOW],
    [phone ? 'over' : 'over: time to talk', X(GROUP[3].rate), 'middle', RED],
  ];
  if (phone)
    body.push(
      p.lines(
        ['Hana and Adam are fine.', 'Mariam gets a warning: one more', 'absence is too many. Ziad is over.'],
        43,
        808,
        27,
        't',
        WHITE,
        38,
      ),
    );
  else
    say.forEach(([t, x, anchor, c]) =>
      body.push(
        p.text(
          t,
          anchor === 'start' ? (X(GROUP[0].rate) + X(GROUP[1].rate)) / 2 : x,
          512,
          17,
          'b',
          c === RED ? '#ff8d85' : c,
          { anchor: 'middle' },
        ),
      ),
    );
  // the term goes by: everyone starts at zero, and every missed lecture moves them on
  p.css =
    `.who{animation:who 14s linear infinite}@keyframes who{0%,42%{opacity:1}44%,91%{opacity:0}95%,100%{opacity:1}}` +
    GROUP.map((s, k) => {
      if (!s.missed) return '';
      const dx = X(0) - X(s.rate),
        hops = Array.from({ length: s.missed }, (_, i) => [54 + ((i + 0.6) * 38) / s.missed, i + 1]);
      return `.w${k}{animation:w${k} 14s ease-in-out infinite}@keyframes w${k}{0%,42%{transform:none;opacity:1}44%{transform:none;opacity:0}44.1%{transform:translateX(${n(dx)}px);opacity:0}48%{transform:translateX(${n(dx)}px);opacity:1}${hops.map(([t, i]) => `${n(t - 3)}%{transform:translateX(${n(dx * (1 - (i - 1) / s.missed))}px)}${n(t)}%{transform:translateX(${n(dx * (1 - i / s.missed))}px)}`).join('')}100%{transform:none}}`;
    }).join('');
  p.save(body);
}

for (const phone of [false, true]) {
  hero(phone);
  limit(phone);
}
