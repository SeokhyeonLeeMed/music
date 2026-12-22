// 2D 턴테이블과 카세트 데크. 턴테이블은 바로 위에서, 카세트는 정면에서 본 평면 그림이다. 원근, 옆면, 그림자, 입체 음영을 넣지 않고
// 색면과 선으로만 그린다. 누르고 끄는 방법은 3D와 같다.
import { clamp, lerp, TAU, mix, alpha } from './flat.js';
import { inkOf, splitTitle, wrapText, drawType, loadArt } from './cover.js';
import { fmtTime } from './util.js';

const COND = '"SP Cond","SP Plex KR",sans-serif', LATIN = '"SP Latin","SP Plex KR",sans-serif', fit = (g, im, x, y, w, h) => { const k = Math.max(w / im.naturalWidth, h / im.naturalHeight), sw = w / k, sh = h / k; g.drawImage(im, (im.naturalWidth - sw) / 2, (im.naturalHeight - sh) / 2, sw, sh, x, y, w, h); };
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
class Deck {
  constructor() { this.busy = false; this.fps = 24; this.sharp = true; this.om = 0; this.rot = 0; }
  setTrack(t) { this.track = t; this.im = null; this.fresh = true; loadArt(t, (im) => { if (im && this.track === t) { this.im = im; this.fresh = true; if (this.stage) { this.stage.k = null; this.stage.force = true; } } }); }
  key() { return ''; }
}

/** 바탕: 앨범 색을 어둡게 가라앉힌 한 가지 색 */
const ground = (g, W, H, t) => { g.fillStyle = mix(inkOf(t || {})[0], '#15171a', 0.84); g.fillRect(0, 0, W, H); };
const rr = (g, x, y, w, h, r, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }, dot = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const glyph = (g, id, playing, X, Y, z, c) => { const tri = (o, d) => { g.beginPath(); g.moveTo(X + o - d * z * 0.8, Y - z); g.lineTo(X + o + d * z * 0.8, Y); g.lineTo(X + o - d * z * 0.8, Y + z); g.fill(); }; g.fillStyle = c; if (id === 'play') { if (playing) { g.fillRect(X - z * 0.8, Y - z, z * 0.55, z * 2); g.fillRect(X + z * 0.25, Y - z, z * 0.55, z * 2); } else tri(z * 0.1, 1); } else { const d = id === 'next' ? 1 : -1; tri(-d * z * 0.25, d); g.fillRect(X + d * z * 0.75 - z * 0.15, Y - z, z * 0.32, z * 2); } };

const PX = 1.36, PY = -0.76, AL = 1.5, R_OUT = 0.95, R_IN = 0.43, R_REST = 1.17, PD = Math.hypot(PX, PY), BASE = Math.atan2(-PY, -PX);
/** 바늘이 가운데에서 r만큼 떨어질 때 톤암의 각도 */
const armOf = (r) => BASE - Math.acos(clamp((PD * PD + AL * AL - r * r) / (2 * PD * AL), -1, 1));
export class FlatTurntable extends Deck {
  constructor() { super(); this.r = R_REST; this.lift = 1; this.drag = null; }
  size(W, H) {
    const top = 40, bot = Math.max(Math.min(150, H * 0.22), Math.min(H * 0.46, this.stage.inset())), ah = H - top - bot, s = this.s = Math.min((W - 32) / 3.5, ah / 2.62, 330); this.cx = W / 2 - 0.41 * s; this.cy = top + ah / 2; this.fresh = true;
    const b = 0.15 * s; this.btn = [this.cx + 1.86 * s, this.cy + 1.06 * s, b]; const h = Math.max(b * 1.2, 24); this.hits = [{ id: 'play', x: this.btn[0] - h, y: this.btn[1] - h, w: h * 2, h: h * 2, run: () => this.cb.onToggle() }];
  }
  base(g, W, H) {
    const { s, cx, cy } = this, X = (v) => cx + v * s, Y = (v) => cy + v * s, R = (i) => Math.abs(Math.sin(i * 127.1) * 43758.5) % 1, x0 = X(-1.34), y0 = Y(-1.31), w = 3.5 * s, h = 2.62 * s;
    ground(g, W, H, this.track);
    // 호두나무 판과 나뭇결
    g.save(); g.beginPath(); g.roundRect(x0, y0, w, h, 0.05 * s); g.clip(); g.fillStyle = '#6f4930'; g.fillRect(x0, y0, w, h);
    for (let i = 0; i < 64; i++) { const y = y0 + (i + R(i)) / 64 * h, b = (R(i + 4) - 0.5) * 0.09 * s, c = (R(i + 8) - 0.5) * 0.09 * s; g.strokeStyle = R(i + 2) > 0.42 ? `rgba(52,29,16,${(0.16 + R(i + 6) * 0.26).toFixed(2)})` : 'rgba(190,136,92,.16)'; g.lineWidth = (0.006 + R(i + 1) * 0.016) * s; g.beginPath(); g.moveTo(x0, y); g.bezierCurveTo(x0 + w * 0.3, y + b, x0 + w * 0.62, y - c, x0 + w, y + c); g.stroke(); } g.restore();
    for (const [x, y] of [[-1.24, -1.21], [2.06, -1.21], [-1.24, 1.21]]) dot(g, X(x), Y(y), 0.022 * s, '#c9b48f');
    // 플래터와 테두리 점
    dot(g, cx, cy, 1.13 * s, '#d3d2cb'); dot(g, cx, cy, 1.04 * s, '#1b1c1e'); g.fillStyle = '#4c4b47'; for (let i = 0; i < 120; i++) { const a = i / 120 * TAU; g.save(); g.translate(cx + Math.cos(a) * 1.085 * s, cy + Math.sin(a) * 1.085 * s); g.rotate(a); g.fillRect(-0.022 * s, -0.009 * s, 0.044 * s, 0.018 * s); g.restore(); }
    // 톤암 받침과 눈금
    const ax = X(PX), ay = Y(PY); dot(g, ax, ay, 0.29 * s, '#26272a'); dot(g, ax, ay, 0.235 * s, '#d3d2cb'); g.strokeStyle = '#4c4b47'; g.lineWidth = Math.max(0.8, 0.008 * s); for (let i = 0; i < 40; i++) { const a = i / 40 * TAU, r0 = i % 5 ? 0.2 : 0.18; g.beginPath(); g.moveTo(ax + Math.cos(a) * r0 * s, ay + Math.sin(a) * r0 * s); g.lineTo(ax + Math.cos(a) * 0.222 * s, ay + Math.sin(a) * 0.222 * s); g.stroke(); }
    const a = armOf(R_REST); rr(g, ax + Math.cos(a) * 0.98 * s - 0.05 * s, ay + Math.sin(a) * 0.98 * s - 0.05 * s, 0.1 * s, 0.1 * s, 0.015 * s, '#26272a');
    // 속도 조절
    const fx = X(1.86), f0 = Y(-0.16), f1 = Y(0.68); rr(g, fx - 0.022 * s, f0, 0.044 * s, f1 - f0, 0.02 * s, '#26272a'); g.strokeStyle = '#d9c5a2'; for (let i = 0; i <= 12; i++) { const y = lerp(f0 + 0.04 * s, f1 - 0.04 * s, i / 12), l = i % 6 ? 0.05 : 0.09; g.beginPath(); g.moveTo(fx - (0.11 + l) * s, y); g.lineTo(fx - 0.11 * s, y); g.stroke(); } rr(g, fx - 0.09 * s, (f0 + f1) / 2 - 0.05 * s, 0.18 * s, 0.1 * s, 0.012 * s, '#d3d2cb'); g.fillStyle = '#26272a'; g.fillRect(fx - 0.09 * s, (f0 + f1) / 2 - 0.007 * s, 0.18 * s, 0.014 * s);
    g.fillStyle = '#d9c5a2'; g.font = `600 ${Math.max(9, 0.095 * s)}px ${COND}`; g.textBaseline = 'middle'; g.textAlign = 'right'; g.fillText('33', X(1.55), Y(1.06));
  }
  disc() {
    const d = this.stage.fd, R = this.s * d, c = this.dc = cv(R * 2, R * 2), g = c.getContext('2d'), t = this.track, [bg, fg] = inkOf(t || {}); g.translate(R, R); g.fillStyle = '#101011'; g.beginPath(); g.arc(0, 0, R * 0.995, 0, TAU); g.fill();
    for (let r = 0.97; r > 0.41; r -= 0.0075) { const k = Math.sin(r * 931) * 0.5 + 0.5; g.strokeStyle = `rgba(255,255,255,${(0.02 + k * 0.05).toFixed(3)})`; g.lineWidth = R * 0.0028; g.beginPath(); g.arc(0, 0, R * r, 0, TAU); g.stroke(); } g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = R * 0.009; for (const r of [0.84, 0.71, 0.585]) { g.beginPath(); g.arc(0, 0, R * r, 0, TAU); g.stroke(); }
    const L = R * 0.345; g.save(); g.beginPath(); g.arc(0, 0, L, 0, TAU); g.clip(); if (this.im) fit(g, this.im, -L, -L, L * 2, L * 2); else { g.fillStyle = bg; g.fillRect(-L, -L, L * 2, L * 2); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; const [w, mv] = splitTitle(t?.title || 'Study Player'), k = L / 100; g.font = `700 ${17 * k}px ${COND}`; wrapText(g, t?.composer || t?.artist || '', 158 * k, 1).forEach((l) => g.fillText(l, 0, -52 * k)); g.fillRect(-26 * k, -36 * k, 52 * k, 1.2 * k); g.font = `600 ${13 * k}px ${LATIN}`; wrapText(g, w, 150 * k, 2).forEach((l, i) => g.fillText(l, 0, (34 + i * 16) * k)); g.font = `400 ${11 * k}px ${LATIN}`; wrapText(g, mv, 120 * k, 1).forEach((l) => g.fillText(l, 0, 68 * k)); g.strokeStyle = alpha(fg, 0.5); g.lineWidth = k; g.beginPath(); g.arc(0, 0, 93 * k, 0, TAU); g.stroke(); } g.restore();
    g.fillStyle = '#c9c9c4'; g.beginPath(); g.arc(0, 0, R * 0.022, 0, TAU); g.fill(); g.fillStyle = '#55565a'; g.beginPath(); g.arc(0, 0, R * 0.012, 0, TAU); g.fill();
  }
  tick(g, dt, st) {
    if (this.fresh) { this.fresh = false; this.disc(); } const { s, cx, cy } = this, still = st.reduceMotion;
    this.om = lerp(this.om, st.playing ? 3.49 : 0, 1 - Math.exp(-dt * (st.playing ? 3.2 : 1.9))); if (this.om < 0.004) this.om = 0; if (!still) this.rot = (this.rot + this.om * dt) % TAU;
    const p = this.drag ? this.drag.p : st.progress, tr = this.drag?.moved ? this.drag.r : this.track && st.duration ? lerp(R_OUT, R_IN, clamp(p)) : R_REST; this.r = this.drag || Math.abs(tr - this.r) < 0.0004 ? tr : lerp(this.r, tr, 1 - Math.exp(-dt * 4.2)); const up = this.drag?.moved || Math.abs(tr - this.r) > 0.05 || !st.playing ? 1 : 0; this.lift = Math.abs(up - this.lift) < 0.01 ? up : lerp(this.lift, up, 1 - Math.exp(-dt * 7));
    this.busy = this.om > 0 || Math.abs(tr - this.r) > 0.001 || this.lift !== up || !!this.drag; // 멈추면 그리지 않는다
    g.save(); g.translate(cx, cy); g.save(); g.rotate(this.rot); g.drawImage(this.dc, -s, -s, s * 2, s * 2); g.restore();
    g.fillStyle = 'rgba(255,255,255,.055)'; for (const o of [-0.95, Math.PI - 0.95]) { g.beginPath(); g.arc(0, 0, s * 0.985, o, o + 0.42); g.arc(0, 0, s * 0.36, o + 0.42, o, true); g.fill(); } g.restore();
    // 톤암
    g.save(); g.translate(cx + PX * s, cy + PY * s); g.rotate(armOf(this.r)); rr(g, -0.42 * s, -0.09 * s, 0.22 * s, 0.18 * s, 0.015 * s, '#26272a'); g.fillStyle = '#d3d2cb'; g.fillRect(-0.36 * s, -0.09 * s, 0.03 * s, 0.18 * s); g.fillStyle = '#e9e8e2'; g.fillRect(-0.22 * s, -0.024 * s, 1.54 * s, 0.048 * s); g.fillStyle = '#26272a'; g.beginPath(); g.moveTo(1.29 * s, -0.036 * s); g.lineTo(1.36 * s, -0.056 * s); g.lineTo(1.54 * s, -0.056 * s); g.lineTo(1.54 * s, 0.056 * s); g.lineTo(1.36 * s, 0.056 * s); g.lineTo(1.29 * s, 0.036 * s); g.fill(); g.fillStyle = '#e0603a'; g.fillRect(1.43 * s, -0.056 * s, 0.07 * s, 0.112 * s); g.fillStyle = '#e9e8e2'; g.fillRect(1.4 * s, -0.13 * s, 0.018 * s, 0.075 * s); dot(g, 0, 0, 0.1 * s, '#26272a'); dot(g, 0, 0, 0.045 * s, '#d3d2cb'); g.restore();
    const [bx, by, br] = this.btn; dot(g, bx, by, br, this.pressed === 'play' ? '#b5b4ad' : '#e9e8e2'); glyph(g, 'play', st.playing, bx, by, br * 0.36, '#26272a'); dot(g, cx + 1.62 * s, cy + 1.06 * s, 0.024 * s, st.playing ? '#ff7a45' : '#3d271a');
  }
  // 톤암 끌기
  q(x, y) { return [(x - this.cx) / this.s, (y - this.cy) / this.s]; }
  canGrab(x, y) { if (!this.track) return false; const [px, py] = this.q(x, y), a = armOf(this.r), dx = px - PX, dy = py - PY, al = dx * Math.cos(a) + dy * Math.sin(a), off = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)); return al > 0.4 && al < AL + 0.22 && off < Math.max(0.11, (matchMedia('(pointer: coarse)').matches ? 26 : 13) / this.s); }
  grab(x, y, e) { if (!this.canGrab(x, y)) return false; this.drag = { x: e.clientX, y: e.clientY, moved: false, r: this.r, p: 0 }; return true; }
  pull(x, y, e) { const d = this.drag; if (!d) return false; if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 8) return true; d.moved = true; const [px, py] = this.q(x, y), a = Math.atan2(py - PY, px - PX), t = clamp(((BASE - a) + TAU * 2) % TAU, 0, Math.PI / 2), r = Math.sqrt(Math.max(0, PD * PD + AL * AL - 2 * PD * AL * Math.cos(t))); d.r = clamp(r, R_IN, R_REST); d.p = clamp((R_OUT - d.r) / (R_OUT - R_IN), 0, 0.99); this.cb.onSeekHint?.(d.r > R_OUT + 0.08 ? null : d.p, e); this.stage.force = true; return true; }
  drop(cancel) { const d = this.drag; this.drag = null; if (!d) return; this.stage.force = true; this.cb.onSeekHint?.(null); if (!cancel && d.moved && d.r <= R_OUT + 0.08) this.cb.onSeekFrac(d.p, true); }
}

const meter = (x) => clamp((20 * Math.log10(Math.max(1e-6, x)) + 40) / 40), SEG = 30;
export class FlatCassette extends Deck {
  constructor() { super(); this.a = [0, 0]; this.lv = [0, 0]; this.pk = [0, 0]; this.pt = [0, 0]; }
  size(W, H) {
    const top = 34, bot = Math.max(Math.min(150, H * 0.22), Math.min(H * 0.46, this.stage.inset())), ah = H - top - bot, w = this.w = Math.min(W * 0.86, ah / 1.02, 760), x = this.x = (W - w) / 2, y = this.y = top + (ah - w * 1.015) / 2 + w * 0.045; this.fresh = true; const bw = w * 0.3, bh = w * 0.105, by = y + w * 0.82, gap = w * 0.02, L = x + (w - bw * 3 - gap * 2) / 2;
    this.hits = [['prev', () => this.cb.onPrev?.()], ['play', () => this.cb.onToggle()], ['next', () => this.cb.onNext?.()]].map(([id, run], i) => ({ id, run, x: L + i * (bw + gap), y: by, w: bw, h: bh }));
  }
  base(g, W, H) {
    const { x, y, w } = this, k = w / 100, e = 4.5 * k; ground(g, W, H, this.track); rr(g, x - e, y - e, w + e * 2, 101.5 * k, 1.6 * k, '#41464c');
    // 창과 테이프 껍데기
    rr(g, x, y, w, 66 * k, 1.2 * k, '#0f1012'); const T = this.T = { x: x + 5 * k, y: y + 4.3 * k, w: 90 * k, h: 57.4 * k }; rr(g, T.x, T.y, T.w, T.h, 2.6 * k, '#4a4e53');
    g.fillStyle = '#3b3f43'; g.beginPath(); g.moveTo(T.x + 17 * k, T.y + T.h); g.lineTo(T.x + 20 * k, T.y + T.h - 11 * k); g.lineTo(T.x + 70 * k, T.y + T.h - 11 * k); g.lineTo(T.x + 73 * k, T.y + T.h); g.fill(); for (const [a, b] of [[27, 5.2], [63, 5.2], [36, 4], [54, 4]]) dot(g, T.x + a * k, T.y + T.h - b * k, 1.5 * k, '#0f1012');
    for (const [a, b] of [[2.6, 2.6], [87.4, 2.6], [2.6, 54.8], [87.4, 54.8]]) { const px = T.x + a * k, py = T.y + b * k; dot(g, px, py, 1.1 * k, '#a9acad'); g.strokeStyle = '#3a3c3e'; g.lineWidth = 0.35 * k; g.beginPath(); g.moveTo(px - 0.7 * k, py); g.lineTo(px + 0.7 * k, py); g.moveTo(px, py - 0.7 * k); g.lineTo(px, py + 0.7 * k); g.stroke(); }
    // 라벨
    const t = this.track, [bg, fg] = inkOf(t || {}), l = { x: T.x + 5.5 * k, y: T.y + 4 * k, w: 79 * k, h: 40 * k }; g.save(); g.beginPath(); g.roundRect(l.x, l.y, l.w, l.h, 1.4 * k); g.clip(); g.fillStyle = '#ece7da'; g.fillRect(l.x, l.y, l.w, l.h); const y1 = l.y + 13 * k; if (this.im) fit(g, this.im, l.x, y1, l.w, l.h - 13 * k); else { g.fillStyle = bg; g.fillRect(l.x, y1, l.w, l.h); }
    g.fillStyle = '#1b1a18'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; const [wk, mv] = splitTitle(t?.title || 'Study Player'); g.font = `700 ${4.6 * k}px ${COND}`; g.fillText(wrapText(g, t?.composer || t?.artist || '', 60 * k, 1)[0] || '', l.x + 2.6 * k, l.y + 5.4 * k); g.font = `500 ${3.4 * k}px ${LATIN}`; g.fillText(wrapText(g, mv ? `${wk}, ${mv}` : wk, 72 * k, 1)[0] || '', l.x + 2.6 * k, l.y + 10.4 * k); g.textAlign = 'right'; g.font = `700 ${7 * k}px ${COND}`; g.fillText('A', l.x + l.w - 2.6 * k, l.y + 7 * k); if (!this.im) { g.textAlign = 'left'; g.fillStyle = fg; g.font = `600 ${3 * k}px ${COND}`; g.fillText(wrapText(g, t?.album || '', 74 * k, 1)[0] || '', l.x + 2.6 * k, l.y + l.h - 2.4 * k); } g.restore();
    // 감개 판
    const m = this.m = { x: T.x + 17 * k, y: T.y + 19 * k, w: 56 * k, h: 17.4 * k }; g.fillStyle = '#1d1e21'; g.beginPath(); g.roundRect(m.x, m.y, m.w, m.h, m.h / 2); g.fill(); this.hub = [[T.x + 26.5 * k, m.y + m.h / 2], [T.x + 63.5 * k, m.y + m.h / 2]];
    // 계기판
    const Y = y + 68.4 * k; g.fillStyle = '#0e0f11'; g.beginPath(); g.roundRect(x, Y, w, 11 * k, 0.8 * k); g.fill(); this.mt = { x: x + 7 * k, y: Y + 1.9 * k, w: 62 * k, h: 2.5 * k, g: 4.5 * k }; g.fillStyle = '#c9ced1'; g.font = `600 ${2.7 * k}px ${COND}`; g.textBaseline = 'middle'; g.textAlign = 'center'; ['L', 'R'].forEach((c, i) => g.fillText(c, x + 3.8 * k, this.mt.y + this.mt.h / 2 + i * this.mt.g)); this.ct = [x + w - 3 * k, Y + 5.7 * k];
  }
  tick(g, dt, st) {
    const { w, m, T } = this, k = w / 100; if (!m) return; const p = this.track ? clamp(st.progress) : 0, r0 = 5.4 * k, R = 15.6 * k, area = R * R - r0 * r0, rd = [Math.sqrt(r0 * r0 + area * (1 - p * 0.96)), Math.sqrt(r0 * r0 + area * (0.04 + p * 0.96))];
    this.om = lerp(this.om, st.playing ? 1.35 : 0, 1 - Math.exp(-dt * 7)); if (this.om < 0.004) this.om = 0; if (!st.reduceMotion) rd.forEach((r, i) => { this.a[i] = (this.a[i] + this.om / (r / R) * dt) % TAU; });
    g.save(); g.beginPath(); g.roundRect(m.x + 13.6 * k, m.y + 2.6 * k, m.w - 27.2 * k, m.h - 5.2 * k, 0.8 * k); g.clip(); g.fillStyle = '#4b4e52'; g.fillRect(m.x, m.y, m.w, m.h); this.hub.forEach(([hx, hy], i) => { g.fillStyle = '#3a2419'; g.beginPath(); g.arc(hx, hy, rd[i], 0, TAU); g.fill(); g.strokeStyle = 'rgba(255,220,190,.10)'; g.lineWidth = 0.5; for (let r = r0; r < rd[i]; r += 1.5 * k) { g.beginPath(); g.arc(hx, hy, r, 0, TAU); g.stroke(); } }); g.restore();
    this.hub.forEach(([hx, hy], i) => { g.fillStyle = '#0c0d0e'; g.beginPath(); g.arc(hx, hy, 6 * k, 0, TAU); g.fill(); g.save(); g.translate(hx, hy); g.rotate(this.a[i]); g.fillStyle = '#e9e7e0'; g.beginPath(); g.arc(0, 0, 5.3 * k, 0, TAU); g.arc(0, 0, 3.7 * k, 0, TAU, true); g.fill(); for (let j = 0; j < 6; j++) { g.rotate(TAU / 6); g.fillRect(-0.62 * k, -4.2 * k, 1.24 * k, 2.1 * k); } g.restore(); g.fillStyle = '#4b4e52'; g.beginPath(); g.arc(hx, hy, 1.5 * k, 0, TAU); g.fill(); });
    // L·R 눈금: 실제 왼쪽·오른쪽 세기
    const M = this.mt, sw = M.w / SEG; for (let c = 0; c < 2; c++) { const v = st.playing ? meter(st.levels?.[c ? 'r' : 'l'] || 0) : 0; this.lv[c] = v > this.lv[c] ? lerp(this.lv[c], v, 0.6) : Math.max(v, this.lv[c] - dt * 1.15); if (this.lv[c] >= this.pk[c]) { this.pk[c] = this.lv[c]; this.pt[c] = 0.9; } else if ((this.pt[c] -= dt) < 0) this.pk[c] = Math.max(this.lv[c], this.pk[c] - dt * 0.7); const n = Math.round(this.lv[c] * SEG), q = Math.round(this.pk[c] * SEG) - 1; for (let i = 0; i < SEG; i++) { const hot = i >= SEG - 7, on = i < n || (i === q && q > 0); g.fillStyle = hot ? (on ? '#ff5a3a' : '#33191a') : on ? '#7fe3d0' : '#172a29'; g.fillRect(M.x + i * sw, M.y + c * M.g, sw * 0.72, M.h); } }
    this.busy = this.om > 0 || this.pk[0] > 0 || this.pk[1] > 0; g.fillStyle = '#9ff0df'; g.font = `500 ${6 * k}px "SP Mono",monospace`; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(fmtTime(st.time || 0), ...this.ct);
    for (const b of this.hits) { rr(g, b.x, b.y, b.w, b.h, 0.8 * k, this.pressed === b.id ? '#b5b4ad' : '#e9e8e2'); glyph(g, b.id, st.playing, b.x + b.w / 2, b.y + b.h / 2, 2.3 * k, '#26272a'); }
  }
}
