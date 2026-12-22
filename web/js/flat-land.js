// 2D 풍경의 붓: 원근 투영(View), 땅·물(세로줄 그리기), 구름(덩어리와 빛), 집(상자), 나무.
// 그림은 2D 캔버스에 그리지만 자리는 모두 3차원 좌표에서 투영한다. 그래서 가까운 것이 크고, 겹치고, 멀수록 흐려진다.
import { clamp, lerp, smooth, TAU, rng, alpha } from './flat.js';

const NT = new Float32Array(65536); { const r = rng(90210); for (let i = 0; i < 65536; i++) NT[i] = r(); }
/** 빠른 2차원 잡음(표에서 읽는다) */
export function n2(x, y) { const i = Math.floor(x), j = Math.floor(y), f = x - i, h = y - j, u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h), a = i & 255, b = (i + 1) & 255, c = (j & 255) << 8, d = ((j + 1) & 255) << 8; const p = NT[a + c], q = NT[a + d]; return p + (NT[b + c] - p) * u + (q + (NT[b + d] - q) * u - p - (NT[b + c] - p) * u) * v; }
export function f2(x, y, o = 5) { let s = 0, a = 0.5; for (let k = 0; k < o; k++) { s += a * n2(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; } return s; }
export const RGB = (c) => { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const css = (c, a = 1) => (a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`);
export const mx = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const ml = (a, b) => [a[0] * b[0] / 255, a[1] * b[1] / 255, a[2] * b[2] / 255];
export const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

/** 보는 눈: 방위 az(도), 눈높이 eye, 세로 화각 fov, 지평선 자리 hz */
export class View {
  constructor(W, H, { az = 0, eye = 2, fov = 40, hz = H / 2, x = 0, z = 0 }) { Object.assign(this, { W, H, az, eye, hz, x, z }); this.f = H / 2 / Math.tan(fov * Math.PI / 360); const a = az * Math.PI / 180; this.s = Math.sin(a); this.c = Math.cos(a); }
  /** 앞으로 얼마나 떨어졌나 */
  depth(x, z) { return (x - this.x) * this.s - (z - this.z) * this.c; }
  p(x, y, z) { const dx = x - this.x, dz = z - this.z, d = Math.max(0.05, dx * this.s - dz * this.c), r = dx * this.c + dz * this.s; return [this.W / 2 + this.f * r / d, this.hz - this.f * (y - this.eye) / d, d]; }
  /** 화면 x와 거리 → 땅의 자리 */
  at(sx, d) { const r = (sx - this.W / 2) / this.f * d; return [this.x + d * this.s + r * this.c, this.z - d * this.c + r * this.s]; }
  /** 하늘의 방위·고도(도) → 화면 */
  sky(az, alt) { const a = (az - this.az) * Math.PI / 180, e = alt * Math.PI / 180, c = Math.cos(e) * Math.cos(a); if (c < 0.05) return null; return [this.W / 2 + this.f * Math.cos(e) * Math.sin(a) / c, this.hz - this.f * Math.sin(e) / c]; }
}

/** 땅과 물. 화면 세로줄마다 먼 고리부터 칠한다. bands로 나눠 사이사이에 물건을 끼운다.
 *  o: h(x,z) 높이, paint(x,z,h,nx,ny,nz,d) → [r,g,b], field(x,z,h) 물가까지의 값(음수 = 물, 없으면 높이 − level), d0·d1 거리, rings, cuts 나눌 거리들(먼 것부터) */
export function* land(V, o) {
  const step = 3, nc = Math.ceil(V.W / step) + 2, nr = o.rings || 200, D = new Float32Array(nr + 1), Y = new Float32Array((nr + 1) * nc), HH = new Float32Array((nr + 1) * nc), C = new Uint8ClampedArray((nr + 1) * nc * 3), WT = new Float32Array((nr + 1) * nc), lv = o.level || 0, fld = o.field || ((x, z, h) => h - lv), XZ = new Float32Array((nr + 1) * nc * 2);
  for (let i = 0; i <= nr; i++) { const d = D[i] = o.d0 * Math.pow(o.d1 / o.d0, i / nr); for (let j = 0; j < nc; j++) { const k = i * nc + j, [x, z] = V.at(j * step, d), h = o.h(x, z); XZ[k * 2] = x; XZ[k * 2 + 1] = z; HH[k] = h; } if (i % 8 === 7) yield; }
  for (let i = 0; i <= nr; i++) { for (let j = 0; j < nc; j++) { const k = i * nc + j, x = XZ[k * 2], z = XZ[k * 2 + 1], h = HH[k], a = i < nr ? k + nc : k - nc, b = j < nc - 1 ? k + 1 : k - 1; const ux = XZ[b * 2] - x, uy = HH[b] - h, uz = XZ[b * 2 + 1] - z, vx = XZ[a * 2] - x, vy = HH[a] - h, vz = XZ[a * 2 + 1] - z; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; } const L = Math.hypot(nx, ny, nz) || 1; const c = o.paint(x, z, Math.max(h, lv), nx / L, ny / L, nz / L, D[i]); WT[k] = fld(x, z, h); C[k * 3] = c[0]; C[k * 3 + 1] = c[1]; C[k * 3 + 2] = c[2]; Y[k] = V.hz - V.f * ((WT[k] < 0 ? lv : Math.max(lv, h)) - V.eye) / D[i]; } if (i % 8 === 7) yield; }
  const W = Math.ceil(V.W), cuts = [...o.cuts, 0]; let hi = nr;
  for (const cut of cuts) {
    let lo = hi; while (lo > 0 && D[lo - 1] >= cut) lo--; if (cut === 0) lo = 0; const top = Math.max(0, Math.floor(Math.min(...Y.subarray(lo * nc, (hi + 1) * nc))) - 1), rows = Math.ceil(V.H) - top; let land_ = null, water = null;
    if (rows > 0) { const im = new ImageData(W, rows), wa = new ImageData(W, rows), P = im.data, Q = wa.data; let anyW = false;
      for (let sx = 0; sx < W; sx++) { const j = Math.floor(sx / step), t = sx / step - j;
        for (let i = hi; i > lo; i--) { const a = i * nc + j, b = a - nc, y0 = lerp(Y[a], Y[a + 1], t) - top, y1 = i - 1 === 0 && lo === 0 ? rows : lerp(Y[b], Y[b + 1], t) - top; if (y1 <= y0) continue; const wa_ = lerp(WT[a], WT[a + 1], t), wb = lerp(WT[b], WT[b + 1], t), s = Math.max(0, Math.floor(y0)), e = Math.min(rows, Math.ceil(y1)), r0 = lerp(C[a * 3], C[a * 3 + 3], t), g0 = lerp(C[a * 3 + 1], C[a * 3 + 4], t), b0 = lerp(C[a * 3 + 2], C[a * 3 + 5], t), r1 = lerp(C[b * 3], C[b * 3 + 3], t), g1 = lerp(C[b * 3 + 1], C[b * 3 + 4], t), b1 = lerp(C[b * 3 + 2], C[b * 3 + 5], t);
          for (let y = s; y < e; y++) { const q = (y * W + sx) * 4, cov = y < y0 ? y + 1 - y0 : 1, k = clamp((y + 0.5 - y0) / (y1 - y0)); if (wa_ + (wb - wa_) * k < 0) { anyW = true; Q[q + 3] = Math.max(Q[q + 3], cov * 255); if (cov === 1) P[q + 3] = 0; } else { if (cov < 1 && P[q + 3]) { P[q] = lerp(P[q], r0, cov); P[q + 1] = lerp(P[q + 1], g0, cov); P[q + 2] = lerp(P[q + 2], b0, cov); } else { P[q] = r0 + (r1 - r0) * k; P[q + 1] = g0 + (g1 - g0) * k; P[q + 2] = b0 + (b1 - b0) * k; P[q + 3] = cov * 255; } Q[q + 3] = Q[q + 3] * (1 - cov); } } }
        if (sx % 160 === 159) yield; }
      const mk = (d) => { const c = canvas(W, rows); c.getContext('2d').putImageData(d, 0, 0); return c; }; land_ = mk(im); if (anyW) water = mk(wa); }
    yield { near: cut, far: D[hi], land: land_, water, top }; hi = lo; if (hi <= 0) break;
  }
}
/** 물 칠하기: 지금까지 그린 것을 지평선에서 뒤집어 가로줄마다 흔들고, 물 색과 물결을 얹는다.
 *  far·deep 색, wob 흔들림, amt 비침, rip 물결 [밝은색, 어두운색, 세기], scale 물결 크기(1m의 배수) */
export function water(g, V, top, o) {
  const src = g.canvas, d = src.width / V.W, c = canvas(V.W * d, (V.H - top) * d), q = c.getContext('2d'); q.setTransform(d, 0, 0, d, 0, -top * d); const hz = V.hz, st = 1.5;
  q.fillStyle = css(o.far); q.fillRect(0, top, V.W, V.H - top);
  for (let y = Math.max(top, hz); y < V.H; y += st) { const e = y - hz, D = V.f * V.eye / Math.max(1, e), sy = hz - e * (o.squash || 1) - 1; if (sy < 0) break; const amp = clamp(e / 60, 0.15, 7) * o.wob, dx = (n2(D * 0.9 / (o.dep || o.scale || 1) + 3, 7) - 0.5) * amp * 5 + (n2(y * 0.7, 2) - 0.5) * amp * 3; q.drawImage(src, 0, sy * d, V.W * d, st * d, dx, y, V.W, st + 0.7); }
  const G = q.createLinearGradient(0, Math.max(top, hz), 0, V.H); for (let i = 0; i <= 6; i++) { const t = i / 6, e = 1 + t * (V.H - hz), ang = Math.atan(e / V.f), fr = clamp(0.06 + 1.1 * Math.pow(1 - Math.sin(ang), 5.5)); G.addColorStop(t, css(mx(o.deep, o.far, fr * 0.6), clamp(1 - fr * o.amt - 0.02, 0, 0.94))); } q.fillStyle = G; q.fillRect(0, top, V.W, V.H - top);
  // 물결: 가까울수록 길고 굵게
  if (o.rip) { const R = rng(41), [hiC, loC, k] = o.rip, y0 = Math.max(top, hz) + 1; for (let i = 0; i < 900; i++) { const t = Math.pow(R(), 1.7), y = lerp(y0, V.H, t), e = y - hz, w = (3 + R() * 9) * (o.scale || 1) * e / V.eye * 0.34 + 2, h = clamp(e * 0.012, 0.35, 2.6) * (0.5 + R() * 0.8), x = R() * V.W, up = R() < 0.55; q.fillStyle = css(up ? hiC : loC, k * (0.15 + R() * 0.5)); q.beginPath(); q.moveTo(x - w, y); q.quadraticCurveTo(x - w * 0.2, y - h * 1.5, x + w, y + h * 0.2); q.quadraticCurveTo(x + w * 0.2, y + h * 0.8, x - w, y); q.fill(); } }
  o.over?.(q); g.drawImage(c, 0, top, V.W, V.H - top); return c;
}

/** 땅과 물건을 투명한 장에 먼 것부터 모으고(물 자리는 뚫어 둔다), 하늘과 함께 물에 비춘 다음 그 위에 얹는다.
 *  begin(b): 물건을 그릴 캔버스를 받음, until(D): D보다 먼 물건 그리기, wo: 물(없으면 땅만) */
export function* stack(g, V, lo, begin, until, wo) {
  const d = g.canvas.width / V.W, c = canvas(g.canvas.width, g.canvas.height), b = c.getContext('2d'); b.setTransform(d, 0, 0, d, 0, 0); begin(b);
  for (const it of land(V, lo)) { if (!it) { yield; continue; } if (it.land) b.drawImage(it.land, 0, it.top); if (it.water) { b.globalCompositeOperation = 'destination-out'; b.drawImage(it.water, 0, it.top); b.globalCompositeOperation = 'source-over'; } yield; yield* until(it.near); }
  if (wo) { g.drawImage(c, 0, 0, V.W, V.H); yield; water(g, V, Math.floor(V.hz), wo); yield; } g.drawImage(c, 0, 0, V.W, V.H); c.width = 1;
}
/** 땅에 지는 그림자(이미 칠한 땅 위에만) */
export function shadow(g, x, y, rx, ry, a) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(18,22,36,${a})`; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill(); g.globalCompositeOperation = 'source-over'; }
/** 물·땅 평면에 무늬를 낮은 해상도로 칠한다. fn(x, z, d) → [r,g,b,a]|null. y0~y1 화면 높이, lev 평면 높이 */
export function plane(g, V, y0, y1, fn, lev = 0, q = 3) { const w = Math.ceil(V.W / q), h = Math.max(1, Math.ceil((y1 - y0) / q)), c = canvas(w, h), k = c.getContext('2d'), im = k.createImageData(w, h), P = im.data; for (let y = 0; y < h; y++) { const e = y0 + (y + 0.5) * q - V.hz; if (e < 0.5) continue; const D = V.f * (V.eye - lev) / e; for (let x = 0; x < w; x++) { const [X, Z] = V.at((x + 0.5) * q, D), v = fn(X, Z, D); if (!v || v[3] <= 0) continue; const i = (y * w + x) * 4; P[i] = v[0]; P[i + 1] = v[1]; P[i + 2] = v[2]; P[i + 3] = v[3] * 255; } } k.putImageData(im, 0, 0); g.drawImage(c, 0, y0, w * q, h * q); }

/** 먼 산줄기: 능선 아래로 골짜기 그늘을 넣는다. prof(화면 x) → 높이(px) */
export function mountain(g, V, prof, base, lit, dark, haze, seed, sunX) {
  const W = Math.ceil(V.W), T = new Float32Array(W + 2); let m = 1e9; for (let x = 0; x <= W + 1; x++) { T[x] = V.hz - prof(x); m = Math.min(m, T[x]); } const top = Math.max(0, Math.floor(m)), h = Math.max(1, Math.ceil(V.hz + 3) - top), c = canvas(W, h), q = c.getContext('2d'), im = q.createImageData(W, h), P = im.data, z = 5 / Math.max(20, V.hz - m);
  for (let x = 0; x < W; x++) { const sl = (T[Math.min(W, x + 3)] - T[Math.max(0, x - 3)]) / 6 * (sunX < x ? 1 : -1); for (let y = Math.max(0, Math.floor(T[x]) - top); y < h; y++) { const dy = y + top - T[x], u = x * z * 0.55 + seed * 9, v = dy * z * 0.24, r = Math.abs(n2(u + f2(u * 0.5, v + 4, 2) * 1.6 + dy * z * 0.3, v * 0.6) * 2 - 1), r2 = Math.abs(n2(u * 2.7 - dy * z * 0.5, v * 1.7 + 3) * 2 - 1), s = clamp(0.5 + sl * 0.5 + (r - 0.45) * 0.55 + (r2 - 0.45) * 0.28), col = mx(mx(dark, lit, s), haze, clamp(base + (1 - base) * 0.75 * smooth(0, V.hz - T[x] + 1, dy) ** 1.6)), i = (y * W + x) * 4; P[i] = col[0]; P[i + 1] = col[1]; P[i + 2] = col[2]; P[i + 3] = 255 * clamp(y + top + 1 - T[x]); } }
  q.putImageData(im, 0, 0); g.drawImage(c, 0, top, W, h);
}

/** 입체 나무. 가지를 3차원으로 뻗고 잎 뭉치를 공처럼 빛을 받게 칠한다. o: h 키, bark, cols[밝은, 중간, 어두운], leaf 잎 크기(키의 배수), n 뭉치마다 잎 수, sun [-1..1 왼오, 위, 앞], spread, levels, lean, droop, bare, snow */
export function* tree(g, x, y, o) {
  const R = rng(o.seed || 7), seg = [], tip = [], H = o.h, L = o.sun || [-0.6, 0.7, 0.35], lv = o.levels || 6;
  const go = (p, dir, len, r, k) => { let q = p, d = dir; const n = 3; for (let i = 0; i < n; i++) { d = [d[0] + (R() - 0.5) * 0.3, d[1] + (R() - 0.5) * 0.24 - (o.droop || 0) * 0.05 * (lv - k), d[2] + (R() - 0.5) * 0.3]; const m = Math.hypot(...d); d = d.map((v) => v / m); const e = [q[0] + d[0] * len / n, q[1] + d[1] * len / n, q[2] + d[2] * len / n]; seg.push([q, e, r * (1 - i / n * 0.3), r * (1 - (i + 1) / n * 0.3)]); q = e; if (k <= 2) tip.push([...q, k]); } if (!k) return; const c = k >= lv - 1 ? 3 : R() < 0.4 ? 3 : 2, tw = R() * TAU; for (let i = 0; i < c; i++) { const a = tw + i / c * TAU + (R() - 0.5) * 0.7, s = (o.spread || 0.62) * (0.75 + R() * 0.5), ax = Math.cos(a), az = Math.sin(a); go(q, [d[0] + ax * s, d[1] * 0.9 + 0.08, d[2] + az * s], len * (0.7 + R() * 0.16), r * (c === 3 ? 0.6 : 0.68), k - 1); } };
  go([0, 0, 0], [o.lean || 0, 1, 0], H * (o.trunk || 0.27), H * (o.thick || 0.03), lv); yield;
  let mxY = 0; for (const t of tip) mxY = Math.max(mxY, t[1]); const K = H / mxY, X = (p) => x + p[0] * K, Y = (p) => y - p[1] * K + p[2] * K * 0.12; let cx = 0, cy = 0; for (const t of tip) { cx += t[0] / tip.length; cy += t[1] / tip.length; } const rad = Math.max(...tip.map((t) => Math.hypot(t[0] - cx, t[1] - cy, t[2]))); g.lineCap = 'round'; const bark = RGB(o.bark), lt = RGB(o.light || '#ffffff');
  const limb = (f) => { for (const [a, b, r0, r1] of seg) { if (f(a, b)) continue; const w = Math.max(0.5, (r0 + r1) * K), sh = clamp(0.55 + (b[2] / rad) * 0.25); g.strokeStyle = css(ml(bark, [255 * sh + 20, 255 * sh + 18, 255 * sh + 22])); g.lineWidth = w; g.beginPath(); g.moveTo(X(a), Y(a)); g.lineTo(X(b), Y(b)); g.stroke(); if (w > 2.4) { g.strokeStyle = css(ml(bark, lt), 0.55); g.lineWidth = w * 0.3; const s = Math.sign(L[0]) * w * 0.27; g.beginPath(); g.moveTo(X(a) + s, Y(a)); g.lineTo(X(b) + s, Y(b)); g.stroke(); } if (o.snow && Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) * 0.5) { g.strokeStyle = o.snow; g.lineWidth = Math.max(0.8, w * 0.5); g.beginPath(); g.moveTo(X(a), Y(a) - w * 0.4); g.lineTo(X(b), Y(b) - w * 0.4); g.stroke(); } } };
  { const w = H * (o.thick || 0.03) * 2.2; g.fillStyle = css(ml(bark, [170, 165, 170])); g.beginPath(); g.moveTo(x - w * 1.35, y + w * 0.25); const ln = (o.lean || 0) * w * 0.7; g.quadraticCurveTo(x - w * 0.55, y - w * 0.1, x - w * 0.3 + ln, y - w * 0.7); g.lineTo(x + w * 0.3 + ln, y - w * 0.7); g.quadraticCurveTo(x + w * 0.55, y - w * 0.1, x + w * 1.45, y + w * 0.3); g.fill(); }
  if (o.bare) { limb(() => false); return tip.map((t) => [X(t), Y(t)]); }
  const cols = o.cols.map(RGB), sz = H * (o.leaf || 0.012), n = o.n || 14, puff = H * (o.puff || 0.05), leaves = []; for (const t of tip) { if (o.thin && R() < o.thin) continue; for (let i = 0; i < n; i++) { const a = R() * TAU, b = Math.acos(2 * R() - 1), r = Math.pow(R(), 0.45), nx = Math.sin(b) * Math.cos(a), ny = Math.cos(b), nz = Math.sin(b) * Math.sin(a), gx = (t[0] - cx) / rad, gy = (t[1] - cy) / rad, gz = t[2] / rad; const li = clamp(0.42 + 0.34 * (nx * L[0] + ny * L[1] + nz * L[2]) * r + 0.4 * (gx * L[0] + gy * L[1] + gz * L[2]) + 0.1 * gz + (R() - 0.5) * 0.24); leaves.push([x + t[0] * K + nx * r * puff, y - t[1] * K + t[2] * K * 0.12 - ny * r * puff * 0.85, t[2] * K + nz * r * puff, li, R()]); } } leaves.sort((a, b) => a[2] - b[2]); yield;
  let cnt = 0; const draw = (from, to) => { for (let i = from; i < to; i++) { const [lx, ly, , li, q] = leaves[i], s = sz * (0.65 + q * 0.7); g.fillStyle = css(li < 0.5 ? mx(cols[2], cols[1], li * 2) : mx(cols[1], cols[0], li * 2 - 1)); g.beginPath(); g.ellipse(lx, ly, s, s * (0.5 + q * 0.3), q * 9, 0, TAU); g.fill(); } }; const mid = Math.floor(leaves.length * 0.34);
  for (let i = 0; i < mid; i += 500, cnt++) { draw(i, Math.min(mid, i + 500)); yield; } limb(() => false); for (let i = mid; i < leaves.length; i += 500) { draw(i, Math.min(leaves.length, i + 500)); yield; } return tip.map((t) => [X(t), Y(t)]);
}
/** 침엽수: 층마다 바늘 가지를 붓질로. lit·dark 색(배열), snow 색|null */
export function conifer(g, x, y, h, lit, dark, snow, R, side = -1) {
  const n = Math.round(clamp(h / 7, 6, 26)), w = h * (0.2 + R() * 0.05); g.fillStyle = css(mx(dark, [30, 24, 20], 0.4)); g.fillRect(x - h * 0.011, y - h * 0.12, h * 0.022, h * 0.13);
  for (let i = 0; i < n; i++) { const t = i / n, yy = y - h * (0.07 + t * 0.86), ww = w * Math.pow(1 - t, 0.85) * (0.8 + R() * 0.4), dr = h * 0.055 * (1 - t * 0.4), m = Math.max(3, Math.round(ww / Math.max(1.6, h * 0.018))); for (let s = -1; s <= 1; s += 2) { for (let j = 0; j < m; j++) { const u = (j + R() * 0.8) / m, px = x + s * ww * u, L = ww * 0.2 + dr * 0.7; g.fillStyle = css(mx(dark, lit, clamp((s === side ? 0.62 : 0.2) + (R() - 0.5) * 0.4 + t * 0.12))); g.beginPath(); g.moveTo(px - s * L * 0.7, yy - dr * (0.9 - u * 0.4)); g.lineTo(px + s * L * 0.55, yy + dr * u * 0.7 + R() * 1.5); g.lineTo(px - s * L * 0.2, yy + dr * 0.8); g.fill(); } if (snow) for (let j = 0; j < Math.max(2, m * 0.5); j++) { const u = 0.12 + R() * 0.86, px = x + s * ww * u, L = ww * 0.17 + dr * 0.5; g.fillStyle = css(mx(snow, mx(snow, dark, 0.45), s === side ? R() * 0.3 : 0.35 + R() * 0.4), 0.94); g.beginPath(); g.moveTo(px - s * L, yy - dr * (1 - u * 0.45)); g.quadraticCurveTo(px, yy - dr * 0.7, px + s * L * 0.62, yy + dr * (u * 0.55 - 0.02)); g.quadraticCurveTo(px + s * L * 0.1, yy + dr * 0.12, px - s * L, yy - dr * (1 - u * 0.45)); g.fill(); } } }
  g.fillStyle = css(snow || lit); g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + h * 0.012, y - h * 0.91); g.lineTo(x - h * 0.012, y - h * 0.91); g.fill();
}
/** 둥근 숲 나무 하나(멀리 보이는 것): 어두운 밑, 중간, 해 받는 위 */
export function bush(g, x, y, s, lit, mid, dark, R, side = -1) { g.fillStyle = css(dark); g.beginPath(); g.ellipse(x, y - s * 0.5, s * 0.52, s * 0.54, 0, 0, TAU); g.fill(); const n = s < 9 ? 5 : s < 16 ? 11 : s < 38 ? 26 : 64, k = s < 9 ? 0.22 : s < 16 ? 0.15 : s < 38 ? 0.1 : 0.058; for (let i = 0; i < n; i++) { const a = R() * TAU, r = Math.sqrt(R()) * 0.52, dx = Math.cos(a) * r, dy = Math.sin(a) * r, li = clamp(0.42 + dx * side * 0.55 - dy * 0.95 + (R() - 0.5) * 0.45), c = li < 0.5 ? mx(dark, mid, li * 2) : mx(mid, lit, li * 2 - 1); g.fillStyle = css(c); g.beginPath(); g.ellipse(x + dx * s, y - s * 0.55 + dy * s, s * k * (0.8 + R() * 0.7), s * k * (0.6 + R() * 0.4), R() * 3, 0, TAU); g.fill(); } }
export { alpha };
