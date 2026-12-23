// 2D 무대: 캔버스 두 장. 아래 장(bg)은 바뀔 때만 한 번 그리고, 위 장(fx)은 움직이는 것만 덧그린다(배터리).
// base는 제너레이터라서 여러 프레임에 나눠 뒷장에 그린 뒤 한꺼번에 바꾼다(그리는 동안 화면이 멈추지 않게).
// 그림(art)이 갖는 것: *base(g, W, H, st) · tick(g, dt, st, time) · key(st)(바뀌면 base를 다시) · fps · busy · hits(누를 곳) · 끌기
import { sunPos } from './weather.js';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const TAU = Math.PI * 2;
export function rng(s) { s = s >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
const rgb = new Map();
const parse = (c) => { let v = rgb.get(c); if (!v) { const n = parseInt(c.slice(1), 16); v = [n >> 16 & 255, n >> 8 & 255, n & 255]; rgb.set(c, v); } return v; };
const hex = (v) => `#${v.map((x) => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a, b, t) => { const p = parse(a), q = parse(b); return hex(p.map((x, i) => lerp(x, q[i], clamp(t)))); };
export const mul = (a, b) => { const p = parse(a), q = parse(b); return hex(p.map((x, i) => x * q[i] / 255)); };
export const alpha = (c, a) => { const p = parse(c); return `rgba(${p[0]},${p[1]},${p[2]},${clamp(a).toFixed(3)})`; };
/** 1차원 매끈한 잡음 */
export function wave1(seed) { const r = rng(seed * 7919 + 13), v = Array.from({ length: 256 }, r); return (x) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return lerp(v[i & 255], v[(i + 1) & 255], s); }; }
export const fbm1 = (n, x, o = 4) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * n(x); x = x * 2.03 + 17.3; a *= 0.5; } return s; };
export const vgrad = (g, y0, y1, stops) => { const q = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([p, c]) => q.addColorStop(p, c)); return q; };

// 해 높이 → 하늘·빛 색
const KEYS = [
  [-14, '#0a1128', '#111d3c', '#24304f', '#3a4568'],
  [-7, '#142247', '#2b3b6b', '#6a5a78', '#4b5278'],
  [-2.5, '#2c3f76', '#7d6590', '#e8895f', '#8a7288'],
  [2, '#4a6da6', '#c99a92', '#fbb871', '#e0ac90'],
  [8, '#5a97c9', '#a9cbdc', '#f6e3bd', '#fbe6cc'],
  [22, '#4b95d1', '#8fc2e6', '#d3e8f2', '#ffffff'],
];
/** {top, mid, hor, light, night} */
export function skyAt(alt, gloom = 0) {
  let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] < alt) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp((alt - a[0]) / (b[0] - a[0])), P = [1, 2, 3, 4].map((k) => mix(a[k], b[k], t)), N = 1 - smooth(-6, 2, alt);
  const gray = mix('#aeb8c0', '#2a3040', N), gd = mix('#8794a0', '#1c2233', N);
  return { top: mix(P[0], gd, gloom * 0.85), mid: mix(P[1], gray, gloom * 0.85), hor: mix(P[2], mix(gray, '#c9d0d4', 0.4 * (1 - N)), gloom * 0.85), light: mix(P[3], mix('#b4bcc4', '#3a4568', N), gloom * 0.7), night: N, gloom, alt };
}
/** 물건 색에 빛을 먹이고, 멀수록 지평선 색으로 */
export const shade = (S, c, haze = 0) => mix(mul(c, S.light), S.hor, haze);
export function paintSky(g, W, hz, S) { g.fillStyle = vgrad(g, 0, hz, [[0, S.top], [0.55, S.mid], [1, S.hor]]); g.fillRect(0, 0, W, hz + 16); }
export function glow(g, x, y, r, c, a) { if (a <= 0) return; const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, alpha(c, a)); q.addColorStop(0.35, alpha(c, a * 0.42)); q.addColorStop(1, alpha(c, 0)); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }

/** 달: frac 밝은 넓이, ang 밝은 쪽 방향(화면 각도) */
export function moonDisc(g, x, y, r, frac, ang, col = '#f6f1df', dark = null, a = 1) {
  g.save(); g.translate(x, y); g.rotate(ang); g.globalAlpha = a;
  if (dark) { g.fillStyle = dark; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); }
  const k = 1 - 2 * frac; g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); g.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0); g.fill();
  // 바다(어두운 무늬): 밝은 쪽에만
  g.clip(); g.rotate(-ang); g.fillStyle = 'rgba(120,120,130,.22)'; for (const [mx, my, mr] of [[-0.35, -0.3, 0.3], [0.1, -0.38, 0.24], [0.36, -0.1, 0.22], [-0.45, 0.12, 0.26], [0.02, 0.12, 0.16]]) { g.beginPath(); g.ellipse(mx * r, my * r, mr * r, mr * r * 0.8, 0.4, 0, TAU); g.fill(); }
  g.restore();
}
/** 화면에서 달의 밝은 쪽이 향하는 각도 */
export function litAngle(m, s) { const R = Math.PI / 180, d = (s.az - m.az) * R, x = Math.cos(s.alt * R) * Math.sin(d), y = Math.sin(s.alt * R) * Math.cos(m.alt * R) - Math.cos(s.alt * R) * Math.sin(m.alt * R) * Math.cos(d); return Math.atan2(-y, x); }

/** 풀잎 한 줄기(밑, 키, 휨) */
export function blade(g, x, y, h, bend, w, c) { g.fillStyle = c; g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x - w * 0.4 + bend * 0.25, y - h * 0.6, x + bend, y - h); g.quadraticCurveTo(x + w * 0.7 + bend * 0.3, y - h * 0.55, x + w, y); g.fill(); }
/** 떨어지고 떠다니는 것들(비·눈·꽃잎·반딧불) */
export class Bits {
  constructor(n, seed = 5) { const r = rng(seed); this.p = Array.from({ length: n }, () => [r(), r(), r(), r()]); }
  rain(g, W, H, t, amt, wind = 0.1, col = 'rgba(220,232,245,.42)') { const n = Math.round(this.p.length * clamp(amt)); g.strokeStyle = col; g.lineWidth = 1.1; g.beginPath(); for (let i = 0; i < n; i++) { const [a, b, c] = this.p[i], v = 1.25 + c * 0.8, y = ((b + t * v) % 1.12 - 0.06) * H, l = 13 + c * 20, x = ((a + wind * (y / H) + 1) % 1) * W; g.moveTo(x, y); g.lineTo(x + wind * l, y + l); } g.stroke(); }
  splash(g, W, y0, y1, t, amt, col = 'rgba(225,236,246,.5)') { const n = Math.round(this.p.length * 0.4 * clamp(amt)); g.strokeStyle = col; g.lineWidth = 1; for (let i = 0; i < n; i++) { const [a, b, c, d] = this.p[i], ph = (t * (0.9 + c * 0.5) + d) % 1, k = Math.floor(t * (0.9 + c * 0.5) + d), x = ((a + k * 0.377) % 1) * W, q = (b + k * 0.61) % 1, y = lerp(y0, y1, q); g.globalAlpha = 1 - ph; g.beginPath(); g.ellipse(x, y, (2 + ph * 14) * (0.4 + q), (0.7 + ph * 4) * (0.4 + q), 0, 0, TAU); g.stroke(); } g.globalAlpha = 1; }
  snow(g, W, H, t, amt, wind = 0.1) { const n = Math.round(this.p.length * clamp(amt)); g.fillStyle = 'rgba(248,251,255,.92)'; g.beginPath(); for (let i = 0; i < n; i++) { const [a, b, c, d] = this.p[i], s = 0.8 + c * c * 2.6, y = ((b + t * (0.035 + c * 0.05)) % 1.04 - 0.02) * H, x = ((a + Math.sin(t * 0.5 + d * 9) * 0.012 + t * wind * 0.05 * (0.5 + c)) % 1 + 1) % 1 * W; g.moveTo(x + s, y); g.arc(x, y, s, 0, TAU); } g.fill(); }
  leaves(g, W, H, t, cols, { s = 5, fall = 0.05, wind = 0.35, round = false } = {}) { this.p.forEach(([a, b, c, d], i) => { const y = ((b + t * fall * (0.6 + c)) % 1.1 - 0.05) * H, x = (((a + t * wind * 0.07 * (0.6 + d) + Math.sin(t * 0.9 + d * 20) * 0.015) % 1.1) + 1.1) % 1.1 * W - W * 0.05, q = t * (0.8 + c) + d * 20, z = s * (0.55 + c * 0.75); g.save(); g.translate(x, y); g.rotate(q * 0.6); g.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(q))); g.fillStyle = cols[i % cols.length]; g.beginPath(); if (round) g.ellipse(0, 0, z, z * 0.68, 0, 0, TAU); else { g.moveTo(-z, 0); g.quadraticCurveTo(0, -z * 0.8, z, 0); g.quadraticCurveTo(0, z * 0.8, -z, 0); } g.fill(); g.restore(); }); }
  flies(g, W, y0, y1, t, k = 1) { for (const [a, b, c, d] of this.p) { const on = Math.pow(Math.max(0, Math.sin(t * (0.7 + c) + d * 30)), 3) * k; if (on < 0.04) continue; const x = (a + Math.sin(t * 0.17 + d * 12) * 0.03) * W, y = lerp(y0, y1, b) + Math.sin(t * 0.4 + a * 20) * 12; glow(g, x, y, 13, '#d8f27a', on * 0.55); g.fillStyle = `rgba(244,255,190,${on.toFixed(2)})`; g.beginPath(); g.arc(x, y, 1.7, 0, TAU); g.fill(); } }
}
export function starField(g, W, H, n, seed, k = 1) { const r = rng(seed); for (let i = 0; i < n; i++) { const s = Math.pow(r(), 5) * 1.5 + 0.45; g.globalAlpha = (0.35 + r() * 0.65) * k; g.fillStyle = r() < 0.2 ? '#ffe9cf' : '#eef3ff'; g.beginPath(); g.arc(r() * W, r() * H, s, 0, TAU); g.fill(); } g.globalAlpha = 1; }
export { sunPos };

export class FlatStage {
  constructor(root, cb, art) {
    this.root = root; this.art = art; this.cb = art.cb = cb; art.stage = this; this.time = 40; this.acc = 0; this.dirty = true;
    this.el = document.createElement('div'); this.el.className = 'flat'; this.el.innerHTML = '<canvas></canvas><canvas></canvas>'; [this.bg, this.fx] = this.el.children; root.prepend(this.el);
    this.ro = new ResizeObserver(() => { this.dirty = true; }); this.ro.observe(root); this.over = art.sharp ? ['np', 'su'].map((i) => document.getElementById(i)).filter(Boolean) : []; for (const e of this.over) this.ro.observe(e); this.bind();
    if (art.sharp) Promise.all(['700 20px "SP Cond"', '600 20px "SP Latin"', '600 20px "SP Plex KR"', '500 20px "SP Mono"'].map((f) => document.fonts?.load(f, 'A가1'))).then(() => { this.dirty = true; }, () => {});
  }
  bind() {
    const at = (e) => { const r = this.el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, A = this.art, hit = (e) => { const [x, y] = at(e); return (A.hits || []).find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null; };
    this.el.addEventListener('pointerdown', (e) => { if (e.button) return; const b = hit(e); if (b) { this.down = b.id; A.pressed = b.id; this.el.setPointerCapture?.(e.pointerId); this.force = true; return; } if (A.grab?.(...at(e), e)) this.el.setPointerCapture?.(e.pointerId); });
    this.el.addEventListener('pointermove', (e) => { if (A.pull?.(...at(e), e)) return; if (e.pointerType === 'mouse' && !this.down) this.el.style.cursor = hit(e) ? 'pointer' : A.canGrab?.(...at(e)) ? 'grab' : ''; });
    this.el.addEventListener('pointerup', (e) => { if (this.down) { const id = this.down, b = hit(e); this.down = A.pressed = null; this.force = true; if (b?.id === id) b.run(); return; } A.drop?.(false); });
    this.el.addEventListener('pointercancel', () => { this.down = A.pressed = null; this.force = true; A.drop?.(true); });
  }
  /** 아래에 겹친 글자(곡 제목, 순공)가 차지한 높이 */
  inset() { const b = this.root.getBoundingClientRect().bottom; let y = b; for (const e of this.over) { const r = e.getBoundingClientRect(); if (r.height > 4) y = Math.min(y, r.top); } return b - y + (y < b ? 16 : 0); }
  resize() {
    const W = this.W = Math.max(1, this.root.clientWidth), H = this.H = Math.max(1, this.root.clientHeight), d = this.dpr = Math.min(2, devicePixelRatio || 1), f = this.fd = this.art.sharp ? d : Math.min(1.5, d);
    this.bg.width = Math.round(W * d); this.bg.height = Math.round(H * d); this.fx.width = Math.round(W * f); this.fx.height = Math.round(H * f); this.art.size?.(W, H); this.k = null; this.dirty = false; this.force = true;
  }
  setOptions(o) { this.art.setOptions?.(o); this.force = true; }
  setTrack(t) { this.art.setTrack?.(t); this.k = null; this.force = true; }
  sceneName() { return ''; }
  frame(dt, st) {
    this.acc += Math.max(0, dt); const A = this.art, deck = A.busy !== undefined; this.still = !!st.reduceMotion;
    const key = `${st.playing}|${st.ambient ? st.ambient.active().join() : ''}|${deck ? Math.floor(st.time || 0) : ''}`; if (key !== this.key) { this.key = key; this.wake = deck ? 0.6 : 3; }
    this.wake = (this.wake || 0) - dt;
    if (!this.dirty && !this.force) { if (this.acc < 0.92 / A.fps) return; if ((deck ? !A.busy && !st.playing : this.still) && this.wake <= 0 && this.acc < (deck ? 1e9 : 10)) return; }
    const d = Math.min(0.12, this.acc), must = this.force || this.dirty; this.acc = 0; this.force = false; if (!this.still) this.time += d;
    if (this.dirty) this.resize();
    const k = A.key?.(st) ?? ''; if (k !== this.k) { this.k = k; this.job = this.bake(st); if (!this.shown) this.time0 = performance.now(); }
    if (this.job) { this.force = true; const t0 = performance.now(), lim = this.shown ? 7 : 40; while (performance.now() - t0 < lim) if (this.job.next().done) { this.job = null; if (!this.shown) { this.shown = true; this.el.classList.add('ready'); } break; } if (!this.shown) return; }
    if (A.step && !A.step(d, st) && !must) return; // 움직임은 CSS로 하고, 그림이 달라졌을 때만 다시 그리는 무대
    const g = this.fx.getContext('2d'); g.setTransform(this.fd, 0, 0, this.fd, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, this.W, this.H); A.tick(g, d, st, this.time);
  }
  *bake(st) {
    const c = this.back ||= document.createElement('canvas'); c.width = this.bg.width; c.height = this.bg.height; const g = c.getContext('2d'); g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const it = this.art.base(g, this.W, this.H, st); if (it?.next) yield* it; const b = this.bg.getContext('2d'); b.setTransform(1, 0, 0, 1, 0, 0); b.clearRect(0, 0, c.width, c.height); b.drawImage(c, 0, 0); this.art.baked?.(); if (this.shown) c.width = 1;
  }
  destroy() { this.ro.disconnect(); this.el.remove(); this.dead = true; }
}
