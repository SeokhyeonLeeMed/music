// 2D 지금 서울: 응봉산에서 내려다본 한강. 땅·강·건물·다리·길의 자리는 3D와 같은 배치(seoulPlan)를 원근 투영해 그린다.
// 해·달·별의 방위와 고도, 두 타워의 높이와 굵기 비례도 3D와 같은 값이다.
import { clamp, lerp, smooth, TAU, rng, mix, alpha, vgrad, skyAt, shade, paintSky, glow, moonDisc, litAngle, Bits } from './flat.js';
import { View, stack, mountain, bush, f2, n2, RGB, css, mx, ml } from './flat-land.js';
import { clouds } from './flat-cloud.js';
import { seoulPlan } from './world-seoul.js';
import { weather, sunPos, describe } from './weather.js';
import { moonNow, planetsNow, starsNow, refract } from './sky-real.js';

const OFF = { west: 263 - 274.8, east: 123.2 - 121.8 };
const WOOD = { spring: ['#8aa052', '#6c8440', '#3f5528'], summer: ['#5f8a48', '#3f6b36', '#244a26'], autumn: ['#d08f3c', '#a85c26', '#5e3018'], winter: ['#8f7f68', '#6a5b49', '#41372e'] };
const FRONT = { spring: ['#f8dc5a', '#eec22a', '#b98d14'], summer: ['#6b9a4c', '#3d6d35', '#1d3f22'], autumn: ['#dd8a34', '#a84f1e', '#552611'], winter: ['#a08e74', '#6d5b48', '#3b3029'] };
const season = (m) => (m === 12 || m <= 2 ? 'winter' : m <= 4 ? 'spring' : m <= 9 ? 'summer' : 'autumn');
const LOTTE = [[0, 1], [0.12, 1], [0.24, 0.985], [0.36, 0.95], [0.48, 0.87], [0.58, 0.775], [0.68, 0.665], [0.77, 0.56], [0.85, 0.455], [0.905, 0.385], [0.95, 0.335], [1, 0.29]];
const lotte = (v) => { let i = 0; while (i < LOTTE.length - 2 && LOTTE[i + 1][0] < v) i++; const [a, b] = [LOTTE[i], LOTTE[i + 1]]; return lerp(a[1], b[1], (v - a[0]) / (b[0] - a[0])); };
const NOW = (o) => (o.date ? new Date(o.date) : new Date());

export class FlatSeoul {
  constructor(o = {}) { this.o = o; this.face = o.face === 'east' ? 'east' : 'west'; this.west = this.face === 'west'; this.fps = 12; this.bits = new Bits(170, 9); this.plan = seoulPlan(this.face); }
  now() { return NOW(this.o); }
  wx() { return this.o.wx || weather(); }
  key() { const w = this.wx(), t = this.now(), a = sunPos(t).alt; return `${Math.floor(t.getTime() / (Math.abs(a) < 12 ? 60000 : 180000))}|${w?.code}|${w?.cloud}`; }
  size(W, H) {
    const t = smooth(0.5, 1.5, W / H), fov = this.west ? lerp(40, 29, t) : lerp(38, 27, t), az = this.west ? lerp(258, 251, t) : lerp(122.6, 117.5, t), pitch = (this.west ? lerp(1.2, 1.6, t) : lerp(0.7, 1.1, t)) * Math.PI / 180, f = H / 2 / Math.tan(fov * Math.PI / 360);
    this.V = new View(W, H, { az, eye: 152, fov, hz: H / 2 - f * Math.tan(pitch) }); this.u = H / 900; this.W = W; this.H = H;
  }
  *base(g0, W, H) {
    let g = g0;
    const V = this.V, P = this.plan, hz = V.hz, u = this.u, now = this.now(), w = this.wx(), d = describe(w?.code), off = OFF[this.face], sp = sunPos(now), mp = moonNow(now); sp.az += off; mp.az += off; sp.alt = refract(sp.alt); mp.alt = refract(mp.alt);
    const cl = clamp((w?.cloud ?? 25) / 100), wet = d.kind === 'rain' || d.kind === 'storm' ? d.amount : 0, sn = d.kind === 'snow' ? d.amount : 0, fog = d.kind === 'fog' ? 1 : 0, gloom = clamp((cl - 0.7) * 1.5 + wet * 0.55 + sn * 0.4 + fog * 0.5), S = skyAt(sp.alt, gloom), N = S.night, clear = 1 - gloom, hr = now.getHours() + now.getMinutes() / 60, sea = season(now.getMonth() + 1), day = 1 - N;
    const next = { S, wet, sn, storm: d.kind === 'storm', wind: clamp((w?.wind ?? 5) / 40, 0.03, 0.6), lit: hr >= 1 && hr < 5.5 ? 0.13 : hr >= 23 || hr < 1 ? 0.28 : hr < 7 ? 0.2 : 0.4, lights: [], traffic: hr >= 1 && hr < 5 ? 0.35 : 1 }; this.lit = next.lit; this.lights = next.lights;
    // ── 하늘 ──
    paintSky(g, W, hz, S); if (N > 0.4) { g.fillStyle = vgrad(g, hz * 0.35, hz, [[0, alpha('#7a5648', 0)], [1, alpha('#9a6a50', 0.34 * N * (0.6 + cl * 0.6))]]); g.fillRect(0, 0, W, hz + 2); }
    const sun = V.sky(sp.az, sp.alt), sv = smooth(-5, -11, sp.alt) * (1 - cl * 0.85) * clear;
    if (sv > 0.02) for (const p of [...starsNow(now), ...planetsNow(now)]) { const q = p.alt > 0.5 && V.sky(p.az + off, refract(p.alt)); if (!q || q[0] < 0 || q[0] > W || q[1] < 0) continue; const r = clamp(1.9 - p.mag * 0.45, 0.8, 3.2) * (0.6 + u * 0.4); g.globalAlpha = sv * clamp(1.05 - p.mag * 0.22, 0.35, 1); g.fillStyle = p.col || (p.c > 0.4 ? '#ffd9b0' : p.c < -0.3 ? '#dbe8ff' : '#ffffff'); g.beginPath(); g.arc(q[0], q[1], r, 0, TAU); g.fill(); g.globalAlpha = 1; }
    const deg = V.f * Math.PI / 180, near = smooth(13, 1, sp.alt) * smooth(-11, -3, sp.alt) * (0.25 + 0.75 * clear); if (sun && near > 0.02 && sun[0] > -W && sun[0] < W * 2) glow(g, sun[0], Math.min(sun[1], hz + deg), deg * 16, '#ffae5c', 0.66 * near);
    if (sun && sp.alt > -0.4 && sun[0] > -90 && sun[0] < W + 90) { glow(g, sun[0], sun[1], deg * 4, '#fff0c8', 0.6 * clear); g.globalAlpha = 0.25 + 0.75 * clear; g.fillStyle = mix('#ff9a4a', '#fffbe6', smooth(0, 9, sp.alt)); g.beginPath(); g.arc(sun[0], sun[1], deg * 0.3, 0, TAU); g.fill(); g.globalAlpha = 1; }
    const mq = mp.alt > -0.4 && V.sky(mp.az, mp.alt); if (mq) { const vis = clear * (1 - cl * 0.5) * lerp(0.42, 1, N); glow(g, mq[0], mq[1], deg * 2.8, '#dfe6f5', 0.34 * vis * mp.frac * N); moonDisc(g, mq[0], mq[1], deg * 0.46, mp.frac, litAngle(mp, sp), mix('#ffd9a0', '#f8f4e6', smooth(0, 10, mp.alt)), N > 0.5 ? alpha(mix(S.top, '#8b96b4', 0.25), 0.55) : null, vis); } yield;
    const low = smooth(12, 1, sp.alt), litC = N > 0.6 ? mix(S.mid, '#8a7480', 0.35) : mix('#ffffff', '#ffc79a', low * 0.9), midC = N > 0.6 ? mix(S.mid, S.hor, 0.3) : mix(mix(S.mid, '#ffffff', 0.52), '#e8a08c', low * 0.55), drkC = N > 0.6 ? mix(S.top, S.mid, 0.6) : mix(mix(S.mid, '#5d6f86', 0.45), '#6d5f86', low * 0.6), gr = (c, k) => RGB(mix(c, S.mid, gloom * k));
    yield* clouds(g, V, { cover: 0.12 + cl * 0.86, heap: clamp((cl - 0.12) * 1.5) * (1 - gloom * 0.8) * lerp(1, 0.55, N), sun: sun && sp.alt > -6 ? sun : null, lit: gr(litC, 0.55), mid: gr(midC, 0.4), dark: gr(drkC, 0.3), haze: RGB(S.hor), seed: Math.floor(now.getTime() / 7.2e6) % 90 + 2, t: (now.getTime() % 7.2e6) / 7.2e6 * 0.7, alpha: N > 0.6 ? 0.8 : 1 });
    if (gloom > 0.3) { g.fillStyle = vgrad(g, 0, hz, [[0, alpha(S.mid, 0.4 * gloom)], [1, alpha(S.hor, 0.12)]]); g.fillRect(0, 0, W, hz); } yield;
    // ── 땅과 도시 ──
    const hor = RGB(S.hor), light = RGB(S.light), fogK = 0.00007 + wet * 0.00011 + sn * 0.00016 + fog * 0.0007, haze = (D) => (1 - Math.exp(-D * fogK)) * 0.92, sa = sp.az * Math.PI / 180, se = Math.max(4, sp.alt) * Math.PI / 180, L = [Math.sin(sa) * Math.cos(se), Math.sin(se), -Math.cos(sa) * Math.cos(se)], sunK = day * clear * smooth(-2, 6, sp.alt), warm = mx([255, 252, 244], [255, 196, 130], low);
    /** 색 c가 방향 n을 볼 때의 색(밤에는 도시 불빛이 조금) */
    const lam = (c, nx, ny, nz, D, glowK = 0) => { const k = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]) * sunK, a = 0.78 + 0.1 * ny - 0.1 * sunK; let q = ml(ny < 0.2 ? [c[0] * 1.13, c[1] * 1.08, c[2] * 1.0] : c, light); q = [q[0] * (a + k * 0.62 * warm[0] / 255), q[1] * (a + k * 0.62 * warm[1] / 255), q[2] * (a + k * 0.62 * warm[2] / 255 + (1 - k) * 0.05)]; if (N) { const z = N * glowK; q = [q[0] + 120 * z, q[1] + 72 * z, q[2] + 36 * z]; } return mx(q, hor, haze(D)); };
    const [w0, w1, w2] = WOOD[sea].map(RGB), snow = [232, 238, 246], road = [92, 90, 90], soil = [138, 128, 112];
    const M = this.west ? [[(x) => 330 * Math.exp(-(((x - V.sky(229, 0)[0]) / (deg * 5)) ** 2)) + 620 * Math.exp(-(((x - V.sky(222, 0)[0]) / (deg * 7)) ** 2)), 15500, 520], [() => 90, 11500, 260]] : [[(x) => 330 * Math.exp(-(((x - V.sky(131, 0)[0]) / (deg * 6)) ** 2)) + 260 * Math.exp(-(((x - V.sky(110, 0)[0]) / (deg * 7)) ** 2)), 15800, 330], [() => 70, 12500, 230]];
    M.forEach(([pk, D, amp], i) => { const c = lam(mx(w1, [90, 104, 118], 0.4), 0, 0.8, 0, 2000); mountain(g, V, (x) => Math.max(2, V.f * (pk(x) + amp * f2(x / V.f * 6 + i * 9 + 3, i + 2, 5) - 152) / D), 0.55 + haze(D) * 0.36, mx(c, light, 0.12), mx(c, [20, 30, 50], 0.45), hor, i + 4, sun ? sun[0] : W / 2); }); yield;
    // 물건 모으기
    const items = [], fw = Math.tan(Math.atan(W / 2 / V.f) + 0.03), vis = (x, z, m = 0) => { const D = V.depth(x, z), r = (x - V.x) * V.c + (z - V.z) * V.s; return D > 60 && Math.abs(r) < D * fw + m ? D : 0; };
    for (const b of P.B) { const D = vis(b[0], b[1], 60); if (D) items.push([D, 0, b]); } for (const b of P.boxes) { const n = Math.max(1, Math.ceil(b[3] / 80)); if (n < 2 || b[9]) { const D = vis(b[0], b[2], b[3]); if (D) items.push([D, 1, b]); continue; } for (let i = 0; i < n; i++) { const q = ((i + 0.5) / n - 0.5) * b[3], c = [...b]; c[0] += q * Math.cos(b[6]); c[2] += q * Math.sin(b[6]); c[3] = b[3] / n + 0.6; const D = vis(c[0], c[2], 60); if (D) items.push([D, 1, c]); } }
    if (!this.wood) { const R = rng(515), wd = this.wood = [], put = (x, z, s, lo) => { const y = P.ground(x, z); if (y >= lo) wd.push([x, y, z, s, R() * 1e6 | 0]); }, pol = (a, D) => [Math.sin(a * Math.PI / 180) * D, -Math.cos(a * Math.PI / 180) * D], a0 = V.az - 35;
      for (let i = 0; i < 2300; i++) { const [x, z] = pol(a0 + R() * 70, 330 + R() * 430); if (P.river(x, z) > 44 && !(R() < 0.5 && Math.hypot(x, z) > 640)) put(x, z, 8 + R() * 7, 4); }
      if (this.west) for (let i = 0; i < 7600; i++) { const x = P.tower[0] + (R() - 0.5) * 2300, z = P.tower[1] + (R() - 0.5) * 1700; if (Math.hypot(x - P.tower[0], z - P.tower[1]) > 26) put(x, z, 15 + R() * 13, 36); } else for (let i = 0; i < 2000; i++) { const [x, z] = pol(97 + R() * 16, 1050 + R() * 1000); if (P.river(x, z) > 70 && !P.occ.has(P.occKey(x, z))) put(x, z, 13 + R() * 10, 3); }
      for (let i = 0; i < 2600; i++) { const [x, z] = pol(a0 + R() * 70, 700 + R() * 4300), q = P.river(x, z); if (q > 40 && q < 300 && R() < 0.75 && !P.occ.has(P.occKey(x, z))) put(x, z, 9 + R() * 7, 2); } }
    for (const t of this.wood) { const D = vis(t[0], t[2], 30); if (D) items.push([D, 2, t]); }
    { const D = V.depth(...P.tower); items.push([D - 4, 3]); } for (const l of P.lamps) { if (N < 0.15) break; const D = vis(l[0], l[2]); if (D && D < 9000) items.push([D - 3, 4, l]); } items.sort((a, b) => b[0] - a[0]); yield;
    let k = 0; const tones = [lam(w0, 0, 1, 0, 0), w1, w2], side = sun ? (sun[0] < W / 2 ? -1 : 1) : this.west ? -1 : 1;
    const draw = (it) => { const [D, kind, o] = it; if (kind === 0) this.house(g, V, o, lam, N, D, sn, haze(D)); else if (kind === 1) this.box(g, V, o[0], o[1] - o[4] / 2, o[2], o[3], o[4], o[5], o[6], RGB(o[7]), lam, D, 0.12 + o[8] * 1.2, o[9]); else if (kind === 2) { const [x, y, z, s, sd] = o, p = V.p(x, y - 1, z), q = s * V.f / D; if (q < 1.6) return; const R = rng(sd + 1), v = 0.78 + R() * 0.4, tn = (c, a) => { const m = sn > 0.3 ? mx(c, snow, a) : c; return lam([m[0] * v, m[1] * v, m[2] * v], side * 0.3, 0.75, 0, D, 0.03); }; const alt = sea === 'spring' && R() < 0.16 ? [250, 206, 214] : R() < 0.2 && (sea === 'winter' || sea === 'autumn') ? [78, 98, 62] : sea === 'autumn' && R() < 0.4 ? [[196, 74, 40], [226, 178, 74], [150, 132, 66]][Math.floor(R() * 3)] : null, a = alt || w0, b = alt ? mx(alt, w1, 0.3) : w1; if (q < 5) { g.fillStyle = css(tn(b, 0.4)); g.beginPath(); g.ellipse(p[0], p[1] - q * 0.5, q * 0.6, q * 0.62, 0, 0, TAU); g.fill(); } else bush(g, p[0], p[1], q, tn(mx(a, [255, 244, 214], 0.12 * sunK), 0.75), tn(b, 0.35), tn(w2, 0.1), R, side); }
      else if (kind === 3) { const [tx, tz] = P.tower, p = V.p(tx, P.ground(tx, tz) + (this.west ? 2 : -4), tz), m = V.f / D; if (this.west) this.tower(g, S, p[0], p[1], m * 1.22, haze(D) * 0.6); else this.lotte(g, S, p[0], p[1], m * 1.08, haze(D) * 0.6); }
      else { const p = V.p(o[0], o[1], o[2]), a = Math.min(1, o[5]) * N * (1 - haze(D) * 0.5), r = Math.max(2.2, o[3] * V.f / D * 1.7); if (D < 3200) glow(g, p[0], p[1], r * 1.5, o[4], a * 0.6); g.fillStyle = alpha(mix(o[4], '#fff3da', 0.55), a); const q = clamp(r * 0.2, 0.7, 2); g.fillRect(p[0] - q / 2, p[1] - q / 2, q, q); } };
    const paint = (x, z, h, nx, ny, nz, D) => { const rv = P.river(x, z); const hill = smooth(16, 40, h), t = f2(x * 0.018, z * 0.018, 3), t2 = n2(x * 0.09, z * 0.09); let c = mx(mx(road, soil, t), [70, 72, 76], smooth(0.62, 0.72, t2) * 0.5); c = mx(c, mx(w1, w2, t2), hill); if (rv < 46) c = mx(rv < 6 ? [150, 146, 136] : mx(w0, w1, t), c, smooth(30, 60, rv)); if (sn > 0.2) c = mx(c, snow, 0.7 * smooth(0.5, 0.9, ny)); return lam(c, nx, ny, nz, D, (1 - hill) * 0.22 * (0.4 + t2)); };
    const wo = { far: mx(hor, RGB(S.mid), 0.3), deep: mx(ml([44, 84, 98], light), RGB(S.top), 0.45), wob: 0.7 + next.wind * 1.4 + wet * 0.5, amt: 0.95, scale: 34, rip: [mx(hor, [255, 255, 255], 0.35 * day), mx(RGB(S.top), [10, 24, 36], 0.55), 0.3] };
    wo.over = (q) => { if (sun && sp.alt > -1 && clear > 0.2) { const r = rng(6), c = mix('#ff9a4a', '#fff3cf', smooth(0, 9, sp.alt)); for (let i = 0; i < 420; i++) { const t = Math.pow(r(), 1.3), y = lerp(hz + 2, H, t), s = (8 + t * 110) * u; q.fillStyle = alpha(c, (0.75 - t * 0.5) * clear * (0.4 + r() * 0.6)); const x = sun[0] + (r() + r() - 1) * s, m = (2 + t * 15) * u; q.fillRect(x - m, y, m * 2, 0.7 + t * 1.6); } } };
    yield* stack(g0, V, { field: P.river, h: P.ground, paint, d0: 215, d1: 42000, rings: 230, cuts: [13000, 7600, 5450, 4200, 3010, 2300, 1700, 1250, 950, 640] }, (b) => { g = b; }, function* (near) { while (k < items.length && items[k][0] >= near) { draw(items[k++]); if (k % 60 === 0) yield; } }, wo); g = g0;
    if (fog) { g.fillStyle = vgrad(g, hz * 0.4, H, [[0, alpha(S.hor, 0.1)], [0.4, alpha(S.hor, 0.55)], [1, alpha(S.hor, 0.12)]]); g.fillRect(0, 0, W, H); }
    yield* this.front(g, V, W, H, u, sea, lam, sn, side); yield* this.roads(next, V, vis, items); this.next = next;
  }
  baked() { Object.assign(this, this.next); }
  /** 상자(다리·길): 보이는 두 옆면과 윗면 */
  box(g, V, x, y, z, w, h, d, rot, c, lam, D, gl, tilt = 0) {
    const co = Math.cos(rot), si = Math.sin(rot); if (tilt) { const a = V.p(x - co * h * 0.35 * Math.sign(tilt), y, z - si * h * 0.35 * Math.sign(tilt)), b = V.p(x + co * h * 0.35 * Math.sign(tilt), y + h, z + si * h * 0.35 * Math.sign(tilt)); g.strokeStyle = css(lam(c, 0, 0.5, 0, D, gl)); g.lineWidth = Math.max(0.6, w * V.f / D); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); return null; }
    const P = (u, v, k) => V.p(x + u * co - v * si, y + k, z + u * si + v * co), hw = w / 2, hd = d / 2, out = []; const quad = (a, b, e, f, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(e[0], e[1]); g.lineTo(f[0], f[1]); g.fill(); };
    for (const [nu, nv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = nu * co - nv * si, nz = nu * si + nv * co, fx = x + nx * (nu ? hw : hd), fz = z + nz * (nu ? hw : hd); if ((V.x - fx) * nx + (V.z - fz) * nz <= 0) continue; const A = nu ? [nu * hw, -hd * nu] : [hw * nv, nv * hd], B = nu ? [nu * hw, hd * nu] : [-hw * nv, nv * hd], a = P(...A, 0), b = P(...B, 0), e = P(...B, h), f = P(...A, h); quad(a, b, e, f, css(lam(c, nx, 0, nz, D, gl))); out.push([a, b, e, f, nu ? d : w, nx, nz, !!nu]); }
    if (y + h < V.eye) quad(P(-hw, -hd, h), P(hw, -hd, h), P(hw, hd, h), P(-hw, hd, h), css(lam([Math.min(255, c[0] * 1.06), Math.min(255, c[1] * 1.06), Math.min(255, c[2] * 1.06)], 0, 1, 0, D, gl * 0.5))); return out;
  }
  /** 집: 상자에 창을 낸다. 낮에는 층마다 유리 띠, 밤에는 켜진 창 */
  house(g, V, b, lam, N, D, sn, hz) {
    const [x, z, w, h, d, rot, type, col, gy] = b, m = V.f / D; let c = RGB(col); c = type === 1 ? mx(c, [176, 192, 204], 0.45) : mx(c, [255, 249, 236], type ? 0.2 : 0.55); const F = this.box(g, V, x, gy - 4, z, w, h + 4, d, rot, c, lam, D, 0.1); if (h * m < 6 || !F) return; const R = rng(Math.abs(x * 13 + z * 7) | 0 || 1), rows = Math.max(2, Math.floor(Math.min(h / 3.2, h * m / 3))), L2 = (a, e, t) => [a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t];
    for (const [a, bb, e, f, len, nx, nz, end] of F) { const pw = Math.hypot(bb[0] - a[0], bb[1] - a[1]); if (pw < 3 || (type === 0 && end)) continue; const cols = Math.max(1, Math.floor(Math.min(len / 4, pw / 3.2))), gc = css(lam(type === 1 ? [70, 92, 112] : [84, 98, 112], nx, 0.3, nz, D), type === 1 ? 0.75 : 0.62), on = this.lit * (type === 1 ? 0.6 : 0.8), y0 = 0.07, dy = 0.9 / rows;
      if (N < 0.75) { g.fillStyle = gc; g.beginPath(); for (let r = 0; r < rows; r++) { const t0 = y0 + r * dy + dy * 0.28, t1 = t0 + dy * 0.52, p = L2(L2(a, f, t0), L2(bb, e, t0), 0.04), q = L2(L2(a, f, t0), L2(bb, e, t0), 0.96), p1 = L2(L2(a, f, t1), L2(bb, e, t1), 0.96), q1 = L2(L2(a, f, t1), L2(bb, e, t1), 0.04); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.lineTo(p1[0], p1[1]); g.lineTo(q1[0], q1[1]); } g.fill(); if (pw / cols > 3 && type !== 1) { g.strokeStyle = css(lam(c, nx, 0, nz, D, 0.1)); g.lineWidth = clamp(pw / cols * 0.24, 0.6, 2.4); g.beginPath(); for (let i = 1; i < cols; i++) { const p = L2(a, bb, i / cols), q = L2(f, e, i / cols); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); } g.stroke(); } }
      if (N > 0.1) for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) { const q = R(); if (q > on) continue; const t = y0 + (r + 0.3) * dy, p = L2(L2(a, f, t), L2(bb, e, t), (i + 0.2) / cols), v = R(); g.fillStyle = v < 0.7 ? `rgba(255,${196 + v * 40 | 0},${120 + v * 60 | 0},${((0.45 + R() * 0.55) * N * (1 - hz * 0.6)).toFixed(2)})` : `rgba(226,238,255,${(0.8 * N * (1 - hz * 0.6)).toFixed(2)})`; g.fillRect(p[0], p[1] - dy * h * m * 0.5, Math.max(1, pw / cols * 0.6), Math.max(1, dy * h * m * 0.5)); } }
  }
  /** 발밑 비탈의 덤불(봄 개나리, 여름 잎, 가을 단풍, 겨울 마른 가지) */
  *front(g, V, W, H, u, sea, lam, sn, side) {
    const R = rng(88), C3 = FRONT[sea].map(RGB), top = this.brow(W, H, u), S = [];
    for (let i = 0; i < 2900 * clamp(W / 900, 0.5, 1.4); i++) { const x = R() * (W + 40) - 20, t = Math.pow(R(), 0.8), y0 = top(x), y = lerp(y0, H + 16, t); S.push([x, y, t, R(), R()]); } S.sort((a, b) => a[2] - b[2]);
    if (sea === 'winter') { g.lineCap = 'round'; for (let i = 0; i < 260; i++) { const x = R() * W, y = H + 8, L = (H - top(x)) * (1 + R() * 0.55), a = -Math.PI / 2 + (R() - 0.5) * 0.9; g.strokeStyle = css(lam(mx(C3[1], C3[2], R()), 0, 0.8, 0, 0, 0.03)); g.lineWidth = (0.8 + R() * 1.6) * u + 0.3; g.beginPath(); g.moveTo(x, y); const ex = x + Math.cos(a) * L * 0.5, ey = y + Math.sin(a) * L; g.quadraticCurveTo(x + Math.cos(a) * L * 0.12, y + Math.sin(a) * L * 0.6, ex, ey); for (let k = 1; k < 4; k++) { const t = 0.4 + k * 0.17, bx = lerp(x, ex, t * t), by = lerp(y, ey, t), q = (k % 2 ? 1 : -1) * L * 0.17; g.moveTo(bx, by); g.lineTo(bx + q, by - Math.abs(q) * 1.1); } g.stroke(); } yield; }
    let n = 0; for (const [x, y, t, a, b] of S) { const li = clamp(0.95 - t * 1.25 + (a - 0.5) * 0.5), c = li < 0.5 ? mx(C3[2], C3[1], li * 2) : mx(C3[1], C3[0], li * 2 - 1), s = (3 + a * 4.6) * u * (sea === 'winter' ? 0.62 : 1) + 1; g.fillStyle = css(lam(sn > 0.3 && b < 0.4 ? [236, 241, 248] : c, side * 0.3, 0.8, 0, 0, 0.03)); g.save(); g.translate(x, y); g.rotate(b * 6.3); g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.62, s, 0); g.quadraticCurveTo(0, s * 0.62, -s, 0); g.fill(); g.restore(); if (++n % 250 === 0) yield; }
  }
  /** 발밑 덤불의 윗선 */
  brow(W, H, u) { return (x) => H - (34 + 74 * n2(x / (W + 200 * u) * 5 + 2, 3) + 46 * n2(x / (120 * u), 9)) * u * (0.55 + 0.75 * Math.pow(Math.abs(x / W - 0.46) * 2, 1.6)); }
  /**
   * 차가 다닐 길을 8m마다 끊어 화면 자리와 보이는지를 미리 구한다. 차는 다 그린 그림 위에 얹히므로,
   * 다리(점 둘짜리 길)는 상판 끝에서 200m 더 뻗어 있어 그만큼 뺀다(동네 지붕 위에 떠 보인다).
   * 앞에 선 건물·나무·타워(거리 지도 Z), 언덕(눈과 차를 잇는 선), 발밑 덤불에 가린 토막에서는 그리지 않아야 한다.
   */
  *roads(o, V, vis, items) {
    const { W, H, u, plan } = this, C = 2, gw = Math.ceil(W / C), gh = Math.ceil(H / C), Z = new Float32Array(gw * gh).fill(1e9), top = this.brow(W, H, u), R = rng(3), cars = o.cars = [];
    const mark = (x0, y0, x1, y1, D) => { const a = Math.max(0, Math.floor(x0 / C)), b = Math.min(gw - 1, Math.floor(x1 / C)), c = Math.max(0, Math.floor(y0 / C)), d = Math.min(gh - 1, Math.floor(y1 / C)); for (let y = c; y <= d; y++) for (let x = a, i = y * gw + a; x <= b; x++, i++) if (D < Z[i]) Z[i] = D; };
    let n = 0;
    for (const [D, kind, b] of items) {
      if (D > 6500) continue; const m = V.f / D;
      if (kind === 0) { const [x, z, w, h, d, rot, , , gy] = b, co = Math.cos(rot), si = Math.sin(rot); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const e of [-0.5, 0.5]) for (const q of [-0.5, 0.5]) for (const k of [gy - 4, gy + h]) { const p = V.p(x + e * w * co - q * d * si, k, z + e * w * si + q * d * co); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } mark(x0 - 1, y0 - 1, x1 + 1, y1, D); }
      else if (kind === 1 && !b[9]) { const [x, y, z, w, h, d, rot] = b, co = Math.cos(rot), si = Math.sin(rot); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const e of [-0.5, 0.5]) for (const q of [-0.5, 0.5]) for (const k of [-0.5, 0.5]) { const p = V.p(x + e * w * co - q * d * si, y + k * h, z + e * w * si + q * d * co); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } mark(x0, y0, x1, y1, D + 70); } // 앞쪽 다른 다리만(자기가 달리는 상판은 70m 안)
      else if (kind === 2) { const q = b[3] * m; if (q < 1.6) continue; const p = V.p(b[0], b[1] - 1, b[2]); mark(p[0] - q * 0.6, p[1] - q * 1.1, p[0] + q * 0.6, p[1], D); }
      else if (kind === 3) { const [tx, tz] = plan.tower, p = V.p(tx, plan.ground(tx, tz), tz), r = (this.west ? 18 : 46) * m; mark(p[0] - r, p[1] - (this.west ? 290 : 600) * m, p[0] + r, p[1], D); }
      if (++n % 1500 === 0) yield;
    }
    const seen = (x, y, z, q) => {
      const D = q[2]; if (D > 6500 || q[0] < 0 || q[0] >= W - 6 || q[1] < 2 || q[1] >= H || q[1] > top(q[0]) - 5 * u) return false;
      const i = Math.floor((q[1] - 1) / C) * gw, m = V.f / D; for (const e of [0, Math.max(1.5, 4.6 * m)]) if (Z[i + Math.min(gw - 1, Math.floor((q[0] + e) / C))] < D - 12) return false;
      for (let k = 1; k < 28; k++) { const t = 0.05 + k * 0.0335; if (plan.ground(lerp(V.x, x, t), lerp(V.z, z, t)) > lerp(V.eye, y, t)) return false; } return true;
    };
    for (const p of plan.paths) {
      const len = [0]; for (let k = 1; k < p.pts.length; k++) len.push(len[k - 1] + Math.hypot(p.pts[k][0] - p.pts[k - 1][0], p.pts[k][1] - p.pts[k - 1][1]));
      const tot = len.at(-1), num = Math.max(1, Math.ceil(tot / 8)), P = [], y = p.top; let j = 1, any = false;
      for (let i = 0; i <= num; i++) { const s = i / num * tot; while (j < len.length - 1 && len[j] < s) j++; const t = clamp((s - len[j - 1]) / (len[j] - len[j - 1] || 1)), x = lerp(p.pts[j - 1][0], p.pts[j][0], t), z = lerp(p.pts[j - 1][1], p.pts[j][1], t), q = vis(x, z, 0) ? V.p(x, y, z) : null, ok = q && (p.pts.length > 2 || (s > 10 && s < tot - 10)) && seen(x, y, z, q); P.push(ok ? q : null); any ||= ok; if (++n % 300 === 0) yield; }
      const cnt = Math.round(p.n * 0.8); for (let i = 0; i < cnt; i++) { const c = { P, num, tot, s: R() * tot, v: p.v * (0.8 + R() * 0.4) * p.dir, w: R(), d: p.dir }; if (any) cars.push(c); }
    }
  }
  /** 남산서울타워(앞모습): k = 1m의 화소 */
  tower(g, S, x, y, k, haze) {
    const N = S.night, tw = '#7fb4ff', col = (c, a = 0.5) => mix(shade(S, c, haze), tw, N * a), dirL = this.west ? (S.alt > 0 ? 1 : 0) : 0;
    const body = (pts, c, a) => { // 회전체: 왼쪽 밝고 오른쪽 어둡게 세 조각
      const poly = (l, r) => { g.beginPath(); pts.forEach(([q, h], i) => g[i ? 'lineTo' : 'moveTo'](x + q * l * k, y - h * k)); [...pts].reverse().forEach(([q, h]) => g.lineTo(x + q * r * k, y - h * k)); g.fill(); };
      const m = col(c, a), hi = mix(m, '#ffffff', 0.16 * (1 - N * 0.4)), lo = mix(m, '#1a2030', 0.28); g.fillStyle = m; poly(-1, 1); g.fillStyle = dirL ? hi : lo; poly(-1, -0.42); g.fillStyle = dirL ? lo : hi; poly(0.45, 1);
    };
    const win = (r, h0, h1, rows) => { const fh = (h1 - h0) / rows; for (let j = 0; j < rows; j++) { const yy = y - (h0 + (j + 1) * fh) * k + fh * k * 0.28; g.fillStyle = N > 0.3 ? mix('#3a4660', '#ffd9a0', 0.35 + 0.5 * N) : shade(S, '#27343f', haze); g.fillRect(x - r * k, yy, 2 * r * k, fh * k * 0.56); g.fillStyle = col('#b5b6ae', 0.35); const nb = 13; for (let i = 1; i < nb; i++) { const a = (i / nb - 0.5) * Math.PI; g.fillRect(x + Math.sin(a) * r * k - 0.4, yy, 0.8, fh * k * 0.56); } } };
    const lattice = (h0, h1, r0, r1, bands) => { const L = (h) => lerp(r0, r1, (h - h0) / (h1 - h0)) * k; for (const [a, b, c] of bands) { g.strokeStyle = g.fillStyle = mix(shade(S, c, haze), '#ffffff', N * 0.12); g.lineWidth = Math.max(0.8, k * 0.9); g.globalAlpha = 0.32; g.beginPath(); g.moveTo(x - L(a), y - a * k); g.lineTo(x - L(b), y - b * k); g.lineTo(x + L(b), y - b * k); g.lineTo(x + L(a), y - a * k); g.fill(); g.globalAlpha = 1; g.beginPath(); for (const q of [-1, 1]) { g.moveTo(x + q * L(a), y - a * k); g.lineTo(x + q * L(b), y - b * k); } for (let h = a; h < b - 1; h += 5) { const t = Math.min(b, h + 5); g.moveTo(x - L(h), y - h * k); g.lineTo(x + L(t), y - t * k); g.moveTo(x + L(h), y - h * k); g.lineTo(x - L(t), y - t * k); g.moveTo(x - L(h), y - h * k); g.lineTo(x + L(h), y - h * k); } g.stroke(); } };
    const W_ = '#e4e1d8', RD = '#c23a2c';
    // 옆 송신탑
    const ox = x; x += 33 * k; const oy = y; y += 12 * k; lattice(0, 84, 3.4, 1.9, [[0, 34, W_], [34, 62, RD], [62, 84, W_]]); lattice(84, 112, 1.1, 0.7, [[84, 100, W_], [100, 112, RD]]); x = ox; y = oy;
    if (N > 0.4) glow(g, x, y - 96 * k, 70 * k, tw, 0.32 * N * (1 - haze));
    body([[17, -8], [17, 7], [12, 7.5], [12, 13]], '#b9b7ae', 0.3); body([[6.3, 0], [6.3, 16], [6, 60], [6, 84]], '#dedbd0', 0.55);
    body([[6, 82.5], [7.5, 83], [15.6, 87.6], [17.2, 88.5]], '#8f918c', 0.5); body([[17.2, 88.5], [17.3, 95], [17.2, 103], [16.6, 104], [14.6, 104.6]], '#c9cac2', 0.35); win(16.9, 89.5, 102.5, 4);
    body([[14.6, 104.6], [14.7, 112], [14.6, 118.5], [14, 119.6], [10, 120.4]], '#c9cac2', 0.35); win(14.4, 106, 118, 3);
    body([[9.6, 120], [9.4, 123.5], [10.4, 124], [10.4, 125], [8.2, 125.6], [7.8, 129.5], [8.6, 130], [8.6, 131], [4, 131.4]], '#b4b6b0', 0.3);
    lattice(131, 171, 4.4, 2.7, [[131, 146, RD], [146, 160, W_], [160, 171, RD]]); lattice(171, 197, 2.5, 2, [[171, 183, W_], [183, 197, RD]]);
    g.fillStyle = shade(S, '#a9b0b6', haze); for (const [h, r] of [[146.5, 4.8], [171, 4.5], [197, 3.6]]) g.fillRect(x - r * k, y - h * k - 0.8, 2 * r * k, 1.6);
    body([[1.6, 197], [1.6, 214], [1, 214.5], [0.8, 236.7]], '#9aa3ab', 0.2);
    this.lights.push([x, y - 237 * k], [x, y - 197 * k], [x + 33 * k, y + 12 * k - 112 * k]);
  }
  /** 롯데월드타워(앞모습). 가운데 홈이 꼭대기에서 벌어져 두 갈래가 된다 */
  lotte(g, S, x, y, k, haze) {
    const N = S.night, Hh = 555, r = (v) => 43 * lotte(v), gap = (h) => lerp(1.1, 5.4, smooth(455, 515, h)), P = []; for (let i = 0; i <= 60; i++) P.push(i / 60);
    const side = (q, inner, outer) => { g.beginPath(); P.forEach((v, i) => g[i ? 'lineTo' : 'moveTo'](x + q * inner(v) * k, y - v * Hh * k)); [...P].reverse().forEach((v) => g.lineTo(x + q * outer(v) * k, y - v * Hh * k)); g.closePath(); };
    const warm = S.alt < 14 && S.alt > -3, sunL = !this.west;
    for (const q of [-1, 1]) {
      const c0 = shade(S, q < 0 ? '#c3d0da' : '#93a5b5', haze), G = g.createLinearGradient(x + q * 2 * k, 0, x + q * 40 * k, 0); G.addColorStop(0, mix(c0, '#ffffff', 0.12 * (1 - N))); G.addColorStop(0.62, c0); G.addColorStop(1, mix(c0, q > 0 && !sunL ? '#1a2438' : S.hor, 0.42));
      side(q, (v) => gap(v * Hh), r); g.fillStyle = G; g.fill(); g.save(); g.clip();
      g.fillStyle = vgrad(g, y - Hh * k, y, [[0, alpha(S.top, 0.12)], [0.5, alpha(S.mid, 0.05)], [1, alpha(mix(S.hor, '#2a3340', 0.4), 0.3)]]); g.fillRect(x - 60 * k, y - Hh * k, 120 * k, Hh * k);
      g.strokeStyle = alpha(mix(c0, '#ffffff', 0.6), N > 0.5 ? 0.12 : 0.4); g.lineWidth = 0.6; for (let i = 1; i < 9; i++) { g.beginPath(); P.forEach((v, j) => g[j ? 'lineTo' : 'moveTo'](x + q * lerp(gap(v * Hh), r(v), Math.sin(i / 9 * Math.PI / 2)) * k, y - v * Hh * k)); g.stroke(); } // 세로 살
      const fl = Math.max(9, 3 / k), R = rng(q < 0 ? 17 : 29); g.fillStyle = alpha(mix(c0, '#223044', 0.5), 0.3); for (let h = 8; h < 498; h += fl) g.fillRect(x - 60 * k, y - h * k, 120 * k, Math.max(0.7, fl * k * 0.22));
      g.fillStyle = alpha(mix(c0, '#1c2738', 0.7), 0.4); for (let z = 0; z < 8; z++) { const h = 40 + z * 57 + R() * 16, a = R(); g.fillRect(x + q * (4 + a * 17) * k - 5 * k, y - h * k, 10 * k, 11 * k); } // 기계층 살창
      if (N > 0.12) { for (let h = 10; h < 495; h += fl) { const band = Math.abs(h - 230) < fl * 0.6 || Math.abs(h - 306) < fl * 0.6 || (h > 455 && h < 485); const rr = r(h / Hh), cw = 3.4; for (let a = 3; a < rr - 2; a += cw) { if (R() < (band ? 0.8 : this.lit * 0.42)) { g.fillStyle = alpha(R() < 0.7 ? '#ffdca6' : '#e6f0ff', (band ? 0.9 : 0.75) * N); g.fillRect(x + q * a * k - (q < 0 ? cw * k * 0.7 : 0), y - h * k - fl * k * 0.62, cw * k * 0.7, fl * k * 0.44); } } } }
      g.restore();
      // 왕관 철골
      g.save(); side(q, (v) => gap(v * Hh), r); g.clip(); g.fillStyle = alpha(mix(S.mid, S.hor, 0.4), 0.55); g.fillRect(x - 40 * k, y - Hh * k, 80 * k, 52 * k); g.strokeStyle = mix(shade(S, '#eef0ee', haze), '#ffffff', N * 0.6); g.lineWidth = Math.max(0.7, 0.9 * k); g.beginPath(); for (let h = 503; h < 556; h += 8.6) { g.moveTo(x, y - h * k); g.lineTo(x + q * 26 * k, y - h * k); g.moveTo(x + q * 3 * k, y - h * k); g.lineTo(x + q * 20 * k, y - (h + 17) * k); g.moveTo(x + q * 20 * k, y - h * k); g.lineTo(x + q * 3 * k, y - (h + 17) * k); } g.stroke(); g.restore();
      g.strokeStyle = N > 0.3 ? alpha('#f1f6ff', 0.95) : mix(c0, '#ffffff', 0.62); g.lineWidth = Math.max(0.9, 1.5 * k); g.beginPath(); P.forEach((v, i) => g[i ? 'lineTo' : 'moveTo'](x + q * gap(v * Hh) * k, y - v * Hh * k)); g.stroke();
      g.strokeStyle = alpha(warm && sunL ? '#ffd9a0' : mix(c0, '#ffffff', 0.5), 0.7); g.lineWidth = 1; g.beginPath(); P.forEach((v, i) => g[i ? 'lineTo' : 'moveTo'](x + q * r(v) * k, y - v * Hh * k)); g.stroke();
    }
    g.fillStyle = shade(S, '#2c3642', haze); g.beginPath(); P.forEach((v, i) => { if (v * Hh < 500) g[i ? 'lineTo' : 'moveTo'](x - gap(v * Hh) * k * 0.55, y - v * Hh * k); }); [...P].reverse().forEach((v) => { if (v * Hh < 500) g.lineTo(x + gap(v * Hh) * k * 0.55, y - v * Hh * k); }); g.fill();
    if (N > 0.3) { glow(g, x, y - 530 * k, 74 * k, '#bcd8ff', 0.4 * N * (1 - haze)); }
    this.lights.push([x - r(1) * k, y - Hh * k], [x + r(1) * k, y - Hh * k], [x - r(0.5) * k, y - Hh * k * 0.5], [x + r(0.5) * k, y - Hh * k * 0.5]);
  }
  tick(g, dt, st, time) {
    const { W, H, S, u, V } = this; if (!S) return; const N = S.night, f = V.f; g.lineCap = 'butt';
    if (this.cars) for (let i = 0; i < this.cars.length * this.traffic; i++) {
      const c = this.cars[i], q = ((((c.s + time * c.v) % c.tot) + c.tot) % c.tot) / c.tot * c.num, k = Math.min(c.num - 1, Math.floor(q)), a = c.P[k], b = c.P[k + 1]; if (!a || !b) continue;
      const x = lerp(a[0], b[0], q - k), y = lerp(a[1], b[1], q - k), m = f / a[2];
      if (N > 0.3) { const z = clamp(m * 2.4, 0.9, 2.6); g.fillStyle = (this.west ? c.d > 0 : c.d < 0) ? `rgba(255,238,200,${(0.9 * N).toFixed(2)})` : `rgba(255,70,48,${(0.85 * N).toFixed(2)})`; g.fillRect(x, y - z, z, z); }
      else if (m > 0.16) { // 낮: 실제보다 1.7배 크게. 몸통, 유리창, 바퀴 그림자
        const h = Math.max(1.5, 2.6 * m), w = Math.max(2.4, 7.8 * m), z = clamp(0.3 - m * 0.3, 0.04, 0.3); g.fillStyle = shade(S, ['#f4f3ee', '#f4f3ee', '#2a2d31', '#c3c7ca', '#a3342a', '#2f5688', '#df8f2c'][Math.floor(c.w * 7)], z);
        if (h < 3) g.fillRect(x, y - h, w, h); else { g.fillRect(x, y - h * 0.62, w, h * 0.62); g.fillStyle = shade(S, '#1d242b', z); g.fillRect(x + w * 0.2, y - h, w * 0.56, h * 0.42); g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x, y - h * 0.1, w, h * 0.14); }
      }
    }
    if (N > 0.2) { const bl = Math.pow(0.5 + 0.5 * Math.sin(time * 2.6), 4); for (const [x, y] of this.lights) { glow(g, x, y, 8 * u + 3, '#ff3a2a', 0.75 * bl * N); g.fillStyle = `rgba(255,90,70,${((0.35 + 0.65 * bl) * N).toFixed(2)})`; g.beginPath(); g.arc(x, y, 1.5, 0, TAU); g.fill(); } }
    if (this.storm) { const p2 = time % 17; if (p2 < 0.5) { g.fillStyle = `rgba(226,232,255,${(0.4 * Math.exp(-p2 * 7)).toFixed(3)})`; g.fillRect(0, 0, W, H); } }
    if (this.wet) this.bits.rain(g, W, H, time, this.wet, this.wind * 0.5); if (this.sn) this.bits.snow(g, W, H, time, this.sn, this.wind * 2);
  }
}
