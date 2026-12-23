// 2D 턴테이블과 카세트 데크. 턴테이블은 바로 위에서, 카세트는 정면에서 본 그림이라 원근은 없지만 나뭇결, 결을 낸 쇠, 홈에 갈라지는 빛, 그림자까지 그린다.
// 치수와 단추 자리는 3D와 같은 표(deck-layout.js)에서 온다. 누르고 끄는 방법도 3D와 같다.
import { clamp, lerp, TAU, mix } from './flat.js';
import { loadArt, drawType } from './cover.js';
import { fmtTime } from './util.js';
import { paintWood, paintRecordLabel, paintTapeLabel } from './world-decks.js';
import { TT, CS, angOf, radOf, faderZ, faderRate, onFader } from './deck-layout.js';

const COND = '"SP Cond","SP Plex KR",sans-serif', coarse = () => matchMedia('(pointer: coarse)').matches;
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const stops = (q, l) => { l.forEach(([p, c]) => q.addColorStop(p, c)); return q; };
const lin = (g, x0, y0, x1, y1, l) => stops(g.createLinearGradient(x0, y0, x1, y1), l), rad = (g, x, y, r0, r1, l) => stops(g.createRadialGradient(x, y, r0, x, y, r1), l);
const con = (g, a, x, y, l) => (g.createConicGradient ? stops(g.createConicGradient(a, x, y), l) : l[0][1]);
const disc = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const rr = (g, x, y, w, h, r, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const shade = (g, d, c, blur, x, y) => { g.shadowColor = c; g.shadowBlur = blur * d; g.shadowOffsetX = x * d; g.shadowOffsetY = y * d; };
const noShade = (g) => { g.shadowColor = 'transparent'; g.shadowBlur = g.shadowOffsetX = g.shadowOffsetY = 0; };
/** 돌려 깎은 쇠: 가운데를 중심으로 밝고 어두운 갈래 */
const spun = (g, x, y, r, a, lo, hi, n = 4) => disc(g, x, y, r, con(g, a, x, y, Array.from({ length: n * 2 + 1 }, (_, i) => [i / (n * 2), i % 2 ? lo : hi])));
/** 파인 자리 안쪽에 지는 그림자 */
const inner = (g, d, x, y, w, h, r, c, blur, oy) => { g.save(); g.beginPath(); g.roundRect(x, y, w, h, r); g.clip(); shade(g, d, c, blur, oy * 0.6, oy); g.fillStyle = '#000'; g.beginPath(); g.rect(x - 60, y - 60, w + 120, h + 120); g.roundRect(x, y, w, h, r); g.fill('evenodd'); g.restore(); };
const woods = new Map();
function* woodOf(kind, q = 1.5) { let c = woods.get(kind); if (!c) { c = cv(640 * q, 320 * q); yield* paintWood(c.getContext('2d'), kind, c.width, c.height, q); woods.set(kind, c); } return c; }
/** 가로 결을 낸 알루미늄에 얹는 무늬 */
let grainC = null;
const grain = () => { if (grainC) return grainC; const c = grainC = cv(512, 256), g = c.getContext('2d'); let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let y = 0; y < 256; y++) for (let k = 0; k < 7; k++) { const x = R() * 512, l = 80 + R() * 420, v = R(); g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(R() * 0.09).toFixed(3)})` : `rgba(0,0,0,${(R() * 0.1).toFixed(3)})`; g.fillRect(x, y, l, 1); g.fillRect(x - 512, y, l, 1); } return c; };

class Deck {
  constructor() { this.busy = false; this.fps = 60; this.sharp = true; this.om = 0; }
  setTrack(t) { this.track = t; this.im = null; this.fresh = true; loadArt(t, (im) => { if (im && this.track === t) { this.im = im; this.fresh = true; if (this.stage) { this.stage.k = null; this.stage.force = true; } } }); }
  key() { return ''; }
  /** 어두운 나무 탁자, 왼쪽 위에서 비추는 등 */
  *table(g, W, H, lx, ly) {
    const t = yield* woodOf('table'), k = Math.max(W / 1280, H / 640, 0.75); g.drawImage(t, (W - 1280 * k) / 2, (H - 640 * k) / 2, 1280 * k, 640 * k);
    g.fillStyle = rad(g, lx, ly, 0, Math.hypot(W, H) * 0.8, [[0, 'rgba(255,214,160,.16)'], [0.35, 'rgba(60,36,20,.12)'], [0.7, 'rgba(8,5,3,.55)'], [1, 'rgba(4,3,2,.8)']]); g.fillRect(0, 0, W, H);
  }
  text(g, s, x, y, px, c, al = 'center', w = 600) { g.fillStyle = c; g.font = `${w} ${px}px ${COND}`; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(s, x, y); }
}

const [SX, SZ] = TT.spin, [PX, PZ] = TT.piv, AL = TT.arm;
export class FlatTurntable extends Deck {
  constructor() { super(); this.r = TT.rRest; this.lift = 1; this.drag = null; this.pit = null; this.rot = 0; }
  size(W, H) {
    const top = 50, bot = Math.max(Math.min(150, H * 0.22), Math.min(H * 0.46, this.stage.inset())), ah = H - top - bot, s = this.s = Math.min((W - 28) / TT.w, ah / 3.86, 250), mid = top + ah / 2; let cx = W / 2, cy = mid; this.sl = null;
    // 자리가 남으면 표지를 곁에(가로) 또는 위에(세로) 놓고, 둘을 합친 것의 가운데를 맞춘다
    if (W > s * 8.35 + 40) { const z = 3.1 * s, x0 = (W - 8.25 * s) / 2; this.sl = [x0, mid - z / 2, z]; cx = x0 + (3.55 + TT.w / 2) * s; }
    else { const z = Math.min(3.1, ah / s - TT.d - 0.5) * s; if (z > 1.9 * s) { const y0 = top + (ah - z - (TT.d + 0.4) * s) / 2; this.sl = [W / 2 - z / 2, y0, z]; cy = y0 + z + (0.4 + TT.d / 2) * s; } }
    this.ox = cx - TT.x * s; this.oz = cy; this.fresh = true;
    const [bx, bz, br] = TT.btn, h = Math.max(br * s * 1.15, 24); this.hits = [{ id: 'play', x: this.X(bx) - h, y: this.Z(bz) - h, w: h * 2, h: h * 2, run: () => this.cb.onToggle() }];
    if (!this.dc) { this.dc = cv(1, 1); this.dc.className = 'flat-disc'; this.stage.fx.before(this.dc); }
    const R = TT.rec * s; Object.assign(this.dc.style, { inset: 'auto', left: `${this.X(SX) - R}px`, top: `${this.Z(SZ) - R}px`, width: `${R * 2}px`, height: `${R * 2}px` });
  }
  X(x) { return this.ox + x * this.s; }
  Z(z) { return this.oz + z * this.s; }
  *base(g, W, H) {
    const { s } = this, d = this.stage.dpr, X = (v) => this.X(v), Z = (v) => this.Z(v), bx = X(TT.x - TT.w / 2), by = Z(-TT.d / 2), bw = TT.w * s, bh = TT.d * s;
    yield* this.table(g, W, H, W * 0.3, H * 0.12); const wal = yield* woodOf('walnut', 1);
    if (this.sl) { // 표지
      const [x, y, z] = this.sl; g.save(); shade(g, d, 'rgba(0,0,0,.6)', 0.16 * s, 0.05 * s, 0.08 * s); rr(g, x, y, z, z, 0.015 * s, '#cfc8ba'); g.restore(); const a = cv(z * d, z * d), q = a.getContext('2d'), n = a.width;
      if (this.im) { const m = Math.min(this.im.naturalWidth, this.im.naturalHeight); q.drawImage(this.im, (this.im.naturalWidth - m) / 2, (this.im.naturalHeight - m) / 2, m, m, 0, 0, n, n); } else drawType(q, this.track || { title: 'Study Player' }, n);
      g.drawImage(a, x, y, z, z); g.fillStyle = lin(g, x, y, x + z, y + z, [[0, 'rgba(255,240,215,.13)'], [0.45, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,.3)']]); g.fillRect(x, y, z, z); g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(x, y, z, Math.max(0.7, 0.006 * s));
    }
    // 호두나무 테두리와 검은 윗판
    g.save(); shade(g, d, 'rgba(0,0,0,.72)', 0.3 * s, 0.08 * s, 0.15 * s); rr(g, bx, by, bw, bh, 0.06 * s, '#5d3a24'); g.restore();
    g.save(); g.beginPath(); g.roundRect(bx, by, bw, bh, 0.06 * s); g.clip(); g.drawImage(wal, bx, by, bw, bw / 2); g.drawImage(wal, bx, by + bw / 2, bw, bw / 2); g.fillStyle = lin(g, bx, by, bx + bw, by + bh, [[0, 'rgba(255,205,150,.32)'], [0.5, 'rgba(255,190,130,.06)'], [1, 'rgba(0,0,0,.4)']]); g.fillRect(bx, by, bw, bh); g.restore();
    const px = X(TT.x - TT.pw / 2), py = Z(-TT.pd / 2), pw = TT.pw * s, ph = TT.pd * s; g.save(); shade(g, d, 'rgba(0,0,0,.8)', 0.02 * s, 0, 0.008 * s); rr(g, px, py, pw, ph, 0.03 * s, '#222224'); g.restore();
    g.save(); g.beginPath(); g.roundRect(px, py, pw, ph, 0.03 * s); g.clip(); g.fillStyle = lin(g, px, py, px + pw, py + ph, [[0, '#4a4947'], [0.3, '#2e2d2d'], [0.65, '#1f1f20'], [1, '#161617']]); g.fillRect(px, py, pw, ph); g.globalAlpha = 0.5; const gr = grain(); for (let y = 0; y < ph; y += 200) for (let x = 0; x < pw; x += 512) g.drawImage(gr, x + px, y + py, 512, 200); g.restore();
    g.strokeStyle = 'rgba(255,240,220,.26)'; g.lineWidth = Math.max(0.6, 0.007 * s); g.beginPath(); g.moveTo(px + 0.03 * s, py + g.lineWidth / 2); g.lineTo(px + pw - 0.03 * s, py + g.lineWidth / 2); g.stroke();
    yield;
    // 플래터: 패인 자리, 쇠 테, 점 세 줄, 고무판
    const cx = X(SX), cy = Z(SZ), P = TT.platter * s; g.save(); shade(g, d, 'rgba(0,0,0,.75)', 0.14 * s, 0.045 * s, 0.075 * s); disc(g, cx, cy, P, '#777'); g.restore(); spun(g, cx, cy, P, -2.5, '#7d7c79', '#efeee9'); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(0.6, 0.008 * s); g.beginPath(); g.arc(cx, cy, P - g.lineWidth, Math.PI * 0.95, Math.PI * 1.65); g.stroke();
    disc(g, cx, cy, TT.rec * s + 0.004 * s, '#0a0a0b');
    // 톤암 받침: 넓은 쇠 판, 눈금 고리, 검은 기둥 자리
    const ax = X(PX), ay = Z(PZ); g.save(); shade(g, d, 'rgba(0,0,0,.7)', 0.1 * s, 0.04 * s, 0.06 * s); disc(g, ax, ay, 0.4 * s, '#888'); g.restore(); spun(g, ax, ay, 0.4 * s, -2.2, '#7b7a77', '#dedcd6', 3); disc(g, ax, ay, 0.335 * s, '#1b1b1d'); g.strokeStyle = '#b9b5ac'; g.lineWidth = Math.max(0.6, 0.008 * s); for (let i = 0; i < 60; i++) { const a = i / 60 * TAU, r0 = i % 5 ? 0.3 : 0.275; g.beginPath(); g.moveTo(ax + Math.cos(a) * r0 * s, ay + Math.sin(a) * r0 * s); g.lineTo(ax + Math.cos(a) * 0.32 * s, ay + Math.sin(a) * 0.32 * s); g.stroke(); } spun(g, ax, ay, 0.24 * s, -2.4, '#6d6c69', '#d0cec8', 3);
    // 톤암 걸이
    const ra = angOf(TT.rRest), hx = ax + Math.cos(ra) * TT.clip * s, hy = ay + Math.sin(ra) * TT.clip * s; g.save(); g.translate(hx, hy); g.rotate(ra); shade(g, d, 'rgba(0,0,0,.7)', 0.05 * s, 0.03 * s, 0.04 * s); rr(g, -0.05 * s, -0.11 * s, 0.1 * s, 0.22 * s, 0.02 * s, '#0e0e10'); g.restore();
    // 단추 자리, 글자
    const [ux, uz, ur] = TT.btn; disc(g, X(ux), Z(uz), (ur + 0.035) * s, '#0b0b0c'); g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = Math.max(0.6, 0.008 * s); g.beginPath(); g.arc(X(ux), Z(uz), (ur + 0.035) * s, 0.3, 2.4); g.stroke();
    const ink = '#b8b2a8', f = Math.max(6.5, 0.095 * s); this.text(g, 'START  STOP', X(TT.text[0]), Z(TT.text[1]), f, ink, 'left'); this.text(g, '33⅓', X(TT.rpm[0]), Z(TT.rpm[1]), Math.max(7, 0.12 * s), ink);
    // 피치 조절: 홈과 눈금
    const F = TT.fader, fx = X(F.x); rr(g, fx - 0.0375 * s, Z(F.z0), 0.075 * s, (F.z1 - F.z0) * s, 0.03 * s, '#040404'); inner(g, d, fx - 0.0375 * s, Z(F.z0), 0.075 * s, (F.z1 - F.z0) * s, 0.03 * s, 'rgba(0,0,0,.9)', 0.03 * s, 0.01 * s); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = Math.max(0.5, 0.006 * s); g.beginPath(); g.moveTo(fx + 0.04 * s, Z(F.z0 + 0.03)); g.lineTo(fx + 0.04 * s, Z(F.z1 - 0.03)); g.stroke();
    g.fillStyle = ink; for (let i = -8; i <= 8; i++) { const w = i % 4 ? 0.05 : 0.09, lw = Math.max(0.6, 0.009 * s); g.fillRect(fx - (0.15 + w) * s, Z(faderZ(1 + i / 100)) - lw / 2, w * s, lw); } if (s > 62) for (const i of [-8, -4, 0, 4, 8]) this.text(g, i > 0 ? `+${i}` : i ? `−${-i}` : '0', fx - 0.27 * s, Z(faderZ(1 + i / 100)), Math.max(6, 0.09 * s), ink, 'right');
  }
  /** 음반: 따로 도는 캔버스. 홈, 곡 사이 띠, 라벨 */
  paint() {
    const R0 = TT.rec * this.s * this.stage.dpr, c = this.dc; c.width = c.height = Math.round(R0 * 2); const g = c.getContext('2d'), R = c.width / 2, u = R / TT.rec; g.translate(R, R); disc(g, 0, 0, R * 0.997, '#0c0c0d'); let q = 5; const N = () => (q = (q * 16807) % 2147483647) / 2147483647;
    for (let r = 0.985; r > 0.42; r -= Math.max(0.0042, 1.1 / R)) { g.strokeStyle = N() > 0.45 ? `rgba(255,255,255,${(0.02 + N() * 0.055).toFixed(3)})` : `rgba(0,0,0,${(0.2 + N() * 0.4).toFixed(3)})`; g.lineWidth = R * 0.0026; g.beginPath(); g.arc(0, 0, R * r, 0, TAU); g.stroke(); }
    for (const r of [0.51, 0.602, 0.697, 0.786, 0.88]) { g.strokeStyle = '#060607'; g.lineWidth = R * 0.0085; g.beginPath(); g.arc(0, 0, R * r, 0, TAU); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = R * 0.0016; g.beginPath(); g.arc(0, 0, R * (r + 0.005), 0, TAU); g.stroke(); } disc(g, 0, 0, R * 0.42, '#0b0b0c'); g.strokeStyle = 'rgba(255,255,255,.10)'; g.lineWidth = R * 0.002; g.beginPath(); g.arc(0, 0, R * 0.395, 0, TAU); g.stroke();
    // 돌고 있는 것이 보이도록 아주 옅은 얼룩 몇 개
    for (let i = 0; i < 26; i++) { const a = N() * TAU, r = R * (0.46 + N() * 0.5), l = 0.02 + N() * 0.09; g.strokeStyle = `rgba(255,255,255,${(0.03 + N() * 0.07).toFixed(3)})`; g.lineWidth = R * 0.0022; g.beginPath(); g.arc(0, 0, r, a, a + l); g.stroke(); }
    const L = TT.label * u; g.save(); g.beginPath(); g.arc(0, 0, L, 0, TAU); g.clip(); if (this.im && !this.sl) { const m = Math.min(this.im.naturalWidth, this.im.naturalHeight); g.drawImage(this.im, (this.im.naturalWidth - m) / 2, (this.im.naturalHeight - m) / 2, m, m, -L, -L, L * 2, L * 2); } else { const l = cv(1024, 1024); paintRecordLabel(l.getContext('2d'), this.track); g.imageSmoothingQuality = 'high'; g.drawImage(l, -L, -L, L * 2, L * 2); } g.restore();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = L * 0.012; for (const r of [0.985, 0.3]) { g.beginPath(); g.arc(0, 0, L * r, 0, TAU); g.stroke(); }
  }
  /** 움직임만 계산한다. 음반은 CSS로 돌리고, 톤암과 단추가 달라졌을 때만 true(다시 그리기) */
  step(dt, st) {
    if (this.fresh) { this.fresh = false; this.paint(); this.k = ''; }
    const rate = this.rate = this.pit ? this.pit.rate : st.rate || 1; this.om = lerp(this.om, st.playing ? 3.49 * rate : 0, 1 - Math.exp(-dt * (st.playing ? 3.2 : 1.9))); if (this.om < 0.004) this.om = 0; if (!st.reduceMotion) this.rot = (this.rot + this.om * dt) % TAU; this.dc.style.transform = `rotate(${this.rot.toFixed(4)}rad)`;
    const p = this.drag ? this.drag.p : st.progress, tr = this.drag?.moved ? this.drag.r : this.track && st.duration ? lerp(TT.rOut, TT.rIn, clamp(p)) : TT.rRest; this.r = this.drag || Math.abs(tr - this.r) < 0.0004 ? tr : lerp(this.r, tr, 1 - Math.exp(-dt * 4.2)); const up = this.drag?.moved || Math.abs(tr - this.r) > 0.05 || !st.playing ? 1 : 0; this.lift = Math.abs(up - this.lift) < 0.01 ? up : lerp(this.lift, up, 1 - Math.exp(-dt * 7));
    this.busy = this.om > 0 || Math.abs(tr - this.r) > 0.001 || this.lift !== up || !!this.drag || !!this.pit;
    const k = `${Math.round(this.r * this.s * 4)}|${this.lift.toFixed(2)}|${st.playing}|${this.pressed}|${rate}`; if (k === this.k) return false; this.k = k; return true;
  }
  tick(g, dt, st) {
    const { s } = this, d = this.stage.fd, X = (v) => this.X(v), Z = (v) => this.Z(v), cx = X(SX), cy = Z(SZ), R = TT.rec * s, L = TT.label * s;
    // 홈에 갈라지는 빛(돌지 않는다): 등이 있는 왼쪽 위와 그 맞은편
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.arc(cx, cy, L * 1.02, 0, TAU, true); g.clip(); const w = (a) => `rgba(255,236,208,${a})`, lobes = []; for (const [c, k, a] of [[0.0, 0.035, 0.36], [0.5, 0.035, 0.27], [0.115, 0.014, 0.1], [0.615, 0.014, 0.08]]) lobes.push([c, k, a]);
    if (g.createConicGradient) for (const [c, k, a] of lobes) { g.fillStyle = con(g, -2.2 + c * TAU - Math.PI, cx, cy, [[0, w(0)], [0.5 - k * 2, w(0)], [0.5 - k, w(a * 0.3)], [0.5, w(a)], [0.5 + k, w(a * 0.3)], [0.5 + k * 2, w(0)], [1, w(0)]]); g.fillRect(cx - R, cy - R, R * 2, R * 2); } g.restore();
    g.fillStyle = lin(g, cx - L, cy - L, cx + L, cy + L, [[0, 'rgba(255,240,215,.16)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,.18)']]); g.beginPath(); g.arc(cx, cy, L, 0, TAU); g.fill();
    g.save(); shade(g, d, 'rgba(0,0,0,.6)', 0.04 * s, 0.03 * s, 0.045 * s); disc(g, cx, cy, 0.036 * s, '#aaa'); g.restore(); disc(g, cx, cy, 0.036 * s, rad(g, cx - 0.012 * s, cy - 0.012 * s, 0, 0.04 * s, [[0, '#fff'], [0.5, '#b7b5b0'], [1, '#5d5c59']]));
    // 단추와 램프
    const [ux, uz, ur] = TT.btn, dn = this.pressed === 'play', bx = X(ux), by = Z(uz), br = ur * s * (dn ? 0.975 : 1); g.save(); if (!dn) shade(g, d, 'rgba(0,0,0,.7)', 0.05 * s, 0.02 * s, 0.035 * s); disc(g, bx, by, br, '#999'); g.restore(); spun(g, bx, by, br, -2.3, dn ? '#757471' : '#8f8e8a', dn ? '#bdbbb5' : '#e6e4de', 2); g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = Math.max(0.6, 0.01 * s); g.beginPath(); g.arc(bx, by, br - g.lineWidth, Math.PI, Math.PI * 1.6); g.stroke();
    const lamp = (x, y, on, c, off) => { const r = Math.max(1.6, 0.026 * s); if (on) disc(g, x, y, r * 5, rad(g, x, y, 0, r * 5, [[0, `${c}88`], [0.3, `${c}33`], [1, `${c}00`]])); disc(g, x, y, r, on ? c : off); if (on) disc(g, x, y, r * 0.45, '#fff3e6'); }; lamp(X(TT.led[0]), Z(TT.led[1]), st.playing, '#ff6a30', '#3a1a10');
    // 피치 손잡이
    const F = TT.fader, kx = X(F.x), kz = Z(faderZ(this.rate || 1)), kw = 0.27 * s, kh = 0.15 * s; g.save(); shade(g, d, 'rgba(0,0,0,.75)', 0.06 * s, 0.025 * s, 0.04 * s); rr(g, kx - kw / 2, kz - kh / 2, kw, kh, 0.02 * s, '#999'); g.restore(); rr(g, kx - kw / 2, kz - kh / 2, kw, kh, 0.02 * s, lin(g, 0, kz - kh / 2, 0, kz + kh / 2, [[0, '#eceae4'], [0.18, '#b3b1ac'], [0.5, '#8a8985'], [0.82, '#aaa8a3'], [1, '#62615e']])); g.fillStyle = '#faf8f2'; const lw = Math.max(0.9, 0.014 * s); g.fillRect(kx - kw / 2, kz - lw / 2, kw, lw); lamp(X(F.lock[0]), Z(F.lock[1]), (this.rate || 1) === 1, '#5fe07a', '#12301a');
    this.arm(g, d);
  }
  arm(g, d) {
    const { s } = this, a = angOf(this.r), h = 1 + this.lift * 0.55, ax = this.X(PX), ay = this.Z(PZ), e = AL - 0.4;
    // 그림자: 모양은 화면 밖에 그리고 그림자만 떨어뜨린다
    const FAR = 9000; g.save(); shade(g, d, 'rgba(0,0,0,.55)', 0.055 * s * h, FAR + 0.055 * s * h, 0.085 * s * h); g.translate(ax - FAR, ay); g.rotate(a); g.fillStyle = '#000'; g.fillRect(0, -0.036 * s, e * s, 0.072 * s); g.beginPath(); g.roundRect(-0.65 * s, -0.17 * s, 0.3 * s, 0.34 * s, 0.03 * s); g.fill(); g.translate(e * s, 0); g.rotate(0.36); g.fillRect(-0.03 * s, -0.1 * s, 0.46 * s, 0.2 * s); g.restore();
    const tube = (x, w, r, k = 1) => { g.fillStyle = lin(g, 0, -r * s, 0, r * s, [[0, mix('#000000', '#8d8c88', k)], [0.28, mix('#000000', '#fbfaf5', k)], [0.55, mix('#000000', '#bab8b2', k)], [1, mix('#000000', '#4f4e4b', k)]]); g.fillRect(x * s, -r * s, w * s, r * 2 * s); };
    g.save(); g.translate(ax, ay); g.rotate(a); tube(-0.61, 0.5, 0.05);
    g.beginPath(); g.save(); g.roundRect(-0.65 * s, -0.17 * s, 0.3 * s, 0.34 * s, 0.025 * s); g.clip(); tube(-0.65, 0.3, 0.17, 0.82); g.fillStyle = 'rgba(0,0,0,.16)'; for (let i = 0; i < 9; i++) g.fillRect((-0.64 + i * 0.022) * s, -0.17 * s, 0.009 * s, 0.34 * s); g.restore(); tube(-0.405, 0.05, 0.172, 0.17);
    tube(0, e, 0.036); tube(e - 0.08, 0.1, 0.055);
    // 받침 위 목
    rr(g, -0.15 * s, -0.13 * s, 0.3 * s, 0.26 * s, 0.035 * s, lin(g, 0, -0.13 * s, 0, 0.13 * s, [[0, '#4b4b4d'], [0.25, '#2a2a2c'], [1, '#111112']])); disc(g, 0, 0, 0.07 * s, lin(g, -0.07 * s, -0.07 * s, 0.07 * s, 0.07 * s, [[0, '#f1efe9'], [1, '#6a6966']])); disc(g, 0, 0, 0.025 * s, '#2b2b2c');
    // 헤드셸: 손잡이, 카트리지, 검은 판
    g.translate(e * s, 0); g.rotate(0.36); g.save(); g.translate(0.32 * s, 0.09 * s); g.rotate(0.12); g.fillStyle = lin(g, -0.012 * s, 0, 0.012 * s, 0, [[0, '#f3f1ea'], [1, '#77756f']]); g.beginPath(); g.roundRect(-0.013 * s, 0, 0.026 * s, 0.19 * s, 0.012 * s); g.fill(); g.restore();
    rr(g, 0.13 * s, -0.082 * s, 0.31 * s, 0.164 * s, 0.012 * s, '#b83a24'); rr(g, -0.03 * s, -0.1 * s, 0.42 * s, 0.2 * s, 0.02 * s, lin(g, 0, -0.1 * s, 0, 0.1 * s, [[0, '#58585a'], [0.2, '#303032'], [1, '#141415']])); for (const y of [-0.05, 0.05]) disc(g, 0.24 * s, y * s, 0.016 * s, '#a9a7a1'); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0.08 * s, -0.055 * s, 0.09 * s, 0.11 * s); g.restore();
  }
  // 톤암과 피치 손잡이 끌기
  q(x, y) { return [(x - this.ox) / this.s, (y - this.oz) / this.s]; }
  overPitch(x, y) { const [u, v] = this.q(x, y); return onFader(u, v, coarse() ? 0.12 : 0) ? v : null; }
  overArm(x, y) { if (!this.track) return false; const [u, v] = this.q(x, y), a = angOf(this.r), dx = u - PX, dz = v - PZ, al = dx * Math.cos(a) + dz * Math.sin(a), off = Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)); return al > 0.5 && al < AL + 0.3 && off < Math.max(0.17, (coarse() ? 26 : 13) / this.s); }
  canGrab(x, y) { return this.overPitch(x, y) != null || this.overArm(x, y); }
  grab(x, y, e) {
    const v = this.overPitch(x, y); if (v != null) { if (e.timeStamp - (this.tapAt || 0) < 350) { this.tapAt = 0; this.cb.onRate?.(1, e); this.cb.onRate?.(null); this.stage.force = true; return true; } this.tapAt = e.timeStamp; this.pit = { z: v - faderZ(this.rate || 1), rate: this.rate || 1 }; return true; } // 두 번 누르면 제 속도
    if (!this.overArm(x, y)) return false; this.drag = { x: e.clientX, y: e.clientY, moved: false, r: this.r, p: 0 }; return true;
  }
  pull(x, y, e) {
    const [u, v] = this.q(x, y); if (this.pit) { this.pit.rate = faderRate(v - this.pit.z); this.cb.onRate?.(this.pit.rate, e); this.stage.force = true; return true; }
    const d = this.drag; if (!d) return false; if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 8) return true; d.moved = true; d.r = clamp(radOf(Math.atan2(v - PZ, u - PX)), TT.rIn, TT.rRest); d.p = clamp((TT.rOut - d.r) / (TT.rOut - TT.rIn), 0, 0.99); this.cb.onSeekHint?.(d.r > TT.rOut + 0.25 ? null : d.p, e); this.stage.force = true; return true;
  }
  drop(cancel) { if (this.pit) { this.pit = null; this.cb.onRate?.(null); this.stage.force = true; return; } const d = this.drag; this.drag = null; if (!d) return; this.stage.force = true; this.cb.onSeekHint?.(null); if (!cancel && d.moved && d.r <= TT.rOut + 0.25) this.cb.onSeekFrac(d.p, true); }
}

const meter = (x) => clamp((20 * Math.log10(Math.max(1e-6, x)) + 40) / 40), SEG = CS.seg, [HX, HY] = CS.hub;
export class FlatCassette extends Deck {
  constructor() { super(); this.a = [0, 0]; this.lv = [0, 0]; this.pk = [0, 0]; this.pt = [0, 0]; }
  size(W, H) {
    const top = 50, bot = Math.max(Math.min(150, H * 0.22), Math.min(H * 0.46, this.stage.inset())), ah = H - top - bot, s = this.s = Math.min((W - 26) / CS.w, ah / 5.9, 170); this.cx = W / 2; this.y0 = top + (ah + 5.72 * s) / 2; this.fresh = true; // y0 = 탁자 윗면
    const run = { prev: () => this.cb.onPrev?.(), play: () => this.cb.onToggle(), next: () => this.cb.onNext?.() }; this.hits = CS.keys.map(([id, x, w]) => ({ id, run: run[id], x: this.X(x - w / 2), y: this.Y(CS.keyY + CS.keyH / 2), w: w * s, h: CS.keyH * s }));
  }
  X(x) { return this.cx + x * this.s; }
  Y(y) { return this.y0 - y * this.s; }
  *base(g, W, H) {
    const { s } = this, d = this.stage.dpr, X = (v) => this.X(v), Y = (v) => this.Y(v), TX = CS.tape[0], TY = CS.tape[1];
    // 벽과 탁자
    g.fillStyle = '#26262a'; g.fillRect(0, 0, W, H); g.fillStyle = rad(g, X(-2.2), Y(4.6), 0, Math.max(W, H) * 0.75, [[0, 'rgba(255,226,190,.26)'], [0.5, 'rgba(120,100,84,.10)'], [1, 'rgba(0,0,0,.55)']]); g.fillRect(0, 0, W, H);
    const ty = Y(0) - 0.12 * s, wood = yield* woodOf('table'), k = Math.max(W / 1280, 0.75); g.drawImage(wood, (W - 1280 * k) / 2, ty, 1280 * k, 640 * k); g.fillStyle = lin(g, 0, ty, 0, H, [[0, 'rgba(0,0,0,.42)'], [0.25, 'rgba(0,0,0,.2)'], [1, 'rgba(0,0,0,.72)']]); g.fillRect(0, ty, W, H - ty); g.fillStyle = 'rgba(255,220,180,.10)'; g.fillRect(0, ty, W, 1);
    g.save(); shade(g, d, 'rgba(0,0,0,.85)', 0.35 * s, 0.05 * s, 9000 + 0.06 * s); g.fillStyle = '#000'; g.fillRect(X(-CS.w / 2 + 0.05), Y(0.04) - 9000, CS.w * s, 0.12 * s); g.restore(); for (const x of [-CS.foot, CS.foot]) rr(g, X(x - 0.29), Y(0.24), 0.58 * s, 0.24 * s, 0.04 * s, lin(g, X(x - 0.29), 0, X(x + 0.29), 0, [[0, '#2f2f31'], [0.3, '#1c1c1e'], [1, '#080809']]));
    // 앞판: 결을 낸 알루미늄
    const fx = X(-CS.w / 2), fy = Y(CS.y + CS.h), fw = CS.w * s, fh = CS.h * s, r = 0.08 * s; g.save(); shade(g, d, 'rgba(0,0,0,.6)', 0.4 * s, 0.12 * s, 0.1 * s); rr(g, fx, fy, fw, fh, r, '#8a8a8c'); g.restore();
    g.save(); g.beginPath(); g.roundRect(fx, fy, fw, fh, r); g.clip(); g.fillStyle = lin(g, fx, fy, fx + fw, fy + fh, [[0, '#dcd9d3'], [0.28, '#b2b0ad'], [0.6, '#87868a'], [1, '#5d5d62']]); g.fillRect(fx, fy, fw, fh); const gr = grain(); for (let y = 0; y < fh; y += 200) for (let x = 0; x < fw; x += 512) g.drawImage(gr, fx + x, fy + y, 512, 200); const e = Math.max(0.8, 0.016 * s); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(fx, fy, fw, e); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(fx, fy, e, fh); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(fx, fy + fh - e, fw, e); g.fillRect(fx + fw - e, fy, e, fh); g.restore();
    yield;
    // 파인 자리 둘: 카세트 칸과 표시창
    const hole = ([x, y, w, h], c) => { const a = [X(x), Y(y + h), w * s, h * s]; g.strokeStyle = 'rgba(255,255,255,.42)'; g.lineWidth = Math.max(0.8, 0.02 * s); g.beginPath(); g.roundRect(a[0], a[1] + g.lineWidth * 0.7, a[2], a[3], 0.06 * s); g.stroke(); rr(g, ...a, 0.06 * s, c); return a; };
    const w = hole(CS.win, lin(g, 0, Y(5.32), 0, Y(2.2), [[0, '#0c0c0d'], [1, '#232326']])); inner(g, d, ...w, 0.06 * s, 'rgba(0,0,0,.95)', 0.22 * s, 0.09 * s);
    // 카세트 껍데기
    const [, , tw, th] = CS.tape, x0 = X(TX - tw / 2), y0 = Y(TY + th / 2); g.save(); shade(g, d, 'rgba(0,0,0,.85)', 0.16 * s, 0.05 * s, 0.09 * s); rr(g, x0, y0, tw * s, th * s, 0.1 * s, '#26272b'); g.restore(); rr(g, x0, y0, tw * s, th * s, 0.1 * s, lin(g, x0, y0, x0 + tw * s, y0 + th * s, [[0, '#4a4b51'], [0.35, '#323338'], [1, '#1c1d20']])); g.strokeStyle = 'rgba(255,255,255,.2)'; g.lineWidth = Math.max(0.7, 0.012 * s); g.beginPath(); g.moveTo(x0 + 0.1 * s, y0 + g.lineWidth / 2); g.lineTo(x0 + (tw - 0.1) * s, y0 + g.lineWidth / 2); g.stroke();
    const tz = [[-1.42, -1.27], [-1.3, -0.82], [1.3, -0.82], [1.42, -1.27]]; g.save(); shade(g, d, 'rgba(0,0,0,.6)', 0.06 * s, 0.01 * s, 0.03 * s); g.fillStyle = lin(g, 0, Y(TY - 0.82), 0, Y(TY - 1.27), [[0, '#45464b'], [0.12, '#36373b'], [1, '#232428']]); g.beginPath(); tz.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](X(TX + x), Y(TY + y))); g.fill(); g.restore(); for (const [x, y, q] of [[-1.05, -1.1, 0.07], [1.05, -1.1, 0.07], [-0.6, -1.13, 0.05], [0.6, -1.13, 0.05]]) { disc(g, X(TX + x), Y(TY + y), q * s, '#08080a'); g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = Math.max(0.5, 0.008 * s); g.beginPath(); g.arc(X(TX + x), Y(TY + y), q * s, 0.4, 2.4); g.stroke(); }
    [[-1.88, 1.16], [1.88, 1.16], [-1.88, -1.16], [1.88, -1.16], [0, -1.04]].forEach(([x, y], i) => { const px = X(TX + x), py = Y(TY + y), q = 0.052 * s; disc(g, px, py, q * 1.35, 'rgba(0,0,0,.5)'); disc(g, px, py, q, lin(g, px - q, py - q, px + q, py + q, [[0, '#f0eee9'], [1, '#6c6b69']])); g.save(); g.translate(px, py); g.rotate(i * 0.7 + 0.3); g.fillStyle = '#2b2b2c'; g.fillRect(-q * 0.7, -q * 0.13, q * 1.4, q * 0.26); g.fillRect(-q * 0.13, -q * 0.7, q * 0.26, q * 1.4); g.restore(); });
    // 구멍 뒤의 어둠과 라벨
    const lc = cv(1536, 880); paintTapeLabel(lc.getContext('2d'), this.track, this.im); const lx = X(TX - 1.8), ly = Y(TY + 0.17 + 1.03125), lw = 3.6 * s, lh = 2.0625 * s; g.fillStyle = '#0b0b0d'; for (const h of [-HX, HX]) disc(g, X(TX + h), Y(TY + HY), 0.25 * s, '#0b0b0d'); g.fillRect(X(TX - 0.52), Y(TY + HY + 0.22), 1.04 * s, 0.44 * s); g.imageSmoothingQuality = 'high'; g.drawImage(lc, lx, ly, lw, lh); yield;
    g.save(); g.beginPath(); g.roundRect(lx, ly, lw, lh, 0.07 * s); g.clip(); g.fillStyle = lin(g, lx, ly, lx + lw, ly + lh, [[0, 'rgba(255,244,225,.16)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,.24)']]); g.fillRect(lx, ly, lw, lh); g.restore();
    // 표시창
    const D = hole(CS.dsp, lin(g, 0, Y(1.96), 0, Y(1.3), [[0, '#040505'], [1, '#0c0f10']])); inner(g, d, ...D, 0.04 * s, 'rgba(0,0,0,.95)', 0.1 * s, 0.05 * s); CS.segY.forEach((y, i) => this.text(g, i ? 'R' : 'L', X(-2.12), Y(y), Math.max(7, 0.155 * s), '#9ff0df')); g.globalAlpha = 0.6; if (s > 48) for (const [q, t] of [[-30, '−30'], [-20, '−20'], [-10, '−10'], [0, '0 dB']]) this.text(g, t, X(-1.95 + ((q + 40) / 40) * SEG * CS.segW), Y(1.362), Math.max(5.5, 0.085 * s), '#9ff0df'); g.globalAlpha = 1;
    for (const b of this.hits) rr(g, b.x - 0.03 * s, b.y - 0.03 * s, b.w + 0.06 * s, b.h + 0.06 * s, 0.05 * s, 'rgba(0,0,0,.62)');
  }
  tick(g, dt, st) {
    const { s } = this, d = this.stage.fd, X = (v) => this.X(v), Y = (v) => this.Y(v), ty = CS.tape[1] + HY, p = this.track ? clamp(st.progress) : 0, r0 = 0.4, R = 0.98, area = R * R - r0 * r0, rd = [Math.sqrt(r0 * r0 + area * (1 - p * 0.96)), Math.sqrt(r0 * r0 + area * (0.04 + p * 0.96))];
    this.om = lerp(this.om, st.playing ? 1.35 : 0, 1 - Math.exp(-dt * 7)); if (this.om < 0.004) this.om = 0; if (!st.reduceMotion) rd.forEach((r, i) => { this.a[i] = (this.a[i] - this.om / r * dt) % TAU; });
    // 창 안의 테이프
    const wx = X(-0.5), wy = Y(ty + 0.2), ww = s, wh = 0.4 * s; g.save(); g.beginPath(); g.roundRect(wx, wy, ww, wh, 0.05 * s); g.clip(); g.fillStyle = lin(g, 0, wy, 0, wy + wh, [[0, '#2b2d30'], [1, '#4a4d51']]); g.fillRect(wx, wy, ww, wh);
    rd.forEach((r, i) => { const hx = X(i ? HX : -HX), hy = Y(ty); disc(g, hx, hy, r * s, rad(g, hx, hy, r0 * s, r * s, [[0, '#2a1710'], [0.8, '#432718'], [0.97, '#5d3a26'], [1, '#2a1710']])); g.strokeStyle = 'rgba(255,214,180,.09)'; g.lineWidth = 0.6; for (let q = r0 + 0.05; q < r; q += 0.055) { g.beginPath(); g.arc(hx, hy, q * s, 0, TAU); g.stroke(); } });
    g.fillStyle = lin(g, wx, wy, wx + ww * 0.7, wy + wh, [[0, 'rgba(255,255,255,.26)'], [0.34, 'rgba(255,255,255,.06)'], [0.36, 'rgba(255,255,255,0)'], [1, 'rgba(255,255,255,0)']]); g.fillRect(wx, wy, ww, wh); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(wx, wy, ww, 0.02 * s); g.restore();
    // 감개
    for (let i = 0; i < 2; i++) { const hx = X(i ? HX : -HX), hy = Y(ty), q = 0.235 * s; g.save(); g.beginPath(); g.arc(hx, hy, q, 0, TAU); g.clip(); disc(g, hx, hy, q, '#0c0c0e'); g.translate(hx, hy); g.rotate(this.a[i]); g.fillStyle = '#e9e6df'; g.beginPath(); g.arc(0, 0, q, 0, TAU); g.arc(0, 0, 0.15 * s, 0, TAU, true); g.fill(); for (let j = 0; j < 6; j++) { g.fillRect(-0.0225 * s, -0.172 * s, 0.045 * s, 0.075 * s); g.rotate(TAU / 6); } g.fillStyle = '#a9a8a5'; for (let j = 0; j < 3; j++) { g.fillRect(-0.016 * s, -0.112 * s, 0.032 * s, 0.06 * s); g.rotate(TAU / 3); } g.rotate(-this.a[i]); disc(g, 0, 0, 0.07 * s, lin(g, -0.07 * s, -0.07 * s, 0.07 * s, 0.07 * s, [[0, '#f4f2ec'], [1, '#6f6e6b']])); g.fillStyle = lin(g, 0, -q, 0, q, [[0, 'rgba(0,0,0,.5)'], [0.3, 'rgba(0,0,0,.08)'], [1, 'rgba(0,0,0,0)']]); g.fillRect(-q, -q, q * 2, q * 2); g.restore(); }
    // 문 유리에 비친 빛
    const [vx, vy, vw, vh] = CS.win; g.save(); g.beginPath(); g.rect(X(vx), Y(vy + vh), vw * s, vh * s); g.clip(); g.fillStyle = lin(g, X(vx), Y(vy + vh), X(vx + 2.6), Y(vy), [[0, 'rgba(255,250,240,.10)'], [0.55, 'rgba(255,250,240,.045)'], [1, 'rgba(255,250,240,.02)']]); g.beginPath(); g.moveTo(X(vx), Y(vy + vh)); g.lineTo(X(vx + 2.5), Y(vy + vh)); g.lineTo(X(vx + 1.1), Y(vy)); g.lineTo(X(vx), Y(vy)); g.fill(); g.restore();
    // L·R 눈금: 실제 왼쪽·오른쪽 세기
    for (let c = 0; c < 2; c++) { const v = st.playing ? meter(st.levels?.[c ? 'r' : 'l'] || 0) : 0; this.lv[c] = v > this.lv[c] ? lerp(this.lv[c], v, 1 - Math.exp(-dt * 26)) : Math.max(v, this.lv[c] - dt * 1.15); if (this.lv[c] >= this.pk[c]) { this.pk[c] = this.lv[c]; this.pt[c] = 0.9; } else if ((this.pt[c] -= dt) < 0) this.pk[c] = Math.max(this.lv[c], this.pk[c] - dt * 0.7);
      const n = Math.round(this.lv[c] * SEG), q = Math.round(this.pk[c] * SEG) - 1, y = Y(CS.segY[c] + 0.075); if (n > 0) { g.fillStyle = 'rgba(127,227,208,.10)'; g.fillRect(X(CS.segX - 0.08), y - 0.03 * s, n * CS.segW * s + 0.06 * s, 0.21 * s); } for (let i = 0; i < SEG; i++) { const hot = i >= SEG - 7, on = i < n || (i === q && q > 0); g.fillStyle = hot ? (on ? '#ff5a3a' : '#2c1213') : on ? '#7fe3d0' : '#122120'; g.fillRect(X(CS.segX + i * CS.segW - 0.044), y, 0.088 * s, 0.15 * s); } }
    this.busy = this.om > 0 || this.pk[0] > 0 || this.pk[1] > 0; g.fillStyle = '#9ff0df'; g.font = `500 ${0.3 * s}px "SP Mono",monospace`; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(fmtTime(st.time || 0), X(2.2), Y(1.63), 0.95 * s);
    // 단추
    for (const b of this.hits) { const on = this.pressed === b.id, y = b.y + (on ? 0.018 * s : 0), q = 0.035 * s; g.save(); if (!on) shade(g, d, 'rgba(0,0,0,.6)', 0.06 * s, 0.01 * s, 0.035 * s); rr(g, b.x, y, b.w, b.h, q, '#c9c8c5'); g.restore(); rr(g, b.x, y, b.w, b.h, q, lin(g, 0, y, 0, y + b.h, on ? [[0, '#b0aeaa'], [1, '#c2c0bc']] : [[0, '#fbfaf6'], [0.1, '#e4e2dd'], [0.8, '#cbc9c4'], [1, '#9d9b97']])); this.glyph(g, b.id, b.x + b.w / 2, y + b.h / 2, 0.3 * s / 128); }
  }
  /** 3D 단추와 같은 그림(128칸 안의 자리) */
  glyph(g, id, x, y, k) { g.save(); g.translate(x - 64 * k, y - 64 * k); g.scale(k, k); g.fillStyle = '#17181a'; const tri = (q, d) => { g.beginPath(); g.moveTo(q - 20 * d, 34); g.lineTo(q + 26 * d, 64); g.lineTo(q - 20 * d, 94); g.fill(); }; if (id === 'prev') { tri(78, -1); g.fillRect(38, 36, 10, 56); } else if (id === 'next') { tri(50, 1); g.fillRect(80, 36, 10, 56); } else { tri(40, 1); g.fillRect(80, 36, 11, 56); g.fillRect(100, 36, 11, 56); } g.restore(); }
}
