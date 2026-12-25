/*ENGINE*/
// Replace this array with your own content. `img` is optional (a URL or data: URI).
const ITEMS = Array.from({length: 70}, (_, i) => ({title: "Item " + (i + 1), sub: "Card " + (i + 1)}));

const RAD = Math.PI/180;
const RM = matchMedia("(prefers-reduced-motion:reduce)");
const DEF = {size:100, rows:11, ring:24, cs:88, cw:100, ch:100, gap:0, rad:14, rot:0, depth:0, lines:false, tilt:0, lean:0, persp:500, opac:100, fade:70, num:true,
spin:!RM.matches, speed:25, mode:"graceful", momentum:true, drag:100, resume:600,
body:true, eqOn:true, eqRows:1, slope:32, slopeDir:0, slopeTilt:10, spotOn:true, spot:50, spotW:20, upright:true, hl:false, blurOn:true, blur:4, shOn:false, sh:25, shBlur:8};
const P = Object.assign({}, DEF);
const GEO = ["size","rows","ring","cs","cw","ch","gap","persp","lines"];
let LEAN = 0, TILT = 0, STEP = 20;

const view = document.getElementById("view"), ball = document.getElementById("ball"), tilt = document.getElementById("tilt"), globe = document.getElementById("globe");
const capTitle = document.getElementById("ct"), capSub = document.getElementById("cs"), progEl = document.getElementById("prog"), capParent = capTitle ? capTitle.parentElement : null;
let tiles = [], R = 260, RR = 0, yaw = 0, pitch = 0, ty = null, tp = null, vy = 0, vp = 0, active = -1, qb = true, fxv = 1, fxd = 0, resumeAt = 0;
ball.classList.add("loading");
const spinBtn = document.getElementById("spin");
const syncSpin = () => { if (spinBtn) spinBtn.setAttribute("aria-pressed", P.spin); };
syncSpin();
RM.addEventListener("change", () => { if (RM.matches) { P.spin = false; syncSpin(); } const c = document.querySelector(".cap"); if (c) c.setAttribute("aria-live", P.spin ? "off" : "polite"); });
// theme: an explicit data-theme on <html> overrides the OS preference
const themeBtn = document.getElementById("theme");
const darkMq = matchMedia("(prefers-color-scheme:dark)");
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : darkMq.matches; };
const syncTheme = () => { if (themeBtn) themeBtn.setAttribute("aria-pressed", isDark()); };
const toggleTheme = () => { const next = isDark() ? "light" : "dark"; document.documentElement.dataset.theme = next; try { localStorage.setItem("caro-theme", next); } catch (_) {} syncTheme(); };
if (themeBtn) themeBtn.onclick = toggleTheme;
darkMq.addEventListener("change", syncTheme);
syncTheme();

// ---- Sphere geometry ----
// A card wider than ~20 degrees is cut into thin slices, each lying on the sphere, so it wraps the surface.
const MAXA = 20;
const slices = a => { let n = Math.max(1, Math.ceil(a / MAXA - 1e-6)); if (n % 2 === 0) n++; return Math.min(n, 31); };

function rpath(pts){ // pts: [x, y, cornerRadius]
const q = [];
pts.forEach(p => { if (!q.length || Math.hypot(p[0]-q[q.length-1][0], p[1]-q[q.length-1][1]) > .5) q.push(p); });
if (q.length > 2 && Math.hypot(q[0][0]-q[q.length-1][0], q[0][1]-q[q.length-1][1]) <= .5) q.pop();
const m = q.length; let d = "";
q.forEach((p, i) => {
const a = q[(i+m-1)%m], b = q[(i+1)%m];
const la = Math.hypot(a[0]-p[0], a[1]-p[1]), lb = Math.hypot(b[0]-p[0], b[1]-p[1]);
const ra = Math.min(p[2], la/2) / la, rb = Math.min(p[2], lb/2) / lb;
const s = [p[0]+(a[0]-p[0])*ra, p[1]+(a[1]-p[1])*ra], e = [p[0]+(b[0]-p[0])*rb, p[1]+(b[1]-p[1])*rb];
d += (i ? "L" : "M") + s[0].toFixed(1) + " " + s[1].toFixed(1) + "Q" + p[0].toFixed(1) + " " + p[1].toFixed(1) + " " + e[0].toFixed(1) + " " + e[1].toFixed(1);
});
return d + "Z";
}



// one flat patch tangent to the sphere at (lon, lat), spanning al x be radians; neighbouring patches meet exactly.
// Card patches get an inner .face (clipped to the rounded shape) so shadows/blur on the outer .tile are not cut off.
function patch(lon, lat, al, be, z, cls, face){
const phi = lat * RAD, tw = Math.tan(al / 2), h = 2 * R * Math.tan(be / 2);
const hw = y => Math.max(0, (R * Math.cos(phi) - y * Math.sin(phi)) * tw);
const ht = hw(h / 2), hb = hw(-h / 2), W = Math.max(2, 2 * Math.max(ht, hb));
const el = document.createElement("div"); el.className = cls;
el.style.cssText = `width:${W}px;height:${h}px;left:${-W/2}px;top:${-h/2}px;transform:rotateY(${lon}deg) rotateX(${lat}deg) translateZ(${z}px)`;
let f = null; if (face) { f = document.createElement("div"); f.className = "face"; el.appendChild(f); }
return {el, face: f, W, h, ht, hb};
}

function meas(){
const vw = view.clientWidth - parseFloat(getComputedStyle(view).paddingRight), vh = view.clientHeight;
const fit = Math.max(60, Math.min(vw * .46, vh * .46, 420)); // radius that fits the view at size 100
return fit * P.size / 100; // size is free to grow past the view: big values crop the sphere
}

// ---- Card generation ----
// the card is the cell: the sliders ask for a card size in degrees, and the grid reflows to the nearest whole count
function grid(){
const cs = P.cs / 100, w = (360 / P.ring) * (P.cw / 100) * cs, h = (180 / P.rows) * (P.ch / 100) * cs;
let rows = Math.max(2, Math.min(24, Math.round(180 / h)));
// equator-only view needs a row on the equator: an even count has none, so round to the nearest odd count
if (P.eqOn && rows % 2 === 0) rows = rows < 24 ? rows + 1 : rows - 1;
return {ring: Math.max(2, Math.min(48, Math.round(360 / w))), rows, w, h};
}
function build(){
globe.textContent = ""; tiles = [];
const fr = document.createDocumentFragment(), p = P.persp / 100, f = p / Math.sqrt(p * p - 1);
RR = meas(); R = RR / f;
ball.style.width = ball.style.height = 2 * RR + "px";
ball.style.perspective = R * p + "px";
// rows = latitude rings, always spanning pole to pole (-90..+90)
const slotGap = Math.min(.9, P.gap / 100); // share of the cell always kept empty (gap)
const free = 1 - slotGap; // share of the cell a card may fill
// the card is the cell: the card's angular size sets the grid pitch, so a bigger card means a bigger cell
// (fewer cards fit per ring / row) instead of a card pressed against a fixed cell edge. The grid reflows to
// the nearest whole count; once the count hits its max the card shrinks inside its cell instead.
const g = grid(), ring = g.ring, rows = g.rows;
const d0 = 360 / ring;
STEP = 180 / rows;
const gw = Math.min(free, g.w / d0), gh = Math.min(free, g.h / STEP);
let k = 0;
// order rings from the top down so Next/Previous travels ring by ring
for (let r = rows - 1; r >= 0; r--) {
const lat = (r - (rows - 1) / 2) * STEP, phi = lat * RAD, cp = Math.max(.04, Math.abs(Math.cos(phi)));
// the card fills its cell; the cell already grew with the card (see grid())
const cardW = cp * d0 * RAD * R * gw, cardH = STEP * RAD * R * gh;
const a = cardW / (cp * R * RAD), b = cardH / (R * RAD); // card size in degrees of longitude / latitude
const Sh = slices(a), Sv = slices(b), mh = (Sh - 1) / 2, mv = (Sv - 1) / 2;
const al = a * RAD / Sh, be = b * RAD / Sv;
const alf = d0 * RAD / Sh, bef = STEP * RAD / Sv; // gap-free cell, for the grid lines
const fs = Math.max(7, Math.min(cardW, cardH) * .2);

for (let c = 0; c < ring; c++) {
const lon = c * d0, it = ITEMS[k % ITEMS.length], sl = [], lns = []; // c*d0 puts a card exactly at 0 deg (dead centre)
const card = document.createElement("div"); card.className = "card";
for (let i = 0; i < Sh; i++) for (let j = 0; j < Sv; j++) {
const q = patch(lon + (i - mh) * a / Sh, lat + (j - mv) * b / Sv, al, be, R, "tile", true);
const top = j === Sv - 1, bot = j === 0, left = i === 0, right = i === Sh - 1;
if (it.img) {
q.face.style.backgroundImage = `url("${it.img}")`;
if (Sh > 1 || Sv > 1) {
q.face.style.backgroundSize = `${Sh * 100}% ${Sv * 100}%`;
q.face.style.backgroundPosition = `${Sh > 1 ? i * 100 / (Sh - 1) : 0}% ${Sv > 1 ? (Sv - 1 - j) * 100 / (Sv - 1) : 0}%`;
}
} else if (i === mh && j === mv) { q.face.style.fontSize = fs + "px"; if (fs < 10) q.face.classList.add("tiny"); q.face.innerHTML = `<span class="chip">${String(k + 1).padStart(2, "0")}</span><b>${k + 1}</b>${it.title ? `<span class="ttl" style="font-size:${Math.min(fs * .62, cardW / Sh * .2)}px">${it.title}</span>` : ""}`; }
q.el.dataset.i = k;
card.appendChild(q.el);
sl.push({el: q.el, face: q.face, W: q.W, h: q.h, ht: q.ht, hb: q.hb, cl: [top && left, top && right, bot && right, bot && left]});
// grid lines for this card: the centre column (vertical) and the centre row (horizontal), gap-free
if (P.lines && (i === mh || j === mv)) lns.push(patch(lon + (i - mh) * d0 / Sh, lat + (j - mv) * STEP / Sv, alf, bef, R - 1, "ln" + (j === mv ? " lh" : "") + (i === mh ? " lv" : "")).el);
}
fr.appendChild(card);
lns.forEach(e => fr.appendChild(e));
const latR = lat * RAD, lonR = lon * RAD;
tiles.push({card, sl, lns, lon, lat, cr: 0, sc: 1, ta: 0, dk: 0, bs: clamp(Math.min(cardW, cardH) / 72, .2, 1.4), hide: false, rl: new DOMMatrix(`rotateY(${lon}deg) rotateX(${lat}deg)`), up: new DOMPoint(0, -1, 0, 0).matrixTransform(new DOMMatrix(`rotateY(${lon}deg) rotateX(${lat}deg)`)), rb: Math.min(cardW, cardH), it, fx: Sh === 1 && Sv === 1, op: -1, fk: "",
d: [Math.cos(latR) * Math.sin(lonR), Math.sin(latR), Math.cos(latR) * Math.cos(lonR)]});
k++;
}
}
globe.appendChild(fr);
styleRad(); styleCards(); applyEq(); active = -1; progDrawn = -1; fxv++;
ball.classList.remove("loading");
}
// equator view: keep only the rows nearest latitude 0 (hidden cards cost nothing and are skipped by navigation)
function applyEq(){
const lats = [...new Set(tiles.map(t => t.lat))].sort((a, b) => Math.abs(a) - Math.abs(b) || b - a);
const keep = new Set(P.eqOn ? lats.filter(l => Math.abs(l) < P.eqRows * STEP - 1e-6) : lats); // a band centred on the equator, so even row counts keep the rows straddling it
tiles.forEach(t => { const h = !keep.has(t.lat); t.hide = h; t.card.style.display = h ? "none" : ""; t.lns.forEach(e => e.style.display = h ? "none" : ""); });
active = -1; progDrawn = -1; fxv++;
}
// corner radius: only clip-paths change, no rebuild
function styleRad(){
tiles.forEach(t => { const rad = P.rad / 100 * t.rb;
t.sl.forEach(s => { const cx = s.W / 2, c = s.cl;
s.face.style.clipPath = `path("${rpath([[cx - s.ht, 0, c[0] ? rad : 0], [cx + s.ht, 0, c[1] ? rad : 0], [cx + s.hb, s.h, c[2] ? rad : 0], [cx - s.hb, s.h, c[3] ? rad : 0]])}`; }); });
}
// card rotation (spin about its own normal) and depth (lift off the sphere): a per-card wrapper transform, no rebuild
function setXf(t){
const lift = R * P.depth / 100, r = P.rot + t.cr; // t.cr = extra turn that keeps the spotlight card upright
// t.sc / t.ta = size and lean from the size slope; both pivot on the card's own centre
t.card.style.transform = (lift || r || t.ta || t.sc !== 1) ? `rotateY(${t.lon}deg) rotateX(${t.lat}deg) translateZ(${lift}px) rotateZ(${r}deg) translateZ(${R}px) rotateX(${-t.ta}deg) scale3d(${t.sc},${t.sc},1) translateZ(${-R}px) rotateX(${-t.lat}deg) rotateY(${-t.lon}deg)` : "";
}
function styleCards(){ tiles.forEach(setXf); }
function apply(){
LEAN = P.lean * RAD; TILT = P.tilt * RAD;
tilt.style.transform = `rotateX(${-P.tilt}deg) rotateZ(${P.lean}deg)`;
globe.classList.toggle("hide-num", !P.num);
ball.classList.toggle("no-body", !P.body); // the sphere body behind the cards
// the clip circle grows to contain lifted (depth) and enlarged (slope) cards whole, plus a margin for flat card corners
const p = P.persp / 100, grow = P.depth / 100 + P.slope / 100 * .8 + .06, L = Math.min(grow, p * .97 - 1);
ball.style.clipPath = grow > 0 ? `circle(${50 * (1 + L) * Math.sqrt(p * p - 1) / Math.sqrt(p * p - (1 + L) * (1 + L))}%)` : "";
}

// screen angle (radians) of a tile''s local "up" vector after the tile rotation and the upri// ---- Focus maths ----
let progF = 0, progDrawn = -1; // progress bar fraction, written once per frame (no CSS transition)
let UP = new DOMPoint(0, -1, 0, 0); // scratch: tile up-direction reprojected each frame (no per-tile allocation)
let PX = 0, PU = 0; // screen position of the last projected card: right (x) and up (u), -1..1
function proj(d, c){ // globe-frame direction -> view-space z (toward viewer); c = cached trig
const [x, u, f] = d;
const f1 = -x * c.sy + f * c.cy, x1 = x * c.cy + f * c.sy;
const u2 = u * c.cp + f1 * c.sp, f2 = f1 * c.cp - u * c.sp;
const u3 = -x1 * c.sl + u2 * c.cl;
PX = x1 * c.cl + u2 * c.sl; PU = u3 * c.ct - f2 * c.st;
return u3 * c.st + f2 * c.ct;
}
const norm = a => Math.atan2(Math.sin(a), Math.cos(a));
function focus(i){
const d = tiles[i].d;
const g = [-Math.sin(TILT) * Math.sin(LEAN), Math.sin(TILT) * Math.cos(LEAN), Math.cos(TILT)];
const A = Math.hypot(d[0], d[2]), al = Math.atan2(d[2], d[0]);
const c = Math.acos(Math.max(-1, Math.min(1, g[0] / A)));
const c1 = al + c, c2 = al - c;
const y = Math.abs(norm(c1 - yaw)) < Math.abs(norm(c2 - yaw)) ? c1 : c2;
const f1 = -d[0] * Math.sin(y) + d[2] * Math.cos(y);
ty = yaw + norm(y - yaw);
tp = norm(Math.atan2(g[1], g[2]) - Math.atan2(d[1], f1));
vy = clamp(vy, -3, 3); vp = clamp(vp, -3, 3);
}
const step = s => { const n = tiles.length; let i = active < 0 ? 0 : active, g = n; do { i = (i + s + n) % n; } while (tiles[i].hide && --g > 0); focus(i); };
const firstTile = () => { const i = tiles.findIndex(t => !t.hide); if (i >= 0) focus(i); };
const lastTile = () => { for (let i = tiles.length - 1; i >= 0; i--) if (!tiles[i].hide) { focus(i); return; } };
const nextBtn = document.getElementById("next"), prevBtn = document.getElementById("prev");
if (nextBtn) nextBtn.onclick = () => step(1);
if (prevBtn) prevBtn.onclick = () => step(-1);
const toggleSpin = () => { P.spin = !P.spin; syncSpin(); window.onCfg && window.onCfg(); };
if (spinBtn) spinBtn.onclick = toggleSpin;
addEventListener("keydown", e => {
if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
if (e.key === "ArrowRight") step(1);
else if (e.key === "ArrowLeft") step(-1);
else if (e.key === "Home") { e.preventDefault(); firstTile(); }
else if (e.key === "End") { e.preventDefault(); lastTile(); }
else if (e.key === " " && (e.target === document.body || e.target === view)) { e.preventDefault(); toggleSpin(); }
else if ((e.key === "d" || e.key === "D") && (e.target === document.body || e.target === view)) { e.preventDefault(); toggleTheme(); window.toast && window.toast(isDark() ? "Dark mode on" : "Light mode on"); }
else if (e.key === "?" && e.shiftKey) { e.preventDefault(); window.toast && window.toast("\u2190 \u2192 navigate \u00b7 Space toggle auto-rotate \u00b7 D theme \u00b7 Home/End first/last"); }
});

// ---- Pointer interaction (mouse + touch; listeners bound once) ----
let down = null, moved = false, lastMove = 0;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
view.addEventListener("pointerdown", e => {
if (down || (e.pointerType === "mouse" && e.button !== 0)) return;
down = {id: e.pointerId, x: e.clientX, y: e.clientY, t: e.target}; moved = false; lastMove = e.timeStamp; ty = tp = null; vy = vp = 0;
try { view.setPointerCapture(e.pointerId); } catch (_) {}
});
addEventListener("pointermove", e => {
if (!down || e.pointerId !== down.id) return;
const dx = e.clientX - down.x, dy = e.clientY - down.y;
if (!moved && Math.hypot(dx, dy) < 6) return;
moved = true; view.classList.add("drag");
const k = P.drag / 100, dyaw = dx / R * 1.1 * k, dp = -dy / R * .8 * k, dt = Math.max(.004, (e.timeStamp - lastMove) / 1000);
yaw += dyaw; pitch = clamp(pitch + dp, -1.2, 1.2); lastMove = e.timeStamp;
vy = vy * .5 + dyaw / dt * .5; vp = vp * .5 + dp / dt * .5; // release velocity for momentum
down.x = e.clientX; down.y = e.clientY;
});
function release(e, cancel){
if (!down || e.pointerId !== down.id) return;
if (!moved && !cancel) { const t = down.t.closest && down.t.closest(".tile"); if (t) focus(+t.dataset.i); }
if (moved) {
if (!P.momentum || RM.matches || cancel || e.timeStamp - lastMove > 90) vy = vp = 0;
else { vy = clamp(vy, -10, 10); vp = clamp(vp, -6, 6); }
resumeAt = performance.now() + P.resume; // auto-rotation resumes after the delay
}
down = null; moved = false; view.classList.remove("drag");
}
addEventListener("pointerup", e => release(e, false));
addEventListener("pointercancel", e => release(e, true));

// ---- Animation + visual effects (one requestAnimationFrame loop) ----
let last = performance.now(), idleSkip = false;
function frame(now){
const dt = Math.min(.05, Math.max(0, (now - last) / 1000)); last = now;
if (qb) { qb = false; build(); idleSkip = false; }
const sn = P.mode === "snappy", rm = RM.matches;
const settle = ty === null && Math.abs(vy) < 1e-4 && Math.abs(vp) < 1e-4 && !(down && moved) && (!P.spin || now < resumeAt) && fxd === fxv;
if (settle && idleSkip) { requestAnimationFrame(frame); return; } // nothing moving: skip transforms and the effects pass
idleSkip = settle;
if (ty !== null) { // focusing a card
if (sn || rm) { const k = 1 - Math.exp(-(rm ? 40 : 28) * dt); yaw += (ty - yaw) * k; pitch += (tp - pitch) * k; vy = vp = 0; } // Snappy: fast, no overshoot
else { const w = 3.6; // Graceful: critically damped spring, eases in and out
vy += (w * w * (ty - yaw) - 2 * w * vy) * dt; yaw += vy * dt; vp += (w * w * (tp - pitch) - 2 * w * vp) * dt; pitch += vp * dt; }
if (Math.abs(ty - yaw) < .002 && Math.abs(tp - pitch) < .002 && Math.abs(vy) < .02 && Math.abs(vp) < .02) { yaw = ty; pitch = tp; ty = tp = null; vy = vp = 0; }
} else if (!(down && moved)) { // auto-rotate / momentum: velocity eases toward the target speed
const tgt = P.spin && !down && now >= resumeAt ? P.speed * .006 : 0, k = 1 - Math.exp(-dt / (rm ? .05 : sn ? .08 : .35));
vy += (tgt - vy) * k; vp -= vp * k; yaw += vy * dt; pitch = clamp(pitch + vp * dt, -1.2, 1.2);
if (Math.abs(vy) < 1e-4) vy = 0; if (Math.abs(vp) < 1e-4) vp = 0;
}
if (Math.abs(yaw) > 6.2832) { const m = Math.round(yaw / 6.2832) * 6.2832; yaw -= m; if (ty !== null) ty -= m; } // endless loop, no jump
if (!settle || fxd !== fxv) { globe.style.transform = `rotateX(${pitch}rad) rotateY(${yaw}rad)`; effects(); }
requestAnimationFrame(frame);
}
let zs = new Float32Array(0), pxs = new Float32Array(0), pus = new Float32Array(0); // per-card depth and screen position, filled once per frame
function effects(){
const force = fxd !== fxv; fxd = fxv;
const c = {cy: Math.cos(yaw), sy: Math.sin(yaw), cp: Math.cos(pitch), sp: Math.sin(pitch), cl: Math.cos(LEAN), sl: Math.sin(LEAN), ct: Math.cos(TILT), st: Math.sin(TILT)};
const spot = P.spotOn ? P.spot / 100 : 0, cw = Math.cos(P.spotW * RAD), sd = P.slopeDir * RAD, Mv = P.upright ? new DOMMatrix(`rotateX(${-P.tilt}deg) rotateZ(${P.lean}deg) rotateX(${pitch}rad) rotateY(${yaw}rad)`) : null, fade = P.fade / 100, sh = P.shOn ? `drop-shadow(0 ${(P.shBlur / 3).toFixed(1)}px ${P.shBlur}px rgba(12,8,32,${(P.sh / 125).toFixed(3)}))` : "";
if (zs.length < tiles.length) { zs = new Float32Array(tiles.length); pxs = new Float32Array(tiles.length); pus = new Float32Array(tiles.length); }
// pass 1: depth of every card. A discrete card centre can only reach zmax (< 1), so the spotlight is
// graded against zmax instead of the continuous-sphere value 1 — the facing card is always lit = 1.
let best = -2, bi = 0, zmax = -2;
for (let i = 0; i < tiles.length; i++) { const t = tiles[i]; if (t.hide) continue; const z = zs[i] = proj(t.d, c); pxs[i] = PX; pus[i] = PU; if (z > zmax) zmax = z; }
const base = Math.min(cw, zmax - 1e-6), range = Math.max(1e-6, zmax - base);
for (let i = 0; i < tiles.length; i++) {
const t = tiles[i]; if (t.hide) continue; const z = zs[i];
const k = clamp((z - base) / range, 0, 1), lit = k * k * (3 - 2 * k); // 1 on the card facing the viewer, 0 outside the spotlight
let op = clamp(1 - fade * (1 - z), 0, 1);
if (spot) op *= 1 - spot * .85 * (1 - lit); // spotlight dims everything but the facing card
let cr = 0; // upright: measure how far the card's 'up' is turned on screen, and cancel it
if (Mv && lit > .01) { const u = t.up; UP.x = Mv.m11 * u.x + Mv.m21 * u.y + Mv.m31 * u.z + Mv.m41 * u.w; UP.y = Mv.m12 * u.x + Mv.m22 * u.y + Mv.m32 * u.z + Mv.m42 * u.w; cr = -lit * (Math.atan2(UP.x, -UP.y) / RAD + P.rot); }
let sc = 1, ta = 0; // size slope: bigger and leaning toward the viewer at one end of the screen
if (z > -.3 && (P.slope || P.slopeTilt)) { const cm = pus[i] * Math.cos(sd) + pxs[i] * Math.sin(sd); sc = Math.max(.04, 1 + P.slope / 100 * .8 * cm); ta = P.slopeTilt * cm; }
if (t.cr !== cr || t.sc !== sc || t.ta !== ta) { t.cr = cr; t.sc = sc; t.ta = ta; setXf(t); }
op = Math.round(op * P.opac) / 100;
if (force || t.op !== op) { t.op = op; t.sl.forEach(s => s.el.style.opacity = op); t.lns.forEach(e => e.style.opacity = op); }
// will-change only for the tiles near the viewer: compositor layers are expensive when handed to all 288
const wc = z > .35;
if (force || t.wc !== wc) { t.wc = wc; t.card.style.willChange = wc ? "transform" : ""; }
// depth layering: far cards lose saturation and brightness, so the sphere reads round instead of flat
const dk = Math.round((1 - clamp(z, 0, 1)) * 100) / 100;
if (force || t.dk !== dk) { t.dk = dk;
t.sl.forEach((s, si) => { if (si > 0 && !t.fx) return; s.el.style.setProperty("--dk", dk > .02 ? dk.toFixed(2) : "0"); }); }
if (t.fx) { // shadow / depth blur / glow (single-panel cards only: no seams)
const vis = z > -.25, b = P.blurOn && vis ? Math.round(P.blur * t.bs * (1 - lit) * 2) / 2 : 0, g = P.hl && spot && lit > .02 ? Math.round(spot * 16 * lit * lit) : 0;
const key = vis + "|" + b + "|" + g + "|" + dk;
if (force || key !== t.fk) { t.fk = key;
t.sl[0].el.style.filter = vis ? [sh, g ? `drop-shadow(0 0 ${g}px var(--accent))` : "", b ? `blur(${b}px)` : "", `saturate(${(1 - t.dk * .55).toFixed(2)}) brightness(${(1 - t.dk * .18).toFixed(2)})`].filter(Boolean).join(" ") : "none"; }
}
if (z > best) { best = z; bi = i; }
}
if (bi !== active || force) {
if (tiles[active]) tiles[active].sl.forEach(s => s.el.classList.remove("on"));
active = bi; if (P.hl) tiles[bi].sl.forEach(s => s.el.classList.add("on")); // accent colour is optional
if (capTitle) capTitle.textContent = tiles[bi].it.title;
const seen = tiles.slice(0, bi + 1).filter(x => !x.hide).length, tot = tiles.filter(x => !x.hide).length;
if (capSub) capSub.textContent = (tiles[bi].it.sub || "") + " · " + seen + " of " + tot;
progF = tot ? seen / tot : 0;
if (progEl) progEl.setAttribute("aria-valuenow", Math.round(progF * 100));
// announce only while the user is driving the carousel: auto-spin must not flood screen readers
const live = ty !== null || !!down || !P.spin;
if (capParent && capParent.getAttribute("aria-live") !== (live ? "polite" : "off")) capParent.setAttribute("aria-live", live ? "polite" : "off");
}
// progress bar tracks the card motion every frame (no CSS transition, so it never lags behind)
if (progEl && Math.abs(progF - progDrawn) > .0005) { progDrawn = progF; progEl.style.transform = "scaleX(" + progF.toFixed(3) + ")"; }
}

// change one setting: cheap style updates where possible, a coalesced rebuild only for geometry
function setOpt(k, v){
P[k] = v;
if (GEO.includes(k)) qb = true;
else if (k === "rad") styleRad();
else if (k === "rot") styleCards();
else if (k === "depth") { styleCards(); apply(); }
else if (k === "eqOn") qb = true; // the grid row count changes with it
else if (k === "eqRows") applyEq();
else if (k === "body") apply();
else if (k === "tilt" || k === "lean" || k === "num" || k === "slope" || k === "persp") apply();
fxv++;
}
new ResizeObserver(() => requestAnimationFrame(() => { if (Math.abs(meas() - RR) > .5) qb = true; })).observe(view);
apply(); requestAnimationFrame(frame);
/*END-ENGINE*/

// ================= Controls UI, preview and code export (not part of the exported code) =================
// ---- Editor-only UI: toast + the controls drawer (mobile) ----
const toastEl = document.getElementById("toast");
let toastTimer = 0;
const toast = window.toast = msg => { toastEl.textContent = msg; toastEl.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200); };
const panel = document.getElementById("panel"), panelToggle = document.getElementById("panel-toggle"), panelClose = document.getElementById("panel-close"), panelBackdrop = document.getElementById("panel-backdrop");
const isDrawer = () => innerWidth < 900;
const syncPanel = () => {
panelToggle.setAttribute("aria-expanded", panel.open);
panelBackdrop.classList.toggle("show", panel.open);
if (isDrawer()) document.getElementById("stage").inert = panel.open; else document.getElementById("stage").inert = false;
};
const closePanel = () => { if (panel.open) panel.open = false; syncPanel(); };
panelToggle.onclick = () => { panel.open = !panel.open; syncPanel(); if (panel.open && isDrawer()) panelClose.focus(); };
panelClose.onclick = closePanel;
panelBackdrop.onclick = closePanel;
addEventListener("keydown", e => { if (e.key === "Escape" && panel.open && isDrawer()) { closePanel(); panelToggle.focus(); } });
panel.addEventListener("toggle", syncPanel);
syncPanel();

const SECS = [
["Sphere and Card Settings", 1, [
["size","Sphere size",40,300,1,"%"], ["ring","Cards on longitude (per ring)",3,48,1,""], ["rows","Cards on latitude (rows)",2,24,1,""], ["eqOn","Only the equator cards (removes the rest)"], ["eqRows","Rows kept around the equator",1,6,1,""],
["cw","Card width",20,120,1,"%"], ["ch","Card height",20,120,1,"%"], ["cs","Card size (the grid cell grows with the card)",10,200,1,"%"], ["gap","Gap between cards (share of cell)",0,60,1,"%"],
["rad","Corner radius",0,50,1,"%"], ["rot","Card rotation",-90,90,1,"°"], ["depth","Card depth (lift off the sphere)",0,30,1,"%"],
["persp","3D perspective (lower = stronger)",150,1000,10,"%"], ["opac","Card opacity",5,100,1,"%"],
["tilt","Pole tilt toward you",-60,70,1,"°"], ["lean","Lean sideways",-45,45,1,"°"], ["body","Show sphere body (skeleton)"], ["lines","Show grid lines"], ["num","Show numbers"]]],
["Animation", 0, [["spin","Auto-rotate (endless loop)"], ["speed","Rotation speed",0,150,1,""], ["mode","Animation mode",[["graceful","Graceful"],["snappy","Snappy"]]]]],
["Interaction", 0, [["momentum","Momentum after drag release"], ["drag","Drag sensitivity",20,250,1,"%"], ["resume","Resume rotation after drag",0,3000,100,"ms"]]],
["Visual Effects", 0, [["fade","Fade toward the edges",0,100,1,"%"], ["slope","Size slope (big at one end)",0,300,1,"%"], ["slopeDir","Slope direction (0° = top)",0,360,5,"°"], ["slopeTilt","Slope tilt",0,45,1,"°"], ["spotOn","Spotlight on the facing card"], ["spot","Dim the other cards",0,100,1,"%"], ["spotW","Spotlight size (sharp area)",8,60,1,"°"], ["upright","Keep the spotlight card upright"], ["hl","Accent-colour highlight on the card"],
["blurOn","Blur every card outside the spotlight"], ["blur","Blur amount",0,12,.5,"px"], ["shOn","Card shadows"], ["sh","Shadow intensity",0,100,1,"%"], ["shBlur","Shadow blur",0,30,1,"px"]]]
];

const DEP = {eqRows:"eqOn", spot:"spotOn", blur:"blurOn", sh:"shOn", shBlur:"shOn"};
const DEF_KEYS = new Set(Object.keys(DEF));
const ctl = document.getElementById("ctl"), syncs = [];
function sec(title, open, id){ const d = document.createElement("details"); d.className = "sec"; d.open = !!open; if (id) d.id = id; d.innerHTML = `<summary><span class="sec-t">${title}</span></summary><div></div>`; ctl.appendChild(d); return d; }
function onCfg(){ syncs.forEach(s => s()); scheduleCode(); }
window.onCfg = onCfg;
syncs.push(syncSpin, syncTheme);
const ICONS = {
eqOn:"<path d='M2 8h12M8 3v10' stroke='currentColor' stroke-width='1.6' stroke-linecap='round'/>",
spin:"<path d='M8 2a6 6 0 110 12' stroke='currentColor' stroke-width='1.6' stroke-linecap='round' fill='none'/><path d='M8 5l3 3-3 3' stroke='currentColor' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/>",
momentum:"<circle cx='8' cy='8' r='5' stroke='currentColor' stroke-width='1.6' fill='none'/><path d='M8 5v3l2 2' stroke='currentColor' stroke-width='1.6' stroke-linecap='round'/>",
body:"<circle cx='8' cy='8' r='6' stroke='currentColor' stroke-width='1.6' fill='none'/>",
lines:"<path d='M2 5h12M2 8h12M2 11h12M5 2v12M8 2v12M11 2v12' stroke='currentColor' stroke-width='1' opacity='.7'/>",
num:"<text x='4' y='11' font-size='9' font-weight='600' fill='currentColor'>#</text>",
upright:"<path d='M8 2v12M4 6l4-4 4 4' stroke='currentColor' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/>",
hl:"<circle cx='8' cy='8' r='4' stroke='currentColor' stroke-width='1.6' fill='none'/><circle cx='8' cy='8' r='1.5' fill='currentColor'/>",
spotOn:"<circle cx='8' cy='8' r='3' fill='currentColor' opacity='.4'/><circle cx='8' cy='8' r='5' stroke='currentColor' stroke-width='1.4' fill='none' opacity='.7'/>",
blurOn:"<circle cx='8' cy='8' r='4' stroke='currentColor' stroke-width='1.6' fill='none' opacity='.5'/><circle cx='8' cy='8' r='5.5' stroke='currentColor' stroke-width='1' fill='none' opacity='.3'/>",
shOn:"<ellipse cx='8' cy='11' rx='5' ry='2' fill='currentColor' opacity='.35'/><circle cx='8' cy='7' r='4' stroke='currentColor' stroke-width='1.6' fill='none'/>"
};
const changedKeys = new Set(), keySec = new Map();
function markChanged(k){ if (!DEF_KEYS.has(k) || DEF[k] !== P[k]) changedKeys.add(k); else changedKeys.delete(k); }
SECS.forEach(([title, open, items]) => {
const sd = sec(title, open), body = sd.lastChild;
items.forEach(([k, label, mn, mx, st, u]) => {
keySec.set(k, sd);
const icon = ICONS[k];
const w = document.createElement(mx === undefined ? "div" : "label");
markChanged(k);
if (Array.isArray(mn)) {
w.innerHTML = `<span class="ctl-label">${icon ? `<svg class="ctl-icon" width="14" height="14" viewBox="0 0 16 16" fill="none">${ICONS[k]}</svg>` : ""}<span class="ctl-text">${label}</span></span><div class="seg" role="radiogroup" aria-label="${label}">${mn.map(([v, t]) => `<button role="radio" data-v="${v}">${t}</button>`).join("")}</div>`;
w.querySelectorAll("button").forEach(b => b.onclick = () => { setOpt(k, b.dataset.v); markChanged(k); onCfg(); });
syncs.push(() => { markChanged(k); w.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", P[k] === b.dataset.v)); });
} else if (mx === undefined) {
w.className = "tg";
w.innerHTML = `<span class="ctl-label">${icon ? `<svg class="ctl-icon" width="14" height="14" viewBox="0 0 16 16" fill="none">${ICONS[k]}</svg>` : ""}<span class="ctl-text">${label}</span></span><button class="sw" role="switch" aria-checked="false" aria-label="${label}"></button>`;
const i = w.lastChild;
i.onclick = () => { setOpt(k, !P[k]); markChanged(k); onCfg(); };
syncs.push(() => { markChanged(k); i.setAttribute("aria-checked", P[k]); w.classList.toggle("changed", changedKeys.has(k)); });
} else {
w.innerHTML = `<span class="ctl-label">${icon ? `<svg class="ctl-icon" width="14" height="14" viewBox="0 0 16 16" fill="none">${ICONS[k]}</svg>` : ""}<span class="ctl-text">${label}</span></span><output></output><input type="range" min="${mn}" max="${mx}" step="${st}" aria-label="${label}">`;
const i = w.lastChild, o = w.querySelector("output");
i.oninput = () => { setOpt(k, +i.value); markChanged(k); onCfg(); };
syncs.push(() => { markChanged(k); i.value = P[k]; o.textContent = P[k] + (u || ""); w.classList.toggle("changed", changedKeys.has(k)); i.style.setProperty("--p", ((P[k] - mn) / (mx - mn) * 100).toFixed(1) + "%"); });
}
if (DEP[k]) syncs.push(() => { const on = P[DEP[k]]; w.classList.toggle("off", !on); w.querySelectorAll("input,button").forEach(x => x.disabled = !on); });
body.appendChild(w);
});
});
const tot = document.createElement("p"); tot.id = "total"; tot.className = "ctl-total";
ctl.querySelector(".sec>div").appendChild(tot);
syncs.push(() => { const g = grid(), st = 180 / g.rows, r = P.eqOn ? [...Array(g.rows).keys()].filter(i => Math.abs((i - (g.rows - 1) / 2) * st) < P.eqRows * st - 1e-6).length : g.rows, n = r * g.ring;
tot.innerHTML = `<span class="tot-row"><span class="tot-count"><b>${n}</b> cards</span><span class="tot-grid">${r} × ${g.ring} grid</span></span>` + (P.eqOn ? `<span class="tot-note tot-scope">Equator only</span>` : "") + (g.rows * 2 !== g.ring ? `<span class="tot-note">Keep rows at half the column count for square cards</span>` : ""); });

// ---- Preview management (does not touch the card configuration P) ----
const stage = document.getElementById("stage"), device = document.getElementById("device");
const PV = {mode: innerWidth < 900 ? "mobile" : "desktop"};
function fit(){
const pad = innerWidth >= 900 && panel.open ? panel.offsetWidth + 24 : 0;
stage.style.paddingRight = 12 + pad + "px";
const cs = getComputedStyle(stage), aw = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), ah = stage.clientHeight - 24;
const m = PV.mode === "mobile", bare = m && innerWidth <= 600, ratio = m ? 9 / 19.5 : 16 / 10;
const w = bare ? aw : Math.min(m ? 390 : 1280, aw, ah * ratio), h = bare ? ah : w / ratio;
device.style.width = Math.floor(w) + "px"; device.style.height = Math.floor(h) + "px";
device.className = "device " + PV.mode + (bare ? " bare" : "");
}
const pv = sec("Preview Settings", 0).lastChild;
pv.innerHTML = `<div class="seg" role="radiogroup" aria-label="Preview mode"><button role="radio" data-m="desktop">Desktop</button><button role="radio" data-m="mobile">Mobile</button></div><p>Changes only the viewport the sphere is shown in. Your card settings are untouched.</p>`;
const syncPv = () => pv.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", PV.mode === b.dataset.m));
pv.querySelectorAll("button").forEach(b => b.onclick = () => { PV.mode = b.dataset.m; syncPv(); fit(); });
syncPv();
let fitRaf = 0; const fitSoon = () => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fit); }; // deferred so resizing never re-enters the observer
new ResizeObserver(fitSoon).observe(stage); new ResizeObserver(fitSoon).observe(panel);
panel.addEventListener("toggle", fitSoon); addEventListener("resize", fitSoon);

// ---- Code generator: the exported code is cut from this page's own source, with the current settings injected ----
let SRC = "", CSS = "";
// caro.css and caro.js live in the same folder: read them on demand for the exporter
async function loadSrc(){
if (SRC && CSS) return true;
try {
const [c, j] = await Promise.all([fetch("caro.css").then(r => { if (!r.ok) throw 0; return r.text(); }), fetch("caro.js").then(r => { if (!r.ok) throw 0; return r.text(); })]);
CSS = c; SRC = j; return true;
} catch (_) {
try { CSS = [...document.styleSheets[0].cssRules].map(r => r.cssText).join("\n"); } catch (_) {}
return false;
}
}
const cut = (s, a, b) => s.slice(s.indexOf(a) + a.length, s.indexOf(b)).trim();
const bodyHTML = () => `<div class="view" id="view" role="region" aria-roledescription="carousel" aria-label="3D sphere carousel. Drag or use the arrow keys to browse items." tabindex="0"><div class="ball" id="ball"><div class="tilt" id="tilt"><div class="globe" id="globe"></div></div></div></div>`;
const head = extra => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Sphere carousel</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600&display=swap">
${extra}
</head>`;
const genCSS = () => `/* ${grid().rows * grid().ring} cards (${grid().rows} rows x ${grid().ring} columns) · tilt ${P.tilt}° · lean ${P.lean}° · perspective ${P.persp}% */\n` + cut(CSS, "/*CSS-START*/", "/*CSS-END*/") + `\n.tilt{transform:rotateX(${-P.tilt}deg) rotateZ(${P.lean}deg)}\n`;
const genJS = () => "/* Generated from the current settings. Edit ITEMS to use your own content. */\n" +
cut(SRC, "/*ENGINE*/", "/*END-ENGINE*/").replace("const P = Object.assign({}, DEF);", "const P = " + JSON.stringify(P, null, 1).replace(/\n\s*/g, " ") + ";") + "\n";
const genHTML = () => head(`<link rel="stylesheet" href="caro.css">`) + `\n<body>\n${bodyHTML()}\n<script src="caro.js"><\/script>\n</body>\n</html>\n`;
const genAll = () => head(`<style>\n${genCSS()}</style>`) + `\n<body>\n${bodyHTML()}\n<script>\n${genJS()}<\/script>\n</body>\n</html>\n`;
const GEN = {html: genHTML, css: genCSS, js: genJS};
const cd = sec("Code Export", 0, "sec-code").lastChild;
cd.innerHTML = `
<div class="export-header">
<span class="export-meta" id="exp-meta"></span>
<button id="dl-all" title="Download as a single standalone .html file"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 1v9M3 7l4 4 4-4M1 12h12"/></svg>Download</button>
</div>
<div class="seg export-tabs" role="tablist" aria-label="Code tabs">
<button role="tab" data-t="html" aria-controls="exp-pre">HTML</button>
<button role="tab" data-t="css" aria-controls="exp-pre">CSS</button>
<button role="tab" data-t="js" aria-controls="exp-pre">JS</button>
</div>
<pre class="code" id="exp-pre" tabindex="0" role="tabpanel" aria-live="polite"></pre>
<div class="export-actions">
<button id="cp1" class="primary"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="9" height="9" rx="1.5"/><path d="M10 4V2.5A1.5 1.5 0 008.5 1H2.5A1.5 1.5 0 001 2.5v6A1.5 1.5 0 002.5 10H4"/></svg><span id="cp1-label">Copy</span></button>
<button id="cpall" class="ghost">Copy all in one</button>
</div>
<p class="export-note">The HTML tab links <code>caro.css</code> and <code>caro.js</code>. Download produces a single self-contained <code>.html</code> file.</p>`;
let tab = "html", timer = 0;
const pre = cd.querySelector("#exp-pre"), codeSec = document.getElementById("sec-code");
const metaEl = cd.querySelector("#exp-meta");
async function renderCode(){
cd.querySelectorAll("[role=tab]").forEach(b => { const on = b.dataset.t === tab; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
cd.querySelector("#cp1-label").textContent = "Copy " + ({html: "HTML", css: "CSS", js: "JS"})[tab];
metaEl.textContent = grid().rows * grid().ring + " cards · " + grid().rows + "×" + grid().ring + " grid";
const src = await loadSrc();
pre.textContent = src ? GEN[tab]() : "";
if (!src) pre.textContent = "// The exporter reads caro.css and caro.js from this folder.\n// Run a local server (e.g. npx serve .) and reopen this page,\n// or open caro.css / caro.js here directly.";
}
function scheduleCode(){ if (!codeSec.open) return; clearTimeout(timer); timer = setTimeout(renderCode, 150); }
cd.querySelectorAll("[role=tab]").forEach(b => b.onclick = () => { tab = b.dataset.t; renderCode(); });
codeSec.addEventListener("toggle", () => codeSec.open && renderCode());
async function copy(text, btn){
try { await navigator.clipboard.writeText(text); } catch (_) { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
toast("Copied to clipboard");
}
document.getElementById("cp1").onclick = async () => { if (!(await loadSrc())) return toast("Serve over http(s) to enable copy"); copy(GEN[tab]()); };
document.getElementById("cpall").onclick = async () => { if (!(await loadSrc())) return toast("Serve over http(s) to enable copy"); copy(genAll()); };
document.getElementById("dl-all").onclick = async () => {
if (!(await loadSrc())) return toast("Serve over http(s) to enable download");
const blob = new Blob([genAll()], {type: "text/html"});
const url = URL.createObjectURL(blob), a = Object.assign(document.createElement("a"), {href: url, download: "sphere-carousel.html"});
document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
toast("Downloaded sphere-carousel.html");
};

// change ledger: a count pill on each section with edited settings, and a running total on the reset button
const resetBtn = document.getElementById("reset"), resetLbl = document.getElementById("reset-label");
function refreshChangedUI(){
const counts = new Map();
changedKeys.forEach(k => { const s = keySec.get(k); if (s) counts.set(s, (counts.get(s) || 0) + 1); });
ctl.querySelectorAll(".sec").forEach(s => s.classList.toggle("has-change", (counts.get(s) || 0) > 0));
const n = changedKeys.size;
resetLbl.textContent = n ? "Reset " + n + (n === 1 ? " change" : " changes") : "No changes from defaults";
resetBtn.disabled = !n;
}
resetBtn.onclick = () => { Object.assign(P, DEF); changedKeys.clear(); qb = true; apply(); fxv++; syncSpin(); onCfg(); refreshChangedUI(); toast("Settings reset to defaults"); };
const secObserver = new MutationObserver(refreshChangedUI);
ctl.querySelectorAll(".sec").forEach(s => secObserver.observe(s, {subtree: true, attributes: true, attributeFilter: ["aria-checked", "class"]}));
refreshChangedUI();
// sync the caption's live-region state with spin: only announce when auto-spin is off or user-driven
const liveSync = () => { if (capParent) capParent.setAttribute("aria-live", P.spin ? "off" : "polite"); };
syncs.push(liveSync);
// first-run hint: fades on first interaction (or after a few seconds)
const hintEl = document.getElementById("hint");
if (hintEl && !RM.matches) {
hintEl.classList.add("show");
const hideHint = () => { hintEl.classList.remove("show"); view.removeEventListener("pointerdown", hideHint); view.removeEventListener("keydown", hideHint); clearTimeout(hintTimer); };
const hintTimer = setTimeout(hideHint, 5000);
view.addEventListener("pointerdown", hideHint); view.addEventListener("keydown", hideHint);
}
if (innerWidth < 900) panel.open = false;
syncs.forEach(s => s()); fit();
