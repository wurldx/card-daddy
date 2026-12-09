/* Keep the cards exactly as authored for the generated code. */
window.__heroSrc = { cards: document.getElementById('stage').innerHTML };

/* Endless diagonal loop: cards enter at the top-right, glide down-left, and wrap.
   Every card rides one path made from the four slots measured from the reference. Between
   two points of the path the four corners are interpolated, and a matrix3d is rebuilt every
   frame, so the perspective stays correct while the card moves.

   Settings:
   COUNT  cards across the diagonal. 4 = the original layout; more cards = smaller, denser cards
   SCALE  card size. The whole composition grows or shrinks as one, so spacing and overlap always stay right
   SPEED  motion speed multiplier. 1 = current speed; applies to movement, not the Snappy pause
   SPOT   spotlight on the card in the middle: 0 = off, 1 = full. The other cards dim, the middle one lifts and turns upright
   BLUR   how much the other cards blur while one is in the spotlight: 0 = none, 1 = strongest */
const COUNT = 4;
const SCALE = 1;
const SPOT = 1;
const BLUR = 0.5;
const INITIAL_MODE = 'graceful';
const SPEED_SCALE = 1;
const BLUR_MAX = 12;               // blur at BLUR = 1, in px on a full-size card (it shrinks with the card)
const SPEED = 0.1;                  // drift speed, in card spacings per second at 4 cards (lower = slower)
const SW = 1645;
const SH = 1055;
const PHONE_FIT = 0.0012; // portrait stage scale: middle card fills about 3/4 of the screen width

const hero = document.querySelector('.hero');
const stage = document.getElementById('stage');
const originals = [...stage.querySelectorAll('.card')];
const imageCount = originals.length;
originals.forEach((card, index) => {
  card._imageIndex = index;
});

/* Control values become targets; current values ease toward them for smooth updates. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const targetSettings = {
  count: clamp(COUNT, 4, 16),
  scale: clamp(SCALE, 0.4, 2),
  speed: clamp(SPEED_SCALE, 0.5, 2),
  spot: clamp(SPOT, 0, 1),
  blur: clamp(BLUR, 0, 1)
};
const currentSettings = {
  count: targetSettings.count,
  scale: targetSettings.scale,
  speed: targetSettings.speed,
  spot: targetSettings.spot,
  blur: targetSettings.blur
};

window.heroControls = {
  set(count, scale, spot, blur, speed) {
    if (count != null) {
      targetSettings.count = clamp(count, 4, 16);
    }
    if (scale != null) {
      targetSettings.scale = clamp(scale, 0.4, 2);
    }
    if (spot != null) {
      targetSettings.spot = clamp(spot, 0, 1);
    }
    if (blur != null) {
      targetSettings.blur = clamp(blur, 0, 1);
    }
    if (speed != null) {
      targetSettings.speed = clamp(speed, 0.5, 2);
    }
  },
  setMode(modeName, save) {
    setMode(modeName, save);
  }
};

/* ---- The path: [TL, TR, BR, BL] corners in stage pixels ---- */
const LEFT = [
  [-339.1, 564.7], [16.9, 523.1], [72.2, 847.1], [-267.4, 961.7]
];
const SECOND = [
  [45.5, 577.9], [469, 424.2], [609.5, 788.1], [81.7, 943.1]
];
const CENTRE = [
  [481.5, 422.3], [1057.5, 198.5], [1247.5, 649.6], [642.9, 883.5]
];
const RIGHT = [
  [1160.8, 170.8], [1803.6, -96.1], [1987.8, 498.2], [1294.2, 670.7]
];
const BASE = [LEFT, SECOND, CENTRE, RIGHT];
const CENTRE_TRANSLATION = [
  SW / 2 - CENTRE.reduce((sum, corner) => sum + corner[0], 0) / 4,
  SH / 2 - CENTRE.reduce((sum, corner) => sum + corner[1], 0) / 4
];
const GROWTH = 1.28;

function shift(quad, dx, dy, scale) {
  const centerX = quad.reduce((sum, point) => sum + point[0], 0) / 4;
  const centerY = quad.reduce((sum, point) => sum + point[1], 0) / 4;

  return quad.map(point => [
    centerX + (point[0] - centerX) * scale + dx,
    centerY + (point[1] - centerY) * scale + dy
  ]);
}

const quadCentre = quad => quad.reduce(
  (centre, point) => [centre[0] + point[0] / 4, centre[1] + point[1] / 4],
  [0, 0]
);

function extendedSlot(index) {
  if (index >= 0 && index <= 3) {
    return BASE[index];
  }

  if (index > 3) {
    const t = index - 3;
    const [rightX, rightY] = quadCentre(RIGHT);
    const [centreX, centreY] = quadCentre(CENTRE);
    const geo = GROWTH * (Math.pow(GROWTH, t) - 1) / (GROWTH - 1);
    return shift(
      RIGHT,
      (rightX - centreX) * geo,
      (rightY - centreY) * geo,
      Math.pow(GROWTH, t)
    );
  }

  const t = -index;
  const ratio = 1 / GROWTH;
  const [leftX, leftY] = quadCentre(LEFT);
  const [secondX, secondY] = quadCentre(SECOND);
  const geo = ratio * (Math.pow(ratio, t) - 1) / (ratio - 1);
  return shift(
    LEFT,
    (leftX - secondX) * geo,
    (leftY - secondY) * geo,
    Math.pow(ratio, t)
  );
}

/* u = 0..3 runs through the four measured slots. Catmull-Rom interpolation keeps
   each corner's motion smooth while the geometric extension carries the path onward. */
function pathQuad(u) {
  let quad;
  if (u <= 0) {
    quad = extendedSlot(u);
  } else if (u >= 3) {
    quad = extendedSlot(u);
  } else {
    const segment = Math.min(2, Math.floor(u));
    const t = u - segment;
    const p0 = extendedSlot(segment - 1);
    const p1 = extendedSlot(segment);
    const p2 = extendedSlot(segment + 1);
    const p3 = extendedSlot(segment + 2);
    const t2 = t * t;
    const t3 = t2 * t;
    quad = p1.map((point, corner) => point.map((coordinate, axis) => {
      const a = p0[corner][axis];
      const b = coordinate;
      const c = p2[corner][axis];
      const d = p3[corner][axis];
      return 0.5 * (
        2 * b +
        (-a + c) * t +
        (2 * a - 5 * b + 4 * c - d) * t2 +
        (-a + 3 * b - 3 * c + d) * t3
      );
    }));
  }

  return shift(quad, CENTRE_TRANSLATION[0], CENTRE_TRANSLATION[1], 1);
}

const dragPathStart = quadCentre(pathQuad(1.95));
const dragPathEnd = quadCentre(pathQuad(2.05));
const dragPathVector = [
  dragPathEnd[0] - dragPathStart[0],
  dragPathEnd[1] - dragPathStart[1]
];
const SLOT_LEN = Math.hypot(...dragPathVector) / 0.1;
const DIR = dragPathVector.map(component => component / Math.hypot(...dragPathVector));

/* ---- Geometry helper ---- */
function matrixFor(q, w, h) {       // flat w x h box -> quad, as CSS matrix3d
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const k = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + k * x3;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + k * y3;
  return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
}

/* ---- Cards ----
   Cards sit on an endless row of numbered "nodes" n, one card spacing apart. Node n shows image
   n + 2 (wrapping), so a position always keeps its picture while the settings change. Only the
   nodes that can be seen (plus a hidden one at each end) get a card; the rest are parked. */
const free = originals.map(card => [card]); // parked cards, grouped by source image
originals.forEach(card => {
  card.style.display = 'none';
});
const live = new Map(); // path node number -> card currently using that position

function acquire(node) {
  const imageIndex = (((node + 2) % imageCount) + imageCount) % imageCount;
  let card = free[imageIndex].pop();

  if (!card) {
    card = originals[imageIndex].cloneNode(true);
    card.setAttribute('aria-hidden', 'true');
    card.querySelector('img').alt = '';
    card._imageIndex = imageIndex;
    stage.appendChild(card);
  }

  card._blurValue = null;
  card.style.display = '';
  return card;
}

function release(node, card) {
  card.style.display = 'none';
  free[card._imageIndex].push(card);
  live.delete(node);
}

/* ---- State ---- */
let position = 0; // scroll position, in card spacings
let driftEase = 1;
let velocity = 0; // drag momentum, in spacings per second
let dragging = false;
let lastT = 0;
let stageScale = 1;
let appliedScale = 0;
let appliedSpot = -1;
let lite = false;
let portrait = false;
let onScreen = true;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const touchScreen = matchMedia('(pointer: coarse)');

/* Which part of the path is on screen? Found by testing real card positions, so the row of
   cards always reaches past every edge of the screen, at any size, count or window shape. */
const range = { a: 0, b: 3, key: '' };

function updateRange(s) {
  const width = hero.clientWidth;
  const height = hero.clientHeight;
  const key = [stageScale, s, width, height].join();
  if (key === range.key) {
    return;
  }

  range.key = key;
  const offsetX = (width - SW * stageScale) / 2;
  const offsetY = (height - SH * stageScale) / 2;
  const minX = -offsetX / stageScale - 140;
  const maxX = (width - offsetX) / stageScale + 140;
  const minY = -offsetY / stageScale - 140;
  const maxY = (height - offsetY) / stageScale + 140;
  let a = Infinity, b = -Infinity;

  for (let u = -14; u <= 14; u += 0.05) {
    const quad = shift(pathQuad(u), 0, 0, s);
    const xs = quad.map(corner => corner[0]);
    const ys = quad.map(corner => corner[1]);
    const intersectsViewport =
      Math.max(...xs) >= minX &&
      Math.min(...xs) <= maxX &&
      Math.max(...ys) >= minY &&
      Math.min(...ys) <= maxY;

    if (intersectsViewport) {
      if (u < a) a = u;
      if (u > b) b = u;
    }
  }

  if (!(a <= b)) {
    a = 0;
    b = 3;
  }

  range.a = a - 0.6;
  range.b = b + 0.6;
}

/* Turns a quad toward an upright rectangle with the same centre and average size.
   amt 0 = unchanged (tilted in perspective), 1 = facing straight at you. */
function uprightBlend(q, amt) {
  if (amt <= 0) return q;
  const edgeLength = (start, end) => Math.hypot(
    q[end][0] - q[start][0],
    q[end][1] - q[start][1]
  );
  const halfWidth = (edgeLength(0, 1) + edgeLength(3, 2)) / 4;
  const halfHeight = (edgeLength(0, 3) + edgeLength(1, 2)) / 4;
  const centerX = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const centerY = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const upright = [
    [centerX - halfWidth, centerY - halfHeight],
    [centerX + halfWidth, centerY - halfHeight],
    [centerX + halfWidth, centerY + halfHeight],
    [centerX - halfWidth, centerY + halfHeight]
  ];

  return q.map((corner, index) => [
    corner[0] + (upright[index][0] - corner[0]) * amt,
    corner[1] + (upright[index][1] - corner[1]) * amt
  ]);
}

let lastRenderKey = '';

function render(stagger) {
  const s = 4 / currentSettings.count; // spacing and card size relative to the four-card layout
  const width = hero.clientWidth;
  const height = hero.clientHeight;
  const key = [
    position, stagger, currentSettings.count, currentSettings.spot,
    currentSettings.blur, stageScale, width, height, portrait, lite
  ].join('|');
  if (key === lastRenderKey) {
    return;
  }
  lastRenderKey = key;
  updateRange(s);
  const firstNode = Math.ceil((range.a - 1.5) / s - 0.5 - position);
  const lastNode = Math.floor((range.b - 1.5) / s - 0.5 - position);

  for (const [node, card] of live) {
    if (node < firstNode || node > lastNode) {
      release(node, card);
    }
  }

  for (let node = firstNode; node <= lastNode; node++) {
    let card = live.get(node);
    if (!card) {
      card = acquire(node);
      live.set(node, card);
    }

    const rest = 1.5 + (node + position + 0.5) * s;
    const pathPosition = rest + clamp(rest - 2, -1.5, 1.5) * 0.05 * stagger;
    const proximity = Math.min(
      1,
      Math.max(0, 1 - Math.abs(pathPosition - 2) / s) * 1.6
    );
    const focus = proximity * proximity * (3 - 2 * proximity);
    const spotlight = focus * currentSettings.spot;
    const dim = currentSettings.spot - spotlight;
    const quad = uprightBlend(pathQuad(pathPosition), spotlight);
    const blur = Math.round(
      currentSettings.blur *
      (lite ? BLUR_MAX * 0.6 : BLUR_MAX) *
      (1 - focus) * 2
    ) / 2;
    const cardScale = s * (1 + 0.07 * spotlight);

    card.style.transform = matrixFor(
      shift(quad, 0, 0, cardScale),
      623,
      482
    );
    const nextFilter = blur > 0 ? `blur(${blur}px)` : 'none';
    if (card._blurValue !== blur) {
      card.style.filter = nextFilter;
      card._blurValue = blur;
    }
    card.style.setProperty('--shadow-opacity', (0.55 + 0.45 * spotlight).toFixed(3));
    card.style.setProperty('--dim-opacity', (0.2 * dim).toFixed(3));

    const d = (pathPosition - 2) / s;
    const stackingKey = d < 0 ? d : -d / 9;
    card.style.zIndex = Math.round((stackingKey + 100) * 1000);
  }
}

/* ---- Motion modes ----
   graceful: continuous slow drift (SPEED above).
   snappy:   one quick slide to the next position, a short pause, then repeat. */
const SNAPPY = {
  hold: 0.5
};
let mode = INITIAL_MODE;
let snappyTarget = null;
let snappyHoldTime = 0; // seconds paused since the last slide
let stagger = 0;
let motionVelocity = 0;

function spring(x, v, dt, w) {
  const e = Math.exp(-w * dt);
  const c = v + w * x;
  return [(x + c * dt) * e, (v - c * w * dt) * e];
}

function startStep(to) {
  snappyTarget = to;
}

function frame(now) {
  if (!onScreen || document.hidden) {
    lastT = now;
    requestAnimationFrame(frame);
    return;
  }

  const dt = Math.min((now - lastT) / 1000 || 0, 0.05);
  lastT = now;
  const easing = 1 - Math.exp(-dt * 8);
  const target = {
    count: Math.min(targetSettings.count, lite ? 8 : 16),
    scale: targetSettings.scale,
    speed: targetSettings.speed,
    spot: targetSettings.spot,
    blur: targetSettings.blur
  };

  for (const key in target) {
    const difference = target[key] - currentSettings[key];
    currentSettings[key] = Math.abs(difference) < 0.0005
      ? target[key]
      : currentSettings[key] + difference * easing;
  }

  if (currentSettings.scale !== appliedScale) fit();
  if (currentSettings.spot !== appliedSpot) {
    appliedSpot = currentSettings.spot;
    hero.style.setProperty('--spot', currentSettings.spot);
  }

  const s = 4 / currentSettings.count;
  if (dragging) {
    motionVelocity = velocity;
  } else {
    if (mode === 'snappy') {
      if (snappyTarget != null) {
        let x = position - snappyTarget;
        [x, velocity] = spring(x, velocity, dt, 11 * currentSettings.speed);
        position = snappyTarget + x;
        motionVelocity = velocity;
        if (Math.abs(x) < 0.0005 && Math.abs(velocity) < 0.002) {
          position = snappyTarget;
          velocity = 0;
          motionVelocity = 0;
          snappyTarget = null;
          snappyHoldTime = 0;
          stagger = 0;
        }
      } else if (!reduceMotion.matches) {
        velocity = 0;
        motionVelocity = 0;
        snappyHoldTime += dt;
        if (snappyHoldTime >= SNAPPY.hold) {
          startStep(Math.round(position) - 1);
        }
      } else {
        velocity = 0;
        motionVelocity = 0;
        stagger = 0;
      }
    } else {
      const target = reduceMotion.matches ? 0 : 1;
      driftEase += (target - driftEase) * Math.min(1, dt * 5);
      if (target === 0 && driftEase < 0.001) driftEase = 0;
      motionVelocity = -SPEED * currentSettings.speed / s * driftEase + velocity;
      position += motionVelocity * dt;
      velocity *= Math.exp(-dt * 3.2);
      if (Math.abs(velocity) < 0.002) velocity = 0;
    }
  }

  const amount = Math.min(1, Math.abs(motionVelocity) / 1.5);
  const targetStagger = motionVelocity < 0 ? amount : -amount;
  stagger += (targetStagger - stagger) * Math.min(1, dt * 14);
  if (Math.abs(stagger) < 0.001) stagger = 0;

  render(stagger);
  requestAnimationFrame(frame);
}

/* ---- Fit the stage to the hero ----
   Wide screens: the stage covers the hero. Portrait screens (phones): covering would crop the
   picture down to one card, so instead the stage is zoomed out until the middle card fills about
   3/4 of the width, with its neighbours peeking in along the diagonal. */
function fit() {
  const w = hero.clientWidth, h = hero.clientHeight;
  if (!w || !h) {
    return;
  }

  appliedScale = currentSettings.scale;
  lite = touchScreen.matches || w < 700;
  portrait = h > w * 1.15;
  stageScale = (portrait ? w * PHONE_FIT : Math.max(w / SW, h / SH)) * currentSettings.scale;
  stage.style.setProperty('--k', stageScale);
  stage.style.setProperty('--tx', (w - SW * stageScale) / 2 + 'px');
  stage.style.setProperty('--ty', (h - SH * stageScale) / 2 + 'px');
}
new ResizeObserver(fit).observe(hero);
if ('IntersectionObserver' in window) new IntersectionObserver(e => { onScreen = e[e.length - 1].isIntersecting; }).observe(hero);
fit();

/* ---- Drag with mouse or touch (momentum on release) ---- */
let lx = 0;
let ly = 0;
let lm = 0;

hero.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) {
    return;
  }

  dragging = true;
  snappyTarget = null;
  velocity = 0;
  motionVelocity = 0;
  lx = e.clientX;
  ly = e.clientY;
  lm = performance.now();
  hero.classList.add('is-dragging');
  hero.setPointerCapture(e.pointerId);
});

hero.addEventListener('pointermove', e => {
  if (!dragging) {
    return;
  }

  const now = performance.now();
  const s = 4 / currentSettings.count;
  const dp = ((e.clientX - lx) * DIR[0] + (e.clientY - ly) * DIR[1]) /
    (SLOT_LEN * s * stageScale);
  position += dp;
  velocity = velocity * 0.6 + (dp / (Math.max(now - lm, 1) / 1000)) * 0.4;
  lx = e.clientX;
  ly = e.clientY;
  lm = now;
});

function endDrag(e) {
  if (!dragging) {
    return;
  }

  dragging = false;
  hero.classList.remove('is-dragging');
  const vmax = 3 / (4 / currentSettings.count);
  velocity = Math.max(-vmax, Math.min(vmax, velocity));
  if (mode === 'snappy') {
    snappyTarget = null;
    startStep(Math.round(position + velocity * 0.3));
    snappyHoldTime = 0;
  }

  try {
    hero.releasePointerCapture(e.pointerId);
  } catch (_) {}
}

hero.addEventListener('pointerup', endDrag);
hero.addEventListener('pointercancel', endDrag);

/* ---- Graceful / Snappy mode selection ---- */
function setMode(modeName, persist) {
  if (modeName !== 'graceful' && modeName !== 'snappy') {
    return;
  }

  if (mode === modeName) {
    if (persist) {
      try {
        localStorage.setItem('heroMode', modeName);
      } catch (_) {}
    }

    return;
  }

  mode = modeName;
  snappyTarget = null;
  velocity = 0;
  motionVelocity = 0;
  stagger = 0;
  driftEase = 0;
  snappyHoldTime = SNAPPY.hold * 0.5;
  document.querySelectorAll('[data-mode]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.mode === modeName));
  });
  if (persist) {
    try {
      localStorage.setItem('heroMode', modeName);
    } catch (_) {}
  }
}

render(0);
requestAnimationFrame(frame);
