// 풍경(정교판): 겨울(눈 내리는 밤 숲·맑고 찬 아침), 크리스마스, 봄·가을 호숫가, 숲속 시냇물, 여름밤, 현재 날씨(서울).
// 바탕은 init에서(서울은 빛·날씨가 바뀔 때) 한 번 그려 두고, 매 프레임에는 움직이는 것만 얹는다.
// 모양은 씨앗 난수로 정해서 창 크기가 바뀌어도 같은 풍경이 나온다. 그림 도구는 scene-kit.js.
import { weather, sunPos, moonPos, moonPhase, describe } from './weather.js';
import {
  TAU, clamp01, lerp, hex, mixa, css, mixc, seeded, noise1, fbm, vgrad, glow, grainOver, vignette,
  ridgeLine, ridgeY, ridgePath, spruce, broadleaf, rock, tuft, fern, cabin, gift, lamppost,
} from './scene-kit.js';

const R = Math.random;
const rr = (a, b) => a + R() * (b - a);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const copyOf = (src) => { const c = canvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; };

// ───────── 공통 ─────────
/** 물에 비친 모습: src의 [y0−len, y0] 띠를 뒤집어 y0 아래(y1까지)에 */
function reflect(g, src, w, y0, len, alpha, y1 = y0 + len) {
  g.save();
  g.beginPath(); g.rect(0, y0, w, y1 - y0); g.clip();
  g.globalAlpha = alpha;
  g.translate(0, 2 * y0); g.scale(1, -1);
  g.drawImage(src, 0, y0 - len, w, len, 0, y0 - len, w, len);
  g.restore();
}

/** 물결: 짧은 가로 줄 여럿으로 비친 모습을 잘게 끊는다(아래로 갈수록 굵고 길게) */
function ripples(g, w, y0, y1, color, r, s, dens = 1) {
  g.fillStyle = color;
  const span = Math.max(1, y1 - y0);
  for (let y = y0; y < y1;) {
    const k = (y - y0) / span;
    const n = Math.max(1, Math.round((3 + 6 * r()) * dens * w / 900));
    for (let i = 0; i < n; i++) {
      const len = (14 + r() * 120) * s * (0.35 + k);
      g.globalAlpha = 0.1 + 0.35 * r();
      g.fillRect(r() * w - len / 2, y, len, Math.max(1, (0.6 + 1.6 * k) * s));
    }
    y += (1.2 + r() * 2.4) * s * (0.5 + 1.2 * k);
  }
  g.globalAlpha = 1;
}

/** 별(반짝임은 매 프레임). ridge가 있으면 산 뒤로 숨는 별은 뺀다 */
function makeStars(r, w, maxY, s, n, ridge) {
  const out = [];
  for (let i = 0; i < n * 3 && out.length < n; i++) {
    const y = Math.pow(r(), 1.35) * maxY, x = r() * w;
    if (ridge && y > ridgeY(ridge, x) - 6 * s) continue;
    out.push({ x, y, a: (0.3 + r() * 0.7) * (1 - 0.5 * y / maxY), r: (0.6 + r() * 1.3) * Math.max(0.8, s), ph: r() * TAU, sp: 0.4 + r() * 2.4 });
  }
  return out;
}
function drawStars(g, stars, t, k = 1) {
  for (const st of stars) {
    const a = st.a * k * (0.6 + 0.4 * Math.sin(t * st.sp + st.ph));
    if (a < 0.02) continue;
    g.fillStyle = `rgba(232,238,255,${a.toFixed(3)})`;
    g.fillRect(st.x, st.y, st.r, st.r);
  }
}

/** 별똥별(맑은 밤에 이따금) */
class Meteor {
  constructor(w, h, s) { this.w = w; this.h = h; this.s = s; this.next = rr(8, 20); this.m = null; }
  draw(g, dt) {
    const { w, h, s } = this;
    this.next -= dt;
    if (!this.m && this.next <= 0) {
      this.next = rr(14, 40);
      const a = rr(0.35, 0.65) * (R() < 0.5 ? 1 : -1);
      this.m = { x: rr(0.15, 0.85) * w, y: rr(0.04, 0.3) * h, vx: Math.cos(a) * 900 * s * Math.sign(a), vy: Math.abs(Math.sin(a)) * 900 * s, t: 0, life: rr(0.5, 0.9) };
    }
    const m = this.m;
    if (!m) return;
    m.t += dt;
    if (m.t > m.life) { this.m = null; return; }
    const k = Math.sin(Math.PI * m.t / m.life), x = m.x + m.vx * m.t, y = m.y + m.vy * m.t, L = 0.16;
    const gr = g.createLinearGradient(x, y, x - m.vx * L, y - m.vy * L);
    gr.addColorStop(0, `rgba(255,255,255,${0.85 * k})`); gr.addColorStop(1, 'rgba(200,215,255,0)');
    g.strokeStyle = gr; g.lineWidth = 1.4 * Math.max(1, s);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - m.vx * L, y - m.vy * L); g.stroke();
  }
}

/** 눈송이 세 겹(멀리 작고 느리게, 가까이 크고 흐릿하게) */
class Snowfall {
  constructor(w, h, s, amount = 1) {
    this.w = w; this.h = h; this.s = s;
    this.dot = glow('rgba(250,252,255,1)', 32);
    this.soft = glow('rgba(236,243,255,1)', 64);
    // [개수, 반지름 최소·최대, 속도 최소·최대, 투명도 최소·최대]
    this.spec = [[170, 0.5, 1.1, 15, 32, 0.45, 0.8], [90, 1.2, 2.3, 30, 56, 0.6, 0.95], [12, 5, 11, 60, 100, 0.1, 0.22]];
    this.layers = this.spec.map(([n, ...p], k) => Array.from({ length: Math.round(n * amount) }, () => this.make(p, true)));
  }
  make([r0, r1, v0, v1, a0, a1], any) {
    const { w, h, s } = this;
    return { x: R() * w * 1.1 - w * 0.05, y: any ? R() * h : -14 * s, r: rr(r0, r1) * s * 1.3, v: rr(v0, v1) * s, a: rr(a0, a1), ph: R() * TAU, sw: rr(6, 22) * s };
  }
  draw(g, dt, wind = 0) {
    const h = this.h;
    this.layers.forEach((L, k) => {
      const spr = k === 2 ? this.soft : this.dot, p = this.spec[k].slice(1);
      for (let i = 0; i < L.length; i++) {
        const f = L[i];
        f.ph += dt * (0.6 + k * 0.2); f.y += f.v * dt; f.x += (Math.cos(f.ph) * f.sw + wind * f.v) * dt;
        if (f.y > h + 24) { L[i] = this.make(p, false); continue; }
        g.globalAlpha = f.a;
        const d = f.r * (k === 2 ? 2.2 : 2.8);
        g.drawImage(spr, f.x - d, f.y - d, d * 2, d * 2);
      }
    });
    g.globalAlpha = 1;
  }
}

/** 굴뚝 연기 */
class Smoke {
  constructor(x, y, s) { this.x = x; this.y = y; this.s = s; this.spr = glow('rgba(176,186,206,1)', 64); this.p = Array.from({ length: 16 }, (_, i) => ({ t: (i / 16) * 8, dx: R() * 2 - 1 })); }
  draw(g, dt) {
    const s = this.s;
    for (const p of this.p) {
      p.t += dt;
      if (p.t > 8) { p.t -= 8; p.dx = R() * 2 - 1; }
      const k = p.t / 8, size = (10 + 64 * k) * s;
      g.globalAlpha = 0.2 * (1 - k) * Math.min(1, p.t * 1.5);
      g.drawImage(this.spr, this.x + (p.dx * 5 + 44 * k * k) * s - size / 2, this.y - 115 * k * s - size / 2, size, size);
    }
    g.globalAlpha = 1;
  }
}

/** 창 불빛(조금씩 일렁임) */
function windowGlow(g, wins, t, spr, k = 1) {
  g.globalCompositeOperation = 'lighter';
  wins.forEach((wn, i) => {
    const f = 0.85 + 0.15 * Math.sin(t * 1.7 + i * 2.1) * Math.sin(t * 0.9 + i);
    const d = Math.max(wn.w, wn.h) * 2.4;
    g.globalAlpha = 0.42 * f * k;
    g.drawImage(spr, wn.x - d, wn.y - d, d * 2, d * 2);
  });
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
}

/** 눈·땅 위에 번진 불빛(납작한 타원) */
function lightPool(g, x, y, rx, ry, rgb, a) {
  g.save();
  g.translate(x, y); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill();
  g.restore();
}

/** 달: phase 0 = 삭, 0.5 = 보름. 차오를 때는 오른쪽이 밝다(북반구) */
export function drawMoon(g, x, y, r, phase, a = 1) {
  g.save();
  g.translate(x, y);
  g.fillStyle = `rgba(36,44,62,${0.45 * a})`;
  g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  const fx = phase > 0.5 ? -1 : 1;
  if (fx < 0) g.scale(-1, 1);
  const k = Math.cos(phase * TAU);
  g.beginPath();
  g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  g.ellipse(0, 0, Math.max(0.01, r * Math.abs(k)), r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
  g.closePath();
  const gr = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  gr.addColorStop(0, `rgba(253,252,247,${a})`); gr.addColorStop(1, `rgba(212,217,228,${a})`);
  g.fillStyle = gr; g.fill();
  g.clip();
  if (fx < 0) g.scale(-1, 1); // 바다 무늬는 늘 같은 자리
  for (const [mx, my, mr] of [[-0.22, -0.28, 0.3], [0.18, -0.1, 0.24], [-0.02, 0.28, 0.26], [0.38, 0.32, 0.14], [-0.46, 0.1, 0.16]]) {
    const gr2 = g.createRadialGradient(mx * r, my * r, 0, mx * r, my * r, mr * r);
    gr2.addColorStop(0, `rgba(140,148,170,${0.2 * a})`); gr2.addColorStop(1, 'rgba(140,148,170,0)');
    g.fillStyle = gr2; g.beginPath(); g.arc(mx * r, my * r, mr * r, 0, TAU); g.fill();
  }
  g.restore();
}

/** 눈 덮인 땅(위 가장자리가 완만히 굽이치고, 밝은 면·그늘·반짝이) */
function snowGround(g, w, h, y0, r, s, stops) {
  const n = noise1(31);
  const p = new Path2D();
  p.moveTo(0, h);
  for (let x = 0; x <= w + 6; x += 6) p.lineTo(x, y0 + fbm(n, x / (w * 0.22), 3) * 14 * s);
  p.lineTo(w, h); p.closePath();
  g.fillStyle = vgrad(g, y0 - 10 * s, h, stops || [[0, '#aebcd8'], [0.3, '#c6d1e6'], [1, '#8798bd']]);
  g.fill(p);
  g.save(); g.clip(p);
  for (let i = 0; i < 30; i++) {
    const x = r() * w, y = y0 + r() * (h - y0), rw = (80 + r() * 280) * s, rh = (5 + r() * 15) * s;
    g.fillStyle = r() < 0.5 ? 'rgba(236,243,252,0.16)' : 'rgba(64,84,134,0.13)';
    g.beginPath(); g.ellipse(x, y, rw, rh, 0, 0, TAU); g.fill();
  }
  for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(255,255,255,${(0.2 + r() * 0.55).toFixed(2)})`; const q = Math.max(1, s); g.fillRect(r() * w, y0 + r() * (h - y0), q, q); }
  g.restore();
  return p;
}

/** 눈 덮인 밤 바탕(하늘·달·엷은 구름·눈 덮인 바위산·먼 숲·눈밭) — 겨울과 크리스마스가 함께 쓴다 */
function snowNight(g, w, h, r, o = {}) {
  const s = Math.min(w, h) / 800;
  g.fillStyle = vgrad(g, 0, h * 0.7, [[0, '#03071a'], [0.5, '#0b1636'], [0.85, '#1b2b54'], [1, '#2d4170']]);
  g.fillRect(0, 0, w, h);
  const far = ridgeLine(w, h * 0.585, h * 0.085, { seed: 5, scale: 0.26, oct: 6, sharp: 0.55, peaks: [{ x: 0.27, w: 0.1, h: 0.9 }, { x: 0.68, w: 0.08, h: 0.55 }] });
  if (o.milky) { // 은하수(엷은 띠와 아주 작은 별)
    g.save();
    g.translate(w * 0.35, h * 0.2); g.rotate(-0.5);
    const gr = g.createLinearGradient(0, -h * 0.09, 0, h * 0.09);
    gr.addColorStop(0, 'rgba(160,175,230,0)'); gr.addColorStop(0.5, 'rgba(170,185,235,0.08)'); gr.addColorStop(1, 'rgba(160,175,230,0)');
    g.fillStyle = gr; g.fillRect(-w, -h * 0.09, w * 2.4, h * 0.18);
    for (let i = 0; i < 600; i++) { g.fillStyle = `rgba(225,232,255,${(0.08 + r() * 0.3).toFixed(2)})`; g.fillRect((r() - 0.4) * w * 2, (r() + r() + r() - 1.5) * h * 0.06, 0.9, 0.9); }
    g.restore();
  }
  for (let i = 0; i < (o.stars ?? 100); i++) {
    const y = Math.pow(r(), 1.5) * h * 0.55;
    g.fillStyle = `rgba(228,236,255,${((0.2 + r() * 0.6) * (1 - y / (h * 0.6))).toFixed(2)})`;
    const q = (0.5 + r()) * Math.max(1, s); g.fillRect(r() * w, y, q, q);
  }
  const mx = w * (o.moonX ?? 0.8), my = h * (o.moonY ?? 0.16), mr = Math.min(w, h) * 0.034;
  const halo = g.createRadialGradient(mx, my, mr, mx, my, mr * 15);
  halo.addColorStop(0, 'rgba(175,195,245,0.3)'); halo.addColorStop(0.3, 'rgba(120,145,215,0.1)'); halo.addColorStop(1, 'rgba(90,110,180,0)');
  g.fillStyle = halo; g.fillRect(mx - mr * 15, my - mr * 15, mr * 30, mr * 30);
  drawMoon(g, mx, my, mr, o.phase ?? 0.5, 1);
  for (let i = 0; i < (o.clouds ?? 5); i++) { // 달빛에 비친 엷은 구름
    const cy = h * (0.07 + r() * 0.36), cx = r() * w, cw = (220 + r() * 380) * s, ch = (14 + r() * 22) * s;
    const near = Math.max(0, 1 - Math.hypot(cx - mx, cy - my) / (w * 0.45));
    g.save(); g.translate(cx, cy); g.scale(1, ch / (cw / 2));
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, cw / 2);
    gr.addColorStop(0, `rgba(${150 + 70 * near | 0},${165 + 60 * near | 0},${212 + 30 * near | 0},${(0.06 + 0.14 * near).toFixed(3)})`); gr.addColorStop(1, 'rgba(120,140,190,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, cw / 2, 0, TAU); g.fill(); g.restore();
  }
  // 먼 바위산(눈 덮임): 능선 아래로 흐르는 결(밝은 눈 비탈·어두운 골짜기)
  const fp = ridgePath(far, h);
  g.fillStyle = vgrad(g, h * 0.42, h * 0.7, [[0, '#8193b8'], [1, '#3b4b72']]);
  g.fill(fp);
  g.save(); g.clip(fp);
  const nz = noise1(77), lit = (o.moonX ?? 0.8) > 0.5 ? 1 : -1;
  for (let x = 0; x < w; x += 2 * s) {
    const top = ridgeY(far, x), slope = (ridgeY(far, x + 4) - ridgeY(far, x - 4)) * lit;
    const v = fbm(nz, x / (w * 0.025), 3) - slope * 0.08, len = (25 + 90 * Math.abs(fbm(nz, x / (w * 0.05) + 3, 2))) * s;
    g.strokeStyle = v > 0 ? `rgba(226,234,252,${Math.min(0.3, 0.18 * v).toFixed(3)})` : `rgba(18,26,50,${Math.min(0.4, -0.3 * v).toFixed(3)})`;
    g.lineWidth = 1.6 * s;
    g.beginPath(); g.moveTo(x, top - 1); g.lineTo(x + len * 0.25 * fbm(nz, x / (w * 0.08) + 9, 2), top + len); g.stroke();
  }
  g.fillStyle = vgrad(g, h * 0.56, h * 0.7, [[0, 'rgba(58,76,120,0)'], [1, 'rgba(58,76,120,0.9)']]);
  g.fillRect(0, h * 0.5, w, h * 0.2);
  g.restore();
  // 가까운 눈밭 언덕과 능선을 따라 늘어선 숲
  const near = ridgeLine(w, h * 0.69, h * 0.028, { seed: 9, scale: 0.33, oct: 4 });
  for (let x = -10; x < w + 10; x += (2.5 + r() * 4.5) * s) {
    const hh = (8 + r() * 15) * s * (0.55 + 0.6 * Math.abs(Math.sin(x / w * 6.3 + 1)));
    spruce(g, x, ridgeY(near, x) + (2 + r() * 4) * s, hh, { rng: r, color: '#1b2847', width: 0.27, snow: 0.6, snowShade: '#5a6c96' });
  }
  g.fillStyle = vgrad(g, h * 0.66, h, [[0, '#7c8eb5'], [0.4, '#6b7ca5'], [1, '#55658e']]);
  g.fill(ridgePath(near, h));
  return { far, near, moon: [mx, my, mr] };
}

/** 눈밭 위 발자국(점선처럼 이어진 두 줄) */
function footprints(g, pts, s, col = 'rgba(64,80,128,0.42)') {
  let side = 1;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], a = Math.atan2(y1 - y0, x1 - x0), k = s * (0.6 + 0.8 * (y1 / (pts[pts.length - 1][1] || 1)));
    const nx = -Math.sin(a) * 3.2 * k * side, ny = Math.cos(a) * 3.2 * k * side;
    g.fillStyle = col;
    g.beginPath(); g.ellipse(x1 + nx, y1 + ny * 0.5, 2.6 * k, 1.5 * k, a, 0, TAU); g.fill();
    g.fillStyle = 'rgba(225,234,250,0.25)';
    g.beginPath(); g.ellipse(x1 + nx, y1 + ny * 0.5 - 1.2 * k, 2.4 * k, 0.6 * k, a, 0, TAU); g.fill();
    side = -side;
  }
}
const bez = (p0, p1, p2, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]]; });

/** 반짝이는 눈 결정(맑은 밤 눈밭) */
function makeSparkles(r, w, y0, h, n) { return Array.from({ length: n }, () => ({ x: r() * w, y: y0 + Math.pow(r(), 0.7) * (h - y0), ph: r() * TAU, sp: 0.6 + r() * 1.6 })); }
function drawSparkles(g, sp, t, s) {
  g.fillStyle = '#ffffff';
  for (const p of sp) {
    const a = Math.sin(t * p.sp + p.ph);
    if (a < 0.86) continue;
    g.globalAlpha = (a - 0.86) / 0.14;
    const q = 1.6 * Math.max(1, s);
    g.fillRect(p.x - q, p.y, q * 2 + 1, 1); g.fillRect(p.x, p.y - q, 1, q * 2 + 1);
  }
  g.globalAlpha = 1;
}

// ───────── 겨울(눈): 눈 내리는 밤 숲 ─────────
// 달빛 고인 빈터를 가운데 두고 눈 덮인 가문비 숲이 둘러싼다. 나무 그림자는 달 반대쪽으로 길게 눕는다.
export class Winter {
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800), r = seeded(1207);
    const portrait = w / h < 0.9;
    const bg = (this.bg = canvas(w, h)), g = bg.getContext('2d');
    const moonX = portrait ? 0.72 : 0.78;
    const sky = snowNight(g, w, h, r, { stars: 45, phase: 0.62, moonX, clouds: 8 });
    const cx = w * (portrait ? 0.46 : 0.44), dir = moonX > 0.5 ? -1 : 1;
    // 숲: 먼 것부터. 앞으로 올수록 빈터(가운데)를 넓게 비운다
    const trees = [];
    for (let i = 0; i < (portrait ? 34 : 58); i++) {
      const k = Math.pow(r(), 0.85), by = h * (0.705 + 0.15 * k), gap = w * (0.05 + 0.2 * k);
      let x = r() * w;
      if (Math.abs(x - cx) < gap) x = cx + (x < cx ? -1 : 1) * (gap + r() * w * 0.09);
      trees.push({ x, by, k, hh: h * (0.045 + 0.06 * r()) * (0.8 + 2.4 * k) });
    }
    trees.sort((a, b) => a.by - b.by);
    for (const tr of trees) {
      // 달빛 그림자(가늘고 길게)
      g.fillStyle = `rgba(26,38,82,${(0.18 + 0.16 * tr.k).toFixed(3)})`;
      g.beginPath();
      g.moveTo(tr.x - tr.hh * 0.12, tr.by); g.lineTo(tr.x + tr.hh * 0.12, tr.by);
      g.lineTo(tr.x + dir * tr.hh * 1.25, tr.by + tr.hh * 0.1); g.closePath(); g.fill();
      const far = 1 - tr.k;
      spruce(g, tr.x, tr.by, tr.hh, {
        rng: r, color: mixc('#0f1c33', '#41557f', far * 0.55), lit: mixc('#1d304f', '#5a6f9a', far * 0.5), lightSide: -dir,
        snow: 0.85, snowColor: '#dde7f6', snowShade: '#8798bd', width: 0.3,
      });
    }
    // 빈터: 달빛 고인 눈, 눈 덮인 바위, 어린 가문비
    g.globalCompositeOperation = 'lighter';
    lightPool(g, cx + dir * -w * 0.04, h * 0.84, w * 0.24, h * 0.045, '150,175,235', 0.16);
    g.globalCompositeOperation = 'source-over';
    const snowRock = (x, y, rw, rh) => rock(g, x, y, rw, rh, { rng: r, light: '#eef3fb', color: '#c3cee3', dark: '#7586ad', rim: 'rgba(255,255,255,0.55)' });
    snowRock(cx - w * 0.11, h * 0.864, 52 * s, 24 * s);
    snowRock(cx - w * 0.07, h * 0.87, 30 * s, 14 * s);
    snowRock(cx + w * 0.13, h * 0.85, 38 * s, 17 * s);
    for (const [fx, fy, fh] of [[0.03, 0.845, 0.075], [0.075, 0.857, 0.05], [-0.12, 0.84, 0.06]]) {
      spruce(g, cx + w * fx, h * fy, h * fh, { rng: r, color: '#12203a', lit: '#1f3354', lightSide: -dir, snow: 0.95, snowColor: '#e4ecf8', snowShade: '#8a9bc0', width: 0.34 });
    }
    // 앞 눈 둔덕과 여우 발자국
    snowGround(g, w, h, h * 0.885, r, s, [[0, '#a5b4d4'], [0.35, '#bccae3'], [1, '#7d8eb6']]);
    footprints(g, bez([w * 0.1, h * 1.02], [cx, h * 0.93], [cx + w * 0.24, h * 0.89], 30), s * 0.8, 'rgba(64,80,128,0.36)');
    // 앞 큰 가문비(가장자리를 감싼다)
    const big = portrait ? [[-0.02, 1.04, 0.62], [0.99, 1.03, 0.5]] : [[0.035, 1.04, 0.74], [0.95, 1.05, 0.82], [0.84, 0.99, 0.4]];
    for (const [fx, fy, fh] of big) spruce(g, w * fx, h * fy, h * fh, { rng: r, color: '#0b1527', lit: '#16253e', lightSide: -dir, snow: 0.8, snowColor: '#d9e3f3', snowShade: '#6f80a8', width: 0.32 });
    grainOver(g, w, h, 0.035);
    vignette(g, w, h, 0.45);
    // 움직이는 것들
    this.stars = makeStars(r, w, h * 0.5, s, 70, sky.far);
    this.snow = new Snowfall(w, h, s, portrait ? 0.7 : 1);
    this.sparkles = makeSparkles(r, w, h * 0.74, h, 60);
  }
  draw(g, w, h, dt) {
    const t = (this.t += dt);
    g.drawImage(this.bg, 0, 0);
    drawStars(g, this.stars, t, 0.5);
    drawSparkles(g, this.sparkles, t, this.s);
    this.snow.draw(g, dt, 0.08);
  }
}

// ───────── 겨울(맑음): 맑고 찬 겨울 아침 ─────────
// 낮게 뜬 해, 얼어붙은 호수(눈가루·금), 잎 다 진 숲과 큰 나무(가지에 서리), 눈밭에 길게 누운 파란 그림자,
// 공중에 반짝이는 얼음 결정. 겨울(눈)과는 시간·장소·나무가 다 다르다.

/** 잎 진 나무 + 서리: 같은 가지를 연한 색으로 조금 위에 먼저 그려 윗가장자리에 흰 테가 남게 */
function frosty(g, x, base, hgt, o, s) {
  const seed = Math.floor((o.rng || Math.random)() * 1e9);
  g.save(); g.translate(0, -1.1 * Math.max(1, s)); g.globalAlpha = 0.75;
  broadleaf(g, x, base, hgt, { ...o, rng: seeded(seed), bark: '#eef3f8', barkLit: null, leaves: null });
  g.restore();
  broadleaf(g, x, base, hgt, { ...o, rng: seeded(seed), leaves: null });
}

export class WinterMorning {
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800), r = seeded(2027);
    const portrait = w / h < 0.9;
    const yI = (this.yI = h * 0.605), yN = (this.yN = h * 0.79);
    const bg = (this.bg = canvas(w, h)), g = bg.getContext('2d');
    // 하늘: 위는 맑고 찬 파랑, 지평선 쪽은 낮은 해에 엷게 물듦
    g.fillStyle = vgrad(g, 0, yI, [[0, '#5a80b6'], [0.42, '#8eadd3'], [0.74, '#c9d7e6'], [0.9, '#ece2d8'], [1, '#f3e2d0']]);
    g.fillRect(0, 0, w, yI + 2);
    const sx = (this.sx = w * (portrait ? 0.56 : 0.4)), sy = (this.sy = h * (portrait ? 0.45 : 0.47)), sr = Math.min(w, h) * 0.026;
    const halo = g.createRadialGradient(sx, sy, sr * 0.8, sx, sy, sr * 20);
    halo.addColorStop(0, 'rgba(255,248,232,0.85)'); halo.addColorStop(0.08, 'rgba(255,242,220,0.45)');
    halo.addColorStop(0.35, 'rgba(250,236,214,0.12)'); halo.addColorStop(1, 'rgba(250,236,214,0)');
    g.fillStyle = halo; g.fillRect(sx - sr * 20, sy - sr * 20, sr * 40, sr * 40);
    const disk = g.createRadialGradient(sx, sy, 0, sx, sy, sr);
    disk.addColorStop(0, '#ffffff'); disk.addColorStop(0.7, '#fffdf7'); disk.addColorStop(1, '#fff3dc');
    g.fillStyle = disk; g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
    // 새털구름(가늘고 비스듬한 흰 줄)
    for (let i = 0; i < 7; i++) {
      const cy = h * (0.08 + r() * 0.26), cx = r() * w, len = (180 + r() * 340) * s;
      g.save(); g.translate(cx, cy); g.rotate(-0.12 + (r() - 0.5) * 0.1);
      for (let j = 0; j < 14; j++) {
        const gr = g.createLinearGradient(-len / 2, 0, len / 2, 0), a = 0.05 + 0.08 * r();
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${a.toFixed(3)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(-len / 2 + (r() - 0.5) * len * 0.3, (r() - 0.5) * 18 * s, len * (0.5 + 0.5 * r()), Math.max(1, (1 + r() * 2) * s));
      }
      g.restore();
    }
    // 먼 산(눈 덮인 능선, 해 쪽 비탈이 밝다)
    const r1 = ridgeLine(w, h * 0.535, h * 0.07, { seed: 61, scale: 0.24, oct: 6, sharp: 0.5, peaks: [{ x: 0.62, w: 0.1, h: 0.8 }, { x: 0.86, w: 0.07, h: 0.5 }] });
    const fp = ridgePath(r1, h);
    g.fillStyle = vgrad(g, h * 0.44, yI, [[0, '#a7b6cc'], [1, '#c3ccd8']]); g.fill(fp);
    g.save(); g.clip(fp);
    const nz = noise1(91);
    for (let x = 0; x < w; x += 2 * s) {
      const top = ridgeY(r1, x), slope = -(ridgeY(r1, x + 4) - ridgeY(r1, x - 4));
      const v = fbm(nz, x / (w * 0.022), 3) + slope * 0.06, len = (20 + 70 * Math.abs(fbm(nz, x / (w * 0.05) + 3, 2))) * s;
      g.strokeStyle = v > 0 ? `rgba(250,250,252,${Math.min(0.5, 0.3 * v).toFixed(3)})` : `rgba(92,104,134,${Math.min(0.3, -0.22 * v).toFixed(3)})`;
      g.lineWidth = 1.6 * s;
      g.beginPath(); g.moveTo(x, top - 1); g.lineTo(x + len * 0.25 * fbm(nz, x / (w * 0.08) + 9, 2), top + len); g.stroke();
    }
    g.restore();
    // 찬 안개(지평선 가까이 엷게)
    g.fillStyle = vgrad(g, h * 0.5, yI, [[0, 'rgba(236,240,246,0)'], [1, 'rgba(236,240,246,0.55)']]); g.fillRect(0, h * 0.5, w, yI - h * 0.5);
    // 건너편 언덕의 잎 진 숲: 가는 줄기와 엷은 잔가지 덩이
    const r2 = ridgeLine(w, h * 0.578, h * 0.022, { seed: 67, scale: 0.3, oct: 4 });
    g.fillStyle = vgrad(g, h * 0.55, yI, [[0, '#9a96a6'], [1, '#867f8c']]); g.fill(ridgePath(r2, h));
    const trunks = new Path2D(), fuzz = new Path2D(), fuzz2 = new Path2D();
    for (let x = -4; x < w + 4; x += (1.4 + r() * 2.2) * s) {
      const top = ridgeY(r2, x) - (6 + r() * 16) * s, bot = yI;
      trunks.moveTo(x, bot); trunks.lineTo(x + (r() - 0.5) * 2 * s, top);
      for (let j = 0; j < 3; j++) {
        const px = x + (r() - 0.5) * 8 * s, py = top + r() * (bot - top) * 0.45, rad = (2 + r() * 4) * s;
        const P = r() < 0.5 ? fuzz : fuzz2;
        P.moveTo(px + rad, py); P.ellipse(px, py, rad, rad * 1.3, 0, 0, TAU);
      }
    }
    g.fillStyle = 'rgba(112,100,116,0.22)'; g.fill(fuzz);
    g.fillStyle = 'rgba(150,140,150,0.2)'; g.fill(fuzz2);
    g.strokeStyle = 'rgba(88,78,92,0.55)'; g.lineWidth = Math.max(0.6, 0.8 * s); g.stroke(trunks);
    // 건너편 물가의 눈 띠
    g.fillStyle = '#eef2f7';
    g.beginPath(); g.moveTo(0, yI + 2 * s);
    for (let x = 0; x <= w + 6; x += 6) g.lineTo(x, yI - (1 + 1.5 * Math.abs(Math.sin(x / w * 23))) * s);
    g.lineTo(w, yI + 2 * s); g.closePath(); g.fill();
    // 얼음: 하늘·숲이 흐릿하게 비치고, 눈가루가 바람결로 쓸린 자국과 금이 있다
    const snap = copyOf(bg);
    g.fillStyle = vgrad(g, yI, yN, [[0, '#d5dfe9'], [0.45, '#b7c8d9'], [1, '#9db2c8']]); g.fillRect(0, yI, w, h - yI);
    reflect(g, snap, w, yI, h * 0.06, 0.2, yI + h * 0.06);
    g.fillStyle = 'rgba(226,234,243,0.5)'; g.fillRect(0, yI, w, yN - yI + 10 * s);
    for (let i = 0; i < 18; i++) { // 눈이 쓸려 나간 맑은 얼음(조금 어둡고 푸르다)
      const k = Math.pow(r(), 0.8), y = yI + 6 * s + k * (yN - yI), rw = (60 + r() * 260) * s * (0.4 + k), rh = (3 + r() * 8) * s * (0.4 + k);
      g.fillStyle = `rgba(74,104,142,${(0.06 + 0.1 * r()).toFixed(3)})`;
      g.beginPath(); g.ellipse(r() * w, y, rw, rh, 0, 0, TAU); g.fill();
    }
    for (let i = 0; i < 90; i++) {
      const k = Math.pow(r(), 0.9), y = yI + 3 * s + k * (yN - yI), rw = (30 + r() * 220) * s * (0.35 + k), rh = (1.5 + r() * 5) * s * (0.4 + k);
      g.fillStyle = `rgba(246,249,253,${(0.15 + 0.4 * r()).toFixed(2)})`;
      g.beginPath(); g.ellipse(r() * w, y, rw, rh, (r() - 0.5) * 0.04, 0, TAU); g.fill();
    }
    for (let i = 0; i < 16; i++) { // 금(흰 선 + 그늘 선)
      let x = r() * w, y = yI + (0.15 + 0.85 * r()) * (yN - yI);
      const k = (y - yI) / (yN - yI), pts = [[x, y]];
      const dx = r() < 0.5 ? -1 : 1;
      for (let j = 0; j < 9; j++) { x += (16 + r() * 50) * s * (0.4 + k) * (r() < 0.2 ? -dx : dx); y += (r() - 0.5) * 7 * s * (0.4 + k); pts.push([x, y]); }
      for (const [col, dy] of [['rgba(60,84,118,0.3)', 1], ['rgba(255,255,255,0.65)', 0]]) {
        g.strokeStyle = col; g.lineWidth = Math.max(0.7, 1.1 * s * (0.5 + k));
        g.beginPath(); pts.forEach(([px, py], j) => (j ? g.lineTo(px, py + dy) : g.moveTo(px, py + dy))); g.stroke();
      }
    }
    // 해 아래 얼음이 번들거린다(물결 줄이 아니라 부드러운 빛)
    g.save(); g.translate(sx, yI + (yN - yI) * 0.25); g.scale(1, 2.6);
    const gl = g.createRadialGradient(0, 0, 0, 0, 0, 70 * s);
    gl.addColorStop(0, 'rgba(255,250,238,0.55)'); gl.addColorStop(0.4, 'rgba(255,246,230,0.2)'); gl.addColorStop(1, 'rgba(255,246,230,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, 70 * s, 0, TAU); g.fill();
    g.restore();
    // 이쪽 물가: 얇게 쌓인 눈 사이로 마른 풀이 비친다
    const nb = new Path2D(), n = noise1(57);
    nb.moveTo(0, h);
    for (let x = 0; x <= w + 6; x += 6) nb.lineTo(x, yN + fbm(n, x / (w * 0.12), 3) * 7 * s);
    nb.lineTo(w, h); nb.closePath();
    g.fillStyle = vgrad(g, yN - 6 * s, h, [[0, '#e6ecf2'], [0.45, '#d4dde8'], [1, '#b3c0d1']]); g.fill(nb);
    g.save(); g.clip(nb);
    g.strokeStyle = 'rgba(84,108,146,0.35)'; g.lineWidth = 5 * s; g.stroke(nb); // 얼음과 땅이 만나는 그늘
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.6 * s; g.save(); g.translate(0, 3.5 * s); g.stroke(nb); g.restore();
    for (let i = 0; i < 26; i++) { // 눈 결(밝은 둔덕·옅은 그늘)
      const x = r() * w, y = yN + r() * (h - yN), rw = (60 + r() * 260) * s, rh = (4 + r() * 12) * s;
      g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.3)' : 'rgba(120,145,185,0.12)';
      g.beginPath(); g.ellipse(x, y, rw, rh, 0, 0, TAU); g.fill();
    }
    g.restore();
    // 큰 나무 자리(해가 왼쪽 낮게 → 그림자는 오른쪽으로 길게)
    // [x, 밑동, 높이, 기울기]
    const left = portrait ? [[-0.02, 0.96, 0.44, -0.06]] : [[0.075, 0.955, 0.66, -0.06], [0.2, 0.915, 0.3, 0.04]];
    const oak = portrait ? [1.02, 0.95, 0.38] : [0.885, 0.945, 0.6];
    g.save(); g.clip(nb);
    const shadow = (x, base, len, wd) => {
      const gr = g.createLinearGradient(x, base, x + len, base + len * 0.05);
      gr.addColorStop(0, 'rgba(78,108,164,0.45)'); gr.addColorStop(1, 'rgba(78,108,164,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x - wd, base); g.lineTo(x + wd, base); g.lineTo(x + len, base + len * 0.06 + wd * 2); g.lineTo(x + len, base + len * 0.04); g.closePath(); g.fill();
    };
    for (const [fx, fb, fh] of left) shadow(w * fx, h * fb, h * fh * 1.4, h * fh * 0.035);
    shadow(w * oak[0], h * oak[1], h * oak[2] * 1.3, h * oak[2] * 0.04);
    g.restore();
    // 마른 풀·갈대(물가에 길게, 눈밭엔 짧게)
    const grass = ['#b8a27a', '#9d8762', '#cbb994', '#857257'], gn = noise1(63);
    for (let x = 0; x < w; x += (1.5 + r() * 4) * s) { // 물가 갈대: 무더기로 모였다 끊긴다
      const d = fbm(gn, x / (w * 0.05), 3);
      if (d < -0.05 || r() < 0.25) continue;
      tuft(g, x, yN + (2 + r() * 6) * s, (6 + r() * 14 + 22 * d) * s, { rng: r, n: 5, color: grass[Math.floor(r() * 4)], width: Math.max(0.6, 0.9 * s), lean: 0.15 });
    }
    for (let c = 0; c < 46; c++) { // 눈 위로 비친 마른 풀(무더기)
      const cx = r() * w, k0 = Math.pow(r(), 0.8), cy = yN + 14 * s + k0 * (h - yN - 14 * s);
      for (let i = 0, m = 3 + Math.floor(r() * 8); i < m; i++) {
        const k = (cy - yN) / (h - yN), x = cx + (r() - 0.5) * 60 * s * (0.4 + k), y = cy + (r() - 0.5) * 10 * s * (0.4 + k);
        tuft(g, x, y, (4 + r() * 10) * s * (0.6 + k), { rng: r, n: 4, color: grass[Math.floor(r() * 4)], width: Math.max(0.5, 0.8 * s * (0.6 + k)), lean: 0.1 });
      }
    }
    // 잎 다 진 큰 나무(양쪽) — 가지 윗가장자리에 서리
    frosty(g, w * oak[0], h * oak[1], h * oak[2], { rng: r, bark: '#3d3532', barkLit: '#8a8078', lightSide: -1, spread: 0.64, up: 0.07, trunk: 0.28, width: 0.046, taper: 0.62, depth: 8 }, s);
    for (const [fx, fb, fh, lean] of left) frosty(g, w * fx, h * fb, h * fh, { rng: r, bark: '#43393a', barkLit: '#8d8380', lightSide: -1, lean, spread: 0.7, up: 0.1, trunk: 0.3, width: 0.044, taper: 0.62, depth: fh > 0.4 ? 8 : 7 }, s);
    // 앞 마른 풀 몇 포기(가까이, 크게)
    for (let i = 0; i < 18; i++) tuft(g, r() * w, h * (0.97 + 0.04 * r()), (18 + r() * 26) * s, { rng: r, n: 7, color: grass[Math.floor(r() * 4)], width: Math.max(0.8, 1.3 * s), lean: 0.2 });
    grainOver(g, w, h, 0.025);
    vignette(g, w, h, 0.25);
    // 움직이는 것들
    this.dust = Array.from({ length: 120 }, () => ({ x: R() * w, y: rr(0.4, 0.95) * h, vx: rr(-5, 7) * s, vy: rr(-2, 3) * s, ph: R() * TAU, sp: rr(1.2, 3.6), z: R() }));
    this.drift = Array.from({ length: 8 }, () => this.streak(true));
    this.mist = Array.from({ length: 4 }, (_, i) => ({ x: R() * w, y: yI + (0.1 + 0.25 * i) * (yN - yI), v: rr(3, 8) * s, a: rr(0.05, 0.1) }));
    this.mistSpr = glow('rgba(244,247,251,1)', 64);
    this.glints = Array.from({ length: 50 }, () => ({ y: R(), x: R() * 2 - 1, ph: R() * TAU, sp: rr(1, 3) }));
  }
  /** 얼음 위로 바람에 쓸려 가는 눈가루 한 줄기 */
  streak(any) {
    const { w, s, yI, yN } = this, k = R();
    return { k, y: yI + 4 * s + k * (yN - yI - 6 * s), x: any ? R() * w * 1.3 : -R() * w * 0.3, len: rr(60, 220) * s * (0.5 + k), v: rr(18, 46) * s * (0.5 + k), a: rr(0.08, 0.2) };
  }
  draw(g, w, h, dt) {
    const t = (this.t += dt), { s, yI, yN, sx, sy } = this;
    g.drawImage(this.bg, 0, 0);
    // 얼음 위 엷은 김
    for (const m of this.mist) {
      m.x += m.v * dt; if (m.x > w * 1.3) m.x = -w * 0.3;
      g.globalAlpha = m.a;
      g.drawImage(this.mistSpr, m.x - w * 0.22, m.y - 14 * s, w * 0.44, 28 * s);
    }
    g.globalAlpha = 1;
    // 쓸려 가는 눈가루
    for (let i = 0; i < this.drift.length; i++) {
      const d = this.drift[i];
      d.x += d.v * dt;
      if (d.x - d.len > w) { this.drift[i] = this.streak(false); continue; }
      const th = Math.max(1, 1.2 * s * (0.5 + d.k));
      for (let j = 0; j < 3; j++) { g.fillStyle = `rgba(250,252,255,${(d.a * (1 - j * 0.3)).toFixed(3)})`; g.fillRect(d.x - d.len * (1 - j * 0.25), d.y - j * th * 0.3, d.len * (1 - j * 0.25), th); }
    }
    // 해 아래 얼음 반짝임
    g.globalCompositeOperation = 'lighter';
    for (const p of this.glints) {
      const a = Math.sin(t * p.sp + p.ph);
      if (a < 0.65) continue;
      const k = p.y, y = yI + 2 * s + k * (yN - yI - 4 * s), x = sx + p.x * (18 + 90 * k) * s;
      g.fillStyle = `rgba(255,248,232,${((a - 0.65) * 1.8).toFixed(3)})`;
      g.fillRect(x - (3 + 8 * k) * s, y, (6 + 16 * k) * s, Math.max(1, s));
    }
    // 공중의 얼음 결정(해 가까이일수록 밝다)
    for (const p of this.dust) {
      p.x += (p.vx + Math.sin(t * 0.3 + p.ph) * 3 * s) * dt; p.y += p.vy * dt;
      if (p.x < -10) p.x = w + 10; else if (p.x > w + 10) p.x = -10;
      if (p.y > h * 0.95) p.y = h * 0.4; else if (p.y < h * 0.4) p.y = h * 0.95;
      const tw = Math.sin(t * p.sp + p.ph);
      if (tw < 0.4) continue;
      const near = Math.max(0, 1 - Math.hypot(p.x - sx, p.y - sy) / (w * 0.35));
      const a = Math.min(1, (tw - 0.4) * 1.5 * (0.25 + 0.35 * p.z + 0.8 * near));
      const q = (0.7 + 1.2 * p.z) * Math.max(1, s);
      g.fillStyle = `rgba(255,252,240,${a.toFixed(3)})`;
      g.fillRect(p.x, p.y, q, q);
      if (a > 0.8 && p.z > 0.55 && p.y > yI) { const L = q * 2.2; g.fillRect(p.x - L + q / 2, p.y + q / 2 - 0.5, L * 2, 1); g.fillRect(p.x + q / 2 - 0.5, p.y - L + q / 2, 1, L * 2); }
    }
    g.globalCompositeOperation = 'source-over';
  }
}

// ───────── 크리스마스(눈 오는 밤, 불 켜진 오두막과 장식한 트리) ─────────
const LIGHT_COLS = ['#ff5a4f', '#ffd45a', '#62d68a', '#6ab0ff', '#ffe7b8'];

function bauble(g, x, y, r, col) {
  const c = hex(col);
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
  gr.addColorStop(0, css(mixa(c, [255, 255, 255], 0.6)));
  gr.addColorStop(0.35, css(c));
  gr.addColorStop(1, css(mixa(c, [5, 5, 20], 0.62)));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.fillStyle = '#c9a54a'; g.fillRect(x - r * 0.28, y - r * 1.12, r * 0.56, r * 0.3);
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(x - r * 0.38, y - r * 0.42, r * 0.15, 0, TAU); g.fill();
}
function starPath(g, x, y, r1, r2, n = 5) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, rad = i % 2 ? r2 : r1; g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  g.closePath();
}

/** 장식한 트리: 가문비 + 구슬 줄 + 방울 + 별. 돌려줌: 전구 자리, 별 */
function xmasTree(g, x, base, hgt, r, s) {
  spruce(g, x, base, hgt, { rng: r, color: '#0c281b', lit: '#1a4a31', lightSide: -1, snow: 0.32, snowColor: '#e9f0fa', snowShade: '#9fb0cf', width: 0.34, trunk: '#2a1a12' });
  const half = (t) => hgt * 0.34 * 0.86 * (1 - t);
  const at = (t, u) => [x + u * half(t), base - hgt * 0.06 - (hgt * 0.94) * t];
  // 구슬 줄(왼쪽 위에서 오른쪽 아래로 늘어진 곡선 여럿)
  for (let k = 0; k < 6; k++) {
    const t0 = 0.12 + k * 0.13, t1 = t0 - 0.07;
    if (t1 < 0.05) continue;
    const [ax, ay] = at(t0 + 0.02, -0.92), [bx, by] = at(t1, 0.92);
    const sag = hgt * 0.035 * (1 - t0 * 0.5);
    const n = Math.max(8, Math.round(Math.hypot(bx - ax, by - ay) / (3.6 * s)));
    for (let i = 0; i <= n; i++) {
      const u = i / n, px = lerp(ax, bx, u), py = lerp(ay, by, u) + Math.sin(Math.PI * u) * sag;
      g.fillStyle = 'rgba(236,198,112,0.95)'; g.beginPath(); g.arc(px, py, 1.25 * Math.max(0.8, s), 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,245,210,0.9)'; g.fillRect(px - 0.4 * s, py - 0.8 * s, 0.8 * s, 0.8 * s);
    }
  }
  // 방울
  const cols = ['#c8302c', '#d9a93a', '#c9ced8', '#3b6fd0', '#8f2a4a', '#2f8a5a'];
  for (let i = 0; i < 26; i++) {
    const t = 0.06 + r() * 0.78, [bx, by] = at(t, (r() * 2 - 1) * 0.8);
    bauble(g, bx, by, Math.max(2.2, hgt * 0.017 * (1 - t * 0.45)), cols[i % cols.length]);
  }
  // 전구 자리(매 프레임 반짝임)
  const lights = [];
  for (let i = 0; i < 80; i++) {
    const t = 0.03 + r() * 0.9, [lx, ly] = at(t, (r() * 2 - 1) * 0.9);
    lights.push({ x: lx, y: ly, c: r() < 0.62 ? LIGHT_COLS[4] : LIGHT_COLS[Math.floor(r() * 4)], ph: r() * TAU, sp: 0.6 + r() * 1.8, size: hgt * 0.022 });
  }
  // 꼭대기 별
  const sx = x, sy = base - hgt - hgt * 0.01, sr = hgt * 0.05;
  starPath(g, sx, sy, sr, sr * 0.45);
  const gr = g.createRadialGradient(sx - sr * 0.2, sy - sr * 0.25, sr * 0.05, sx, sy, sr);
  gr.addColorStop(0, '#fff8d2'); gr.addColorStop(0.5, '#f4cf62'); gr.addColorStop(1, '#c08a24');
  g.fillStyle = gr; g.fill();
  g.strokeStyle = 'rgba(120,80,20,0.6)'; g.lineWidth = Math.max(0.6, sr * 0.04); g.stroke();
  return { lights, star: { x: sx, y: sy, r: sr } };
}

/** 눈 쌓인 나무 울타리 */
function fence(g, x0, x1, yAt, hgt, s) {
  const step = hgt * 1.35;
  const posts = [];
  for (let x = x0; x <= x1; x += step) posts.push([x, yAt(x)]);
  g.lineCap = 'butt';
  for (const k of [0.38, 0.75]) { // 가로대
    g.strokeStyle = '#2b2026'; g.lineWidth = Math.max(1, hgt * 0.1);
    g.beginPath(); posts.forEach(([x, y], i) => (i ? g.lineTo(x, y - hgt * k) : g.moveTo(x, y - hgt * k))); g.stroke();
    g.strokeStyle = 'rgba(232,239,250,0.85)'; g.lineWidth = Math.max(0.8, hgt * 0.045);
    g.beginPath(); posts.forEach(([x, y], i) => (i ? g.lineTo(x, y - hgt * k - hgt * 0.06) : g.moveTo(x, y - hgt * k - hgt * 0.06))); g.stroke();
  }
  for (const [x, y] of posts) {
    g.fillStyle = '#33262b'; g.fillRect(x - hgt * 0.06, y - hgt, hgt * 0.12, hgt);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x - hgt * 0.06, y - hgt, hgt * 0.03, hgt);
    g.fillStyle = '#e8eef9'; g.beginPath(); g.ellipse(x, y - hgt, hgt * 0.09, hgt * 0.05, 0, Math.PI, 0); g.fill();
    g.beginPath(); g.ellipse(x, y, hgt * 0.13, hgt * 0.05, 0, 0, TAU); g.fill();
  }
}

export class Christmas {
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800), r = seeded(1225);
    const portrait = w / h < 0.9;
    const bg = (this.bg = canvas(w, h)), g = bg.getContext('2d');
    const sky = snowNight(g, w, h, r, { stars: 120, phase: 0.5, moonX: portrait ? 0.2 : 0.14, moonY: 0.14, clouds: 4 });
    // 먼 마을 불빛(능선 아래 몇 군데 모여 있다)
    const town = glow('rgba(255,186,110,1)', 32);
    g.globalCompositeOperation = 'lighter';
    for (const cx of [0.12, 0.47, 0.83]) {
      for (let i = 0; i < 12; i++) {
        const x = w * (cx + (r() - 0.5) * 0.12), y = ridgeY(sky.near, x) + (3 + r() * 10) * s, d = (4 + r() * 5) * s;
        g.globalAlpha = 0.5 + r() * 0.45; g.drawImage(town, x - d, y - d, d * 2, d * 2);
        g.fillStyle = 'rgba(255,226,170,0.9)'; g.fillRect(x - 0.6 * s, y - 0.6 * s, 1.4 * s, 1.2 * s);
      }
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    // 중간 숲
    const trees = [];
    for (let i = 0; i < (portrait ? 14 : 24); i++) {
      const by = h * (0.71 + 0.06 * r());
      trees.push({ x: r() * w, by, hh: h * (0.06 + 0.1 * r()) });
    }
    trees.sort((a, b) => a.by - b.by);
    for (const tr of trees) spruce(g, tr.x, tr.by, tr.hh, { rng: r, color: '#12203a', lit: '#1b2d4b', lightSide: -1, snow: 0.85, snowColor: '#dbe5f5', snowShade: '#8596bb', width: 0.3 });
    // 울타리(오두막 뒤에서 오른쪽 끝까지)
    fence(g, w * (portrait ? 0.3 : 0.36), w + 20, (x) => h * 0.785 + (x - w * 0.36) * 0.012, 26 * s, s);
    // 오두막
    const cabX = w * (portrait ? 0.27 : 0.27), cabG = h * 0.815, cabS = Math.min(w * (portrait ? 0.3 : 0.36), 210 * s);
    const cab = (this.cab = cabin(g, cabX, cabG, cabS, { rng: r }));
    g.globalCompositeOperation = 'lighter';
    for (const wn of cab.windows.slice(0, 2)) lightPool(g, wn.x - 20 * s, cabG + 14 * s, 80 * s * cabS / (210 * s), 16 * s, '255,170,90', 0.24);
    lightPool(g, cab.lantern[0], cabG + 6 * s, 50 * s, 11 * s, '255,190,120', 0.28);
    g.globalCompositeOperation = 'source-over';
    // 가로등
    this.lamp = null;
    if (!portrait) {
      const lx = w * 0.48, lg = h * 0.865;
      g.globalCompositeOperation = 'lighter';
      lightPool(g, lx, lg + 2 * s, 110 * s, 20 * s, '255,205,140', 0.3);
      g.globalCompositeOperation = 'source-over';
      this.lamp = lamppost(g, lx, lg, h * 0.2, { snow: '#e8eef9' });
    }
    // 발자국: 문에서 가로등 쪽으로
    footprints(g, bez([cabX, cabG + 2 * s], [cabX + w * 0.1, h * 0.88], [w * (portrait ? 0.5 : 0.56), h * 1.03], 28), s);
    // 트리와 선물
    const tx = w * (portrait ? 0.7 : 0.71), tb = h * 0.885, th = Math.min(h * 0.6, w * (portrait ? 0.95 : 0.8));
    const T = xmasTree(g, tx, tb, th, r, s);
    this.lights = T.lights; this.star = T.star;
    const GW = th / 480;
    const gifts = [[-0.17, 46, 34, '#b8312b', '#f1d27a'], [0.13, 38, 44, '#2f6d4a', '#f4f4f4'], [-0.02, 30, 24, '#3a5fb0', '#e6c15a'], [0.26, 26, 20, '#d8d2c4', '#c8302c'], [-0.3, 24, 26, '#7a2f5a', '#f0d690']];
    for (const [dx, gw, gh, col, rib] of gifts.sort((a, b) => b[2] - a[2])) gift(g, tx + dx * th, tb + 6 * GW * s + gh * 0.08 * s, gw * GW * s * 1.3, gh * GW * s * 1.3, col, rib, { snow: true });
    // 앞쪽 눈 둔덕과 가장자리 나무
    snowGround(g, w, h, h * 0.94, r, s, [[0, '#a9b8d8'], [0.4, '#bfcbe4'], [1, '#8494ba']]);
    if (!portrait) for (const [fx, fy, fh] of [[0.01, 1.06, 0.62], [0.995, 1.05, 0.5]]) spruce(g, w * fx, h * fy, h * fh, { rng: r, color: '#0a1424', lit: '#14223a', lightSide: -1, snow: 0.8, snowColor: '#d9e3f3', snowShade: '#6f80a8', width: 0.32 });
    grainOver(g, w, h, 0.035);
    vignette(g, w, h, 0.42);
    // 움직이는 것들
    this.cabLights = cab.lights.map((p, i) => ({ x: p[0], y: p[1], c: LIGHT_COLS[i % 5], ph: r() * TAU, sp: 1 + r() * 2, size: 8 * s * cabS / (210 * s) }));
    this.glows = Object.fromEntries(LIGHT_COLS.map((c) => [c, glow(css(hex(c)), 32)]));
    this.starGlow = glow('rgba(255,222,140,1)', 128);
    this.lampGlow = glow('rgba(255,214,150,1)', 64);
    this.winGlow = glow('rgba(255,170,85,1)', 64);
    this.stars = makeStars(r, w, h * 0.45, s, 90, sky.far);
    this.smoke = new Smoke(cab.chimney[0], cab.chimney[1], cabS / 210);
    this.snow = new Snowfall(w, h, s, portrait ? 0.6 : 0.85);
  }
  draw(g, w, h, dt) {
    const t = (this.t += dt), s = this.s;
    g.drawImage(this.bg, 0, 0);
    drawStars(g, this.stars, t, 0.7);
    this.smoke.draw(g, dt);
    windowGlow(g, this.cab.windows, t, this.winGlow);
    g.globalCompositeOperation = 'lighter';
    const st = this.star, sg = st.r * (3.4 + 0.5 * Math.sin(t * 1.3));
    g.globalAlpha = 0.55; g.drawImage(this.starGlow, st.x - sg, st.y - sg, sg * 2, sg * 2);
    if (this.lamp) { const d = 26 * s * (1 + 0.03 * Math.sin(t * 7)); g.globalAlpha = 0.75; g.drawImage(this.lampGlow, this.lamp[0] - d, this.lamp[1] - d, d * 2, d * 2); }
    const all = this.lights.concat(this.cabLights);
    for (const L of all) {
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * L.sp + L.ph)) ** 2;
      g.globalAlpha = a;
      g.drawImage(this.glows[L.c], L.x - L.size, L.y - L.size, L.size * 2, L.size * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    const q = Math.max(1.2, 1.5 * s);
    for (const L of all) { g.fillStyle = L.c; g.fillRect(L.x - q / 2, L.y - q / 2, q, q); }
    this.snow.draw(g, dt, 0.05);
  }
}

// ───────── 봄·가을 호숫가(해 질 녘) ─────────
const LAKE = {
  spring: {
    sky: [[0, '#2a2c5a'], [0.3, '#4f4c86'], [0.55, '#a07dae'], [0.76, '#e9a6b0'], [0.9, '#f7c7b2'], [1, '#fcdcbf']],
    sun: [0.7, 0.552], sunCol: '#fff4e2', sunGlow: 'rgba(255,208,182,1)', cloud: [255, 196, 200],
    hill1: '#a08bb6', hill2: '#7a6994', bankTrees: ['#5d566e', '#8a7593', '#d6a0bb', '#f2c7d7', '#738062'],
    water: '#3c3a62', grass: [[0, '#4e5a44'], [0.4, '#3b4636'], [1, '#232a25']], path: '#a99597',
    big: [
      { x: 0.15, b: 1.0, hh: 0.7, cols: ['#9c5a74', '#d589a6', '#f2bccd', '#ffe9f0'], bark: '#3a2a2f', barkLit: '#7a5f68' },
      { x: 0.92, b: 1.01, hh: 0.56, cols: ['#93566f', '#cf84a1', '#efb8ca', '#ffe4ec'], bark: '#3a2a2f', barkLit: '#7a5f68' },
    ],
    ground: ['#f4c2d2', '#fbe0e8', '#e9a3bb'], fall: ['#f9c9d6', '#f2a7c0', '#fde3ea', '#ffffff'], petals: true,
  },
  autumn: {
    sky: [[0, '#202b4b'], [0.32, '#4f5a7c'], [0.58, '#c4865f'], [0.8, '#efb06a'], [1, '#fbd791']],
    sun: [0.62, 0.548], sunCol: '#fff1cf', sunGlow: 'rgba(255,190,110,1)', cloud: [255, 186, 120],
    hill1: '#8f7c74', hill2: '#6c5c5a', bankTrees: ['#5e3526', '#a9542e', '#dc8f3a', '#efc25a', '#77703f'],
    water: '#3b3448', grass: [[0, '#6a6036'], [0.4, '#4d4628'], [1, '#2a251a']], path: '#a68f73',
    big: [
      { x: 0.15, b: 1.0, hh: 0.7, cols: ['#6f1f16', '#b3361e', '#e0602a', '#f7a04c'], bark: '#2e221f', barkLit: '#6a5348' },
      { x: 0.92, b: 1.01, hh: 0.56, cols: ['#8c6a18', '#cfa128', '#efcb46', '#fbe68c'], bark: '#3a2e22', barkLit: '#7a6650' },
    ],
    ground: ['#d9542b', '#e8892f', '#f2b544', '#b8442c', '#efc946'], fall: ['#d9542b', '#e8892f', '#f2b544', '#b8442c', '#efc946'], petals: false,
  },
};

export class Lake {
  constructor(kind) { this.kind = kind; this.P = LAKE[kind] || LAKE.spring; }
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const P = this.P, s = (this.s = Math.min(w, h) / 800), r = seeded(this.kind === 'spring' ? 405 : 1017);
    const portrait = w / h < 0.9;
    const yW = (this.yW = h * 0.62), yN = (this.yN = h * 0.8);
    const bg = (this.bg = canvas(w, h)), g = bg.getContext('2d');
    // 하늘
    g.fillStyle = vgrad(g, 0, yW, P.sky); g.fillRect(0, 0, w, yW + 2);
    const sx = (this.sx = w * P.sun[0]), sy = (this.sy = h * P.sun[1]), sr = Math.min(w, h) * 0.03;
    const sg = glow(P.sunGlow, 128);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.55; g.drawImage(sg, sx - sr * 14, sy - sr * 9, sr * 28, sr * 18);
    g.globalAlpha = 0.8; g.drawImage(sg, sx - sr * 4, sy - sr * 4, sr * 8, sr * 8);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.fillStyle = P.sunCol; g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
    // 아랫면이 물든 길쭉한 구름
    for (let i = 0; i < 9; i++) {
      const cy = h * (0.12 + r() * 0.34), cx = r() * w, cw = (240 + r() * 420) * s, ch = (10 + r() * 18) * s;
      const near = clamp01(1 - Math.abs(cy - sy) / (h * 0.45));
      g.save(); g.translate(cx, cy); g.scale(1, ch / (cw / 2));
      const gr = g.createRadialGradient(0, cw * 0.08, 0, 0, 0, cw / 2);
      gr.addColorStop(0, css(P.cloud, 0.18 + 0.3 * near)); gr.addColorStop(0.6, css(P.cloud, 0.08 + 0.1 * near)); gr.addColorStop(1, css(P.cloud, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, cw / 2, 0, TAU); g.fill(); g.restore();
    }
    // 먼 산 두 겹(멀수록 하늘빛에 묻힌다)
    const r1 = ridgeLine(w, h * 0.565, h * 0.05, { seed: 41, scale: 0.28, oct: 5, peaks: [{ x: 0.3, w: 0.12, h: 0.7 }] });
    g.fillStyle = vgrad(g, h * 0.5, yW, [[0, P.hill1], [1, mixc(P.hill1, P.sky[P.sky.length - 1][1], 0.35)]]); g.fill(ridgePath(r1, h));
    const r2 = ridgeLine(w, h * 0.598, h * 0.022, { seed: 43, scale: 0.22, oct: 4 });
    g.fillStyle = P.hill2; g.fill(ridgePath(r2, h));
    // 건너편 둑의 작은 나무들
    const bankY = (x) => yW - 1 * s + Math.sin(x / w * 9) * 1.5 * s;
    const tones = P.bankTrees.map(() => new Path2D());
    for (let x = -10; x < w + 10; x += (3 + r() * 6) * s) {
      const by = bankY(x), hh = (8 + r() * 22) * s, k = r() < 0.18 ? 4 : r() < 0.5 ? 0 : 1 + Math.floor(r() * 3);
      for (let j = 0; j < 7; j++) {
        const px = x + (r() - 0.5) * hh * 0.7, py = by - hh * (0.35 + 0.55 * r()), rad = hh * (0.18 + 0.15 * r());
        const tone = py < by - hh * 0.6 && k > 0 && k < 4 ? Math.min(3, k + 1) : k;
        tones[tone].moveTo(px + rad, py); tones[tone].arc(px, py, rad, 0, TAU);
      }
    }
    tones.forEach((p, i) => { g.fillStyle = P.bankTrees[i]; g.fill(p); });
    g.fillStyle = mixc(P.hill2, '#000000', 0.25); g.fillRect(0, yW - 2 * s, w, 3 * s);
    // 물: 하늘을 거꾸로 비추고(조금 어둡게), 위쪽 풍경도 비친다
    const snap = copyOf(bg);
    g.fillStyle = vgrad(g, yW, yN + 20 * s, P.sky.map(([o, c]) => [1 - o, mixc(c, P.water, 0.3 + 0.25 * o)]).reverse()); g.fillRect(0, yW, w, h - yW);
    reflect(g, snap, w, yW, yW * 0.32, 0.7, yN + 10 * s);
    g.fillStyle = vgrad(g, yW, yN, [[0, css(hex(P.water), 0.08)], [1, css(hex(P.water), 0.45)]]); g.fillRect(0, yW, w, yN - yW + 10 * s);
    ripples(g, w, yW + 2 * s, yN + 10 * s, 'rgba(255,240,230,0.6)', r, s, 0.35);
    ripples(g, w, yW + 2 * s, yN + 10 * s, css(hex(P.water), 0.7), r, s, 0.5);
    // 해 그림자 길(물 위 반짝이는 띠)
    g.globalCompositeOperation = 'lighter';
    for (let y = yW + 2 * s; y < yN; y += (1.5 + r() * 2.5) * s) {
      const k = (y - yW) / (yN - yW), half = (14 + 70 * k) * s;
      for (let j = 0; j < 3; j++) {
        const len = (6 + r() * 40 * (0.4 + k)) * s;
        g.fillStyle = css(hex(P.sunCol), (0.08 + 0.25 * r()) * (1 - k * 0.6));
        g.fillRect(sx + (r() * 2 - 1) * half - len / 2, y, len, Math.max(1, (0.6 + k) * s));
      }
    }
    g.globalCompositeOperation = 'source-over';
    // 이쪽 둑: 물가 풀, 산책길, 풀밭
    const nb = new Path2D(); const n = noise1(55);
    nb.moveTo(0, h);
    for (let x = 0; x <= w + 6; x += 6) nb.lineTo(x, yN + fbm(n, x / (w * 0.12), 3) * 8 * s);
    nb.lineTo(w, h); nb.closePath();
    g.fillStyle = vgrad(g, yN - 6 * s, h, P.grass); g.fill(nb);
    g.save(); g.clip(nb);
    // 산책길(완만히 휘어 화면 밖으로)
    const pathY = (x) => yN + h * 0.07 + Math.sin(x / w * 3.2 + 0.4) * h * 0.025;
    g.beginPath(); g.moveTo(-10, pathY(-10) - h * 0.012);
    for (let x = 0; x <= w + 10; x += 10) g.lineTo(x, pathY(x) - h * 0.012 * (1 + x / w));
    for (let x = w + 10; x >= -10; x -= 10) g.lineTo(x, pathY(x) + h * 0.018 * (1 + x / w));
    g.closePath(); g.fillStyle = P.path; g.fill();
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fill();
    g.restore();
    for (let x = 0; x < w; x += (3 + r() * 10) * s) { if (r() < 0.35) continue; tuft(g, x, yN + (3 + r() * 8) * s, (5 + r() * 12) * s, { rng: r, n: 5, color: mixc(P.grass[0][1], r() < 0.5 ? '#000000' : '#ffffff', 0.08 + 0.18 * r()), width: Math.max(0.7, 1 * s) }); }
    // 떨어진 꽃잎·낙엽
    for (let i = 0; i < 520; i++) {
      const x = r() * w, y = yN + 8 * s + Math.pow(r(), 0.8) * (h - yN), k = (y - yN) / (h - yN);
      g.fillStyle = P.ground[Math.floor(r() * P.ground.length)]; g.globalAlpha = 0.35 + 0.4 * r();
      g.beginPath(); g.ellipse(x, y, (1 + 2.5 * k) * s * 1.3, (0.6 + 1.3 * k) * s * 1.3, r() * Math.PI, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    // 큰 나무 두 그루(해 쪽에서 빛)
    const big = portrait ? [{ ...P.big[0], x: 0.1, hh: 0.56 }, { ...P.big[1], x: 1.02, hh: 0.42 }] : P.big;
    for (const T of big) {
      broadleaf(g, w * T.x, h * T.b, h * T.hh, {
        rng: r, bark: T.bark, barkLit: T.barkLit, lightSide: 1, spread: 0.74, up: 0.03, trunk: 0.25, width: 0.055, taper: 0.7,
        leaves: { cols: T.cols, size: 0.0085, radius: 0.1, cover: 0.8 },
      });
    }
    grainOver(g, w, h, 0.03);
    vignette(g, w, h, 0.38);
    // 움직이는 것들
    this.glints = Array.from({ length: 60 }, () => ({ y: R(), x: R() * 2 - 1, ph: R() * TAU, sp: rr(1, 3) }));
    this.floaters = Array.from({ length: 26 }, () => ({ x: R() * w, y: rr(yW + 6 * s, yN), c: P.fall[Math.floor(R() * P.fall.length)], a: R() * Math.PI, v: rr(2, 6) * s }));
    this.bits = Array.from({ length: P.petals ? 90 : 55 }, () => this.spawn(true));
  }
  spawn(any) {
    const { w, h, s, P } = this;
    return { x: R() * w * 1.2 - w * 0.1, y: any ? R() * h : -20, ph: R() * TAU, rot: R() * TAU, r: rr(3.5, 7.5) * s * (P.petals ? 1 : 1.25), vy: rr(28, 62) * s, vx: rr(10, 34) * s, sway: rr(14, 40) * s, vr: rr(-2.5, 2.5), c: P.fall[Math.floor(R() * P.fall.length)], z: R() };
  }
  draw(g, w, h, dt) {
    const t = (this.t += dt), { s, yW, yN, sx, P } = this;
    g.drawImage(this.bg, 0, 0);
    // 해 그림자 길 반짝임
    g.globalCompositeOperation = 'lighter';
    for (const p of this.glints) {
      const a = Math.sin(t * p.sp + p.ph);
      if (a < 0.6) continue;
      const k = p.y, y = yW + 2 * s + k * (yN - yW - 4 * s), x = sx + p.x * (14 + 70 * k) * s;
      g.fillStyle = `rgba(255,246,225,${((a - 0.6) * 1.6).toFixed(3)})`;
      g.fillRect(x - (3 + 8 * k) * s, y, (6 + 16 * k) * s, Math.max(1, s));
    }
    g.globalCompositeOperation = 'source-over';
    // 물 위에 떠 흐르는 꽃잎·잎
    for (const f of this.floaters) {
      f.x += f.v * dt; if (f.x > w + 10) f.x = -10;
      const k = (f.y - yW) / (yN - yW), q = (1 + 2 * k) * s;
      g.fillStyle = f.c; g.globalAlpha = 0.8;
      g.beginPath(); g.ellipse(f.x, f.y + Math.sin(t + f.a) * 0.6 * s, q * 1.6, q * 0.6, 0, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    // 떨어지는 꽃잎·낙엽(가까운 것은 크고 빠르게)
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i], k = 0.6 + 0.8 * b.z;
      b.ph += dt * 1.6; b.rot += b.vr * dt;
      b.y += b.vy * k * dt; b.x += (b.vx * k + Math.cos(b.ph) * b.sway) * dt;
      if (b.y > h + 20 || b.x > w + 40) { this.bits[i] = this.spawn(false); continue; }
      const flip = Math.abs(Math.sin(b.ph)), rad = b.r * k;
      g.save();
      g.translate(b.x, b.y); g.rotate(b.rot); g.scale(1, 0.3 + 0.7 * flip);
      g.fillStyle = b.c;
      g.beginPath();
      if (P.petals) { // 벚꽃잎: 끝이 살짝 갈라진 타원
        g.moveTo(-rad, 0); g.quadraticCurveTo(-rad * 0.6, -rad * 0.75, rad * 0.55, -rad * 0.45);
        g.lineTo(rad * 0.85, -rad * 0.1); g.lineTo(rad * 0.62, 0); g.lineTo(rad * 0.85, rad * 0.1); g.lineTo(rad * 0.55, rad * 0.45);
        g.quadraticCurveTo(-rad * 0.6, rad * 0.75, -rad, 0);
      } else { // 낙엽: 끝이 뾰족한 잎과 잎맥
        g.moveTo(-rad, 0); g.quadraticCurveTo(-rad * 0.2, -rad * 0.75, rad, 0); g.quadraticCurveTo(-rad * 0.2, rad * 0.75, -rad, 0);
      }
      g.fill();
      if (!P.petals) { g.strokeStyle = 'rgba(60,25,10,0.45)'; g.lineWidth = Math.max(0.5, rad * 0.08); g.beginPath(); g.moveTo(-rad * 1.25, 0); g.lineTo(rad * 0.85, 0); g.stroke(); }
      g.restore();
    }
  }
}

// ───────── 숲속 시냇물(한낮, 햇살 드는 맑은 개울) ─────────
// 개울은 먼 덤불 뒤에서 나와 S자로 굽이치며 다가오고, 가까울수록 넓고 맑아 바닥 자갈이 보인다.
const leafBlob = (paths, r, x, y, rad, n, flat, sz0, litBias = 0) => {
  for (let j = 0; j < n; j++) {
    const a = r() * TAU, d = rad * Math.sqrt(r()), px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * flat;
    const lit = -(px - x) / rad * 0.45 - (py - y) / rad * 0.85 + (r() - 0.5) * 0.9 + litBias;
    const idx = lit < -0.35 ? 0 : lit < 0.15 ? 1 : lit < 0.65 ? 2 : 3, sz = sz0 * (0.6 + 0.8 * r());
    paths[idx].moveTo(px + sz, py); paths[idx].ellipse(px, py, sz, sz * 0.7, r() * Math.PI, 0, TAU);
  }
};
const fillTones = (g, paths, cols) => paths.forEach((p, i) => { g.fillStyle = cols[i]; g.fill(p); });

export class Brook {
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800), r = seeded(4242);
    const portrait = w / h < 0.9;
    const bg = (this.bg = canvas(w, h)), g = bg.getContext('2d');
    const y0 = (this.y0 = h * 0.53), H = h - y0;
    const nz = noise1(808);
    const tOf = (y) => clamp01((y - y0) / H);
    const cx = (this.cx = (y) => { const t = tOf(y); return w * (0.4 + 0.17 * Math.sin(t * 3.6 - 0.6) + 0.1 * t); });
    const span = portrait ? w * 1.15 : Math.max(w, h * 0.8);
    const hw = (this.hw = (y) => { const t = tOf(y); return span * (0.014 + 0.25 * Math.pow(t, 1.25)) * (1 + 0.12 * fbm(nz, y / (16 * s), 3)); });
    // 숲 안쪽: 멀수록 밝고 뿌옇다
    g.fillStyle = vgrad(g, 0, y0, [[0, '#eef3d6'], [0.35, '#d3e3ac'], [0.75, '#a9c486'], [1, '#86a565']]);
    g.fillRect(0, 0, w, h);
    // 나무 줄기 세 겹(먼 것은 흐리고 가늘게)
    for (const [n, wid, col, base] of [[46, [2, 6], '#bccaa0', 0.5], [24, [5, 13], '#909f73', 0.52], [12, [10, 22], '#66744e', 0.55]]) {
      for (let i = 0; i < n; i++) {
        const x = r() * w, ww = (wid[0] + r() * (wid[1] - wid[0])) * s, by = h * base;
        const gr = g.createLinearGradient(x - ww / 2, 0, x + ww / 2, 0);
        gr.addColorStop(0, mixc(col, '#ffffff', 0.14)); gr.addColorStop(0.6, col); gr.addColorStop(1, mixc(col, '#000000', 0.18));
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(x - ww * 0.5, by); g.lineTo(x - ww * 0.4, 0); g.lineTo(x + ww * 0.4, 0); g.lineTo(x + ww * 0.5, by); g.closePath(); g.fill();
      }
    }
    // 우듬지: 위는 빽빽하고 아래로 갈수록 성기다. 빛 쪽(왼쪽 위)은 연두
    const CAN = ['#2c4524', '#4b6d31', '#7ea047', '#c6dd7c'];
    for (let i = 0; i < 260; i++) {
      const x = r() * (w + 80 * s) - 40 * s, y = Math.pow(r(), 2.6) * h * 0.3, rad = (30 + r() * 70) * s * (1.15 - y / (h * 0.4));
      const P4 = CAN.map(() => new Path2D());
      leafBlob(P4, r, x, y, rad, 60, 0.72, 3.4 * s, 0.25 - x / w * 0.45);
      fillTones(g, P4, CAN);
    }
    // 덤불(뒤 두 줄은 지금, 앞 두 줄은 개울을 그린 뒤 — 개울이 덤불 사이에서 나온다)
    const UND = [['#9fb57f', '#b4c891', '#c9daa3', '#dfeabd'], ['#7d9a5c', '#95b06b', '#b2c987', '#cfe0a2'], ['#5e7d42', '#76964f', '#94b264', '#b7d083'], ['#4d6c3c', '#628446', '#7fa055', '#a6c46e']];
    const bushRow = (row) => {
      const cols = UND[row], yy = y0 - h * 0.05 + row * h * 0.024;
      for (let x = -20 * s; x < w + 20 * s; x += (12 + r() * 26) * s * (1 + row * 0.25)) {
        const by = yy + (r() - 0.3) * h * 0.02, rad = (10 + r() * 26) * s * (1 + row * 0.3);
        if (row >= 2 && Math.abs(x - cx(by)) < hw(by) - rad * 0.2 && r() < 0.75) continue;
        const P4 = cols.map(() => new Path2D());
        leafBlob(P4, r, x, by - rad * 0.3, rad, 50, 0.62, (2.2 + row * 0.5) * s);
        fillTones(g, P4, cols);
      }
    };
    // 숲 바닥
    const floor = new Path2D();
    floor.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) floor.lineTo(x, y0 - h * 0.03 + fbm(nz, x / (w * 0.1) + 50, 3) * h * 0.01);
    floor.lineTo(w, h); floor.closePath();
    g.fillStyle = vgrad(g, y0 - h * 0.03, h, [[0, '#8aa262'], [0.3, '#62803f'], [1, '#33462a']]); g.fill(floor);
    bushRow(0); bushRow(1);
    g.save(); g.clip(floor);
    for (let i = 0; i < 1400; i++) { // 낙엽·흙 알갱이
      const y = y0 + Math.pow(r(), 0.85) * H, x = r() * w, q = (0.5 + 2.6 * tOf(y)) * s * (0.6 + 0.8 * r());
      g.fillStyle = ['#8a7a4c', '#6f6440', '#a08a58', '#4f5a30', '#93a85e'][Math.floor(r() * 5)]; g.globalAlpha = 0.18 + 0.25 * r();
      g.beginPath(); g.ellipse(x, y, q * 1.8, q * 0.8, r() * 0.8 - 0.4, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    g.restore();
    // 개울 모양
    const edge = (side) => { const pts = []; for (let y = y0 + h * 0.012; y <= h + 4; y += 3) pts.push([cx(y) + side * hw(y), y]); return pts; };
    const Le = edge(-1), Re = edge(1);
    const water = new Path2D();
    water.moveTo(Le[0][0], Le[0][1]); for (const p of Le) water.lineTo(p[0], p[1]); for (let i = Re.length - 1; i >= 0; i--) water.lineTo(Re[i][0], Re[i][1]); water.closePath();
    this.water = water;
    // 젖은 흙 둑(물가 바깥 어두운 띠)
    for (const pts of [Le, Re]) {
      for (let i = 1; i < pts.length; i++) {
        const k = tOf(pts[i][1]);
        g.strokeStyle = 'rgba(52,46,28,0.55)'; g.lineWidth = (2 + 10 * k) * s;
        g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke();
      }
    }
    // 물 밑 바닥(자갈)과 물빛
    g.save(); g.clip(water);
    g.fillStyle = vgrad(g, y0, h, [[0, '#a9a988'], [0.5, '#82805e'], [1, '#666248']]); g.fillRect(0, y0, w, H);
    for (let i = 0; i < 1800; i++) {
      const y = y0 + Math.pow(r(), 0.6) * H, t = tOf(y), x = cx(y) + (r() * 2 - 1) * hw(y), q = (0.7 + 5 * t) * s * (0.5 + r() * 0.9);
      g.fillStyle = ['#9a8f70', '#77715a', '#b5a988', '#5f5c4c', '#8d8a7a', '#a39a86'][Math.floor(r() * 6)]; g.globalAlpha = 0.5 + 0.45 * r();
      g.beginPath(); g.ellipse(x, y, q * 1.3, q * 0.8, r() * 0.6, 0, TAU); g.fill();
      if (q > 2.5) { g.fillStyle = 'rgba(255,255,240,0.18)'; g.beginPath(); g.ellipse(x - q * 0.3, y - q * 0.3, q * 0.6, q * 0.3, 0, 0, TAU); g.fill(); }
    }
    g.globalAlpha = 1;
    g.fillStyle = vgrad(g, y0, h, [[0, 'rgba(226,238,214,0.95)'], [0.2, 'rgba(160,196,176,0.8)'], [0.55, 'rgba(84,134,124,0.5)'], [1, 'rgba(46,92,90,0.3)']]); g.fillRect(0, y0, w, H);
    for (let y = y0; y < h; y += 3) { // 가운데 물길이 조금 더 깊고 푸르다
      const t = tOf(y), c = cx(y), ww = hw(y) * 0.6;
      const gr = g.createLinearGradient(c - ww, 0, c + ww, 0);
      gr.addColorStop(0, 'rgba(36,86,92,0)'); gr.addColorStop(0.5, `rgba(36,86,92,${(0.28 * t).toFixed(3)})`); gr.addColorStop(1, 'rgba(36,86,92,0)');
      g.fillStyle = gr; g.fillRect(c - ww, y, ww * 2, 3);
    }
    for (const pts of [Le, Re]) { // 물가에 비친 덤불(짙은 초록 띠)
      for (let i = 1; i < pts.length; i++) {
        const k = tOf(pts[i][1]);
        g.strokeStyle = `rgba(44,74,40,${(0.45 - 0.25 * k).toFixed(3)})`; g.lineWidth = (6 + 40 * k) * s;
        g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke();
      }
    }
    ripples(g, w, y0, h, 'rgba(240,250,235,0.7)', r, s, 0.3);
    g.restore();
    bushRow(2); bushRow(3);
    { // 개울이 시작되는 곳은 덤불로 덮는다
      const ys = y0 + h * 0.02;
      for (let i = 0; i < 7; i++) {
        const cols = UND[2 + (i % 2)], P4 = cols.map(() => new Path2D()), rad = (16 + r() * 16) * s;
        leafBlob(P4, r, cx(ys) + (r() - 0.5) * hw(ys) * 6 + (r() - 0.5) * 30 * s, ys + (r() - 0.2) * h * 0.02, rad, 50, 0.6, 3 * s);
        fillTones(g, P4, cols);
      }
    }
    // 바닥을 덮은 풀·잎(가까울수록 크게, 물 위는 비운다)
    const GC = [['#3f5f2e', '#557a38', '#76994a', '#a3c068'], ['#4a6a30', '#62873c', '#87a94e', '#b6cf72']];
    for (let y = y0 + h * 0.01; y < h + 20 * s;) {
      const t = tOf(y), rad = (6 + 46 * t) * s;
      for (let x = -rad + r() * rad; x < w + rad; x += rad * (1.1 + r() * 1.2)) {
        const yy = y + (r() - 0.5) * rad * 0.5;
        if (Math.abs(x - cx(yy)) < hw(yy) + rad * 0.35) continue;
        if (r() < 0.3) continue;
        const cols = GC[Math.floor(r() * 2)], P4 = cols.map(() => new Path2D());
        leafBlob(P4, r, x, yy - rad * 0.2, rad, 34, 0.45, (1.6 + 3.2 * t) * s, 0.1);
        fillTones(g, P4, cols);
      }
      y += (4 + 26 * t) * s;
    }
    // 작은 여울(크기 다른 돌이 줄지어 있고, 돌 사이로 물이 하얗게 넘친다)
    const yc = (this.yc = y0 + H * 0.52);
    const cross = [];
    for (let u = -1.02; u < 1.02;) { const sz = (9 + 16 * r()) * s * 1.2; cross.push([cx(yc) + u * hw(yc), yc + (r() - 0.5) * 5 * s, sz]); u += sz / hw(yc) * (1.4 + r() * 1.2); }
    g.fillStyle = 'rgba(246,251,249,0.8)';
    g.beginPath(); g.moveTo(cx(yc) - hw(yc), yc);
    for (let u = -1; u <= 1.001; u += 0.04) g.lineTo(cx(yc) + u * hw(yc), yc + (5 + 9 * r()) * s);
    for (let u = 1; u >= -1.001; u -= 0.04) g.lineTo(cx(yc) + u * hw(yc), yc - 1.5 * s);
    g.closePath(); g.fill();
    for (const [x, y, sz] of cross) rock(g, x, y, sz, sz * (0.55 + 0.15 * r()), { rng: r, light: '#b4b7a6', color: '#767a6c', dark: '#3d4138', moss: ['#5f7f34', '#7a9a40'] });
    this.foamX = cross.map(([x]) => x);
    // 물 가운데 바위
    this.midRocks = [];
    for (const t of [0.74, 0.9]) {
      const y = y0 + H * t, x = cx(y) + (t > 0.8 ? -0.35 : 0.3) * hw(y), rw = (24 + 16 * r()) * s * (0.6 + t), rh = rw * 0.55;
      g.fillStyle = 'rgba(240,248,246,0.5)'; g.beginPath(); g.ellipse(x, y + 2 * s, rw * 1.25, rh * 0.45, 0, 0, TAU); g.fill();
      rock(g, x, y, rw, rh, { rng: r, light: '#aeb2a2', color: '#6c7064', dark: '#363a32', moss: ['#5f7f34', '#78983f', '#4b6a2a'] });
      this.midRocks.push([x, y, rw]);
    }
    // 물가: 크기 다른 돌이 군데군데 모여 있고, 그 사이에 풀·고사리
    for (const side of [-1, 1]) {
      for (let y = y0 + h * 0.02; y < h + 10;) {
        const t = tOf(y), step = (6 + 34 * t) * s;
        if (r() < 0.6) {
          const nn = 1 + Math.floor(r() * 3);
          for (let j = 0; j < nn; j++) {
            const yy = y + (r() - 0.5) * step, x = cx(yy) + side * hw(yy) * (0.92 + 0.22 * r()), rw = (3 + 30 * t) * s * (0.4 + r());
            rock(g, x, yy, rw, rw * (0.5 + 0.2 * r()), { rng: r, light: '#a9ad9d', color: '#6e7366', dark: '#383d35', moss: r() < 0.6 ? ['#5f7f34', '#7a9a40', '#4b6a2a'] : null });
          }
        }
        if (r() < 0.55) tuft(g, cx(y) + side * hw(y) * (1.08 + 0.3 * r()), y + 2 * s, (5 + 36 * t) * s, { rng: r, n: 9, color: ['#5c7a34', '#7a9a44', '#46622a', '#8aa852'][Math.floor(r() * 4)], width: Math.max(0.7, (0.7 + 1.5 * t) * s) });
        if (t > 0.2 && r() < 0.32) {
          const fx = cx(y) + side * hw(y) * (1.15 + 0.5 * r()), len = (16 + 70 * t) * s;
          for (let j = 0; j < 6; j++) fern(g, fx, y, len * (0.65 + 0.45 * r()), -Math.PI / 2 + (j - 2.5) * 0.42 + (r() - 0.5) * 0.3, { curl: (j < 3 ? -1 : 1) * 0.035, color: ['#5d8a3a', '#6f9c45', '#4a7430', '#82ad52'][j % 4], stem: '#3e5f28' });
        }
        y += step;
      }
    }
    // 바닥 여기저기 고사리 덤불(개울과 떨어진 곳)
    for (let i = 0; i < 16; i++) {
      const y = y0 + H * (0.15 + 0.85 * r()), t = tOf(y), x = r() * w;
      if (Math.abs(x - cx(y)) < hw(y) * 1.5) continue;
      const len = (20 + 90 * t) * s;
      for (let j = 0; j < 7; j++) fern(g, x, y, len * (0.65 + 0.45 * r()), -Math.PI / 2 + (j - 3) * 0.38, { curl: (j < 3 ? -1 : 1) * 0.035, color: ['#5d8a3a', '#6f9c45', '#4a7430', '#82ad52'][j % 4], stem: '#3e5f28' });
    }
    // 앞쪽 큰 줄기(나무껍질 결, 밑동 이끼)
    const trunks = portrait ? [[0.96, 0.09]] : [[0.04, 0.075], [0.962, 0.05]];
    for (const [fx, fw] of trunks) {
      const x = w * fx, ww = w * fw;
      const gr = g.createLinearGradient(x - ww / 2, 0, x + ww / 2, 0);
      gr.addColorStop(0, '#77735c'); gr.addColorStop(0.35, '#4d4c3c'); gr.addColorStop(1, '#23251d');
      const tp = new Path2D();
      tp.moveTo(x - ww * 0.85, h + 2); tp.quadraticCurveTo(x - ww * 0.5, h * 0.93, x - ww * 0.5, h * 0.82); tp.lineTo(x - ww * 0.42, -2); tp.lineTo(x + ww * 0.42, -2); tp.lineTo(x + ww * 0.5, h * 0.82); tp.quadraticCurveTo(x + ww * 0.5, h * 0.93, x + ww * 0.9, h + 2); tp.closePath();
      g.fillStyle = gr; g.fill(tp);
      g.save(); g.clip(tp);
      g.strokeStyle = 'rgba(20,22,16,0.3)'; g.lineWidth = Math.max(1, 1.3 * s);
      for (let i = 0; i < 22; i++) { const u = (r() - 0.5) * 0.85, y1 = r() * h * 0.95; g.beginPath(); g.moveTo(x + u * ww, y1); g.lineTo(x + (u + (r() - 0.5) * 0.06) * ww, y1 + (40 + r() * 160) * s); g.stroke(); }
      g.fillStyle = vgrad(g, h * 0.68, h, [[0, 'rgba(110,145,58,0)'], [0.6, 'rgba(110,145,58,0.55)'], [1, 'rgba(90,125,48,0.75)']]);
      g.fillRect(x - ww, h * 0.68, ww * 2, h * 0.33);
      g.restore();
    }
    // 햇살(왼쪽 위에서 비스듬히)과 햇살이 닿은 바닥
    g.globalCompositeOperation = 'screen';
    for (let i = 0; i < 6; i++) {
      const x0 = w * (0.1 + i * 0.12 + r() * 0.05), bw = w * (0.02 + r() * 0.05), len = h * (0.75 + r() * 0.2), dx = len * 0.33;
      const gr = g.createLinearGradient(x0, 0, x0 + dx, len);
      gr.addColorStop(0, 'rgba(255,250,215,0.22)'); gr.addColorStop(0.6, 'rgba(255,250,215,0.07)'); gr.addColorStop(1, 'rgba(255,250,215,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0 + bw, 0); g.lineTo(x0 + bw * 1.8 + dx, len); g.lineTo(x0 + dx, len); g.closePath(); g.fill();
      lightPool(g, x0 + dx + bw, len * 0.98, bw * 1.6, bw * 0.3, '255,248,200', 0.25);
    }
    g.globalCompositeOperation = 'source-over';
    grainOver(g, w, h, 0.03);
    vignette(g, w, h, 0.3);
    // 움직이는 것들
    this.flow = Array.from({ length: 150 }, () => ({ t: R(), u: rr(-0.92, 0.92), v: rr(0.6, 1.4), a: rr(0.15, 0.5), l: rr(0.6, 1.4) }));
    this.glints = Array.from({ length: 70 }, () => ({ t: Math.pow(R(), 0.7), u: rr(-0.9, 0.9), ph: R() * TAU, sp: rr(1.5, 4) }));
    this.drops = Array.from({ length: 80 }, () => ({ i: Math.floor(R() * this.foamX.length), d: R(), v: rr(0.8, 1.6), dx: rr(-6, 6) }));
    this.motes = Array.from({ length: 36 }, () => ({ x: R() * w, y: R() * h * 0.8, vx: rr(-4, 6), vy: rr(-3, 3), ph: R() * TAU }));
    this.mote = glow('rgba(255,252,225,1)', 16);
  }
  pos(t, u) { const y = this.y0 + (this.h - this.y0) * t; return [this.cx(y) + u * this.hw(y), y]; }
  draw(g, w, h, dt, info) {
    const tt = (this.t += dt), s = this.s, lv = info?.on ? 0.7 + 0.6 * info.level : 1;
    g.drawImage(this.bg, 0, 0);
    // 흐름 줄(물이 화면 쪽으로 다가온다)
    g.save(); g.clip(this.water);
    g.lineCap = 'round';
    for (const f of this.flow) {
      f.t += dt * f.v * 0.05 * (0.4 + f.t * 1.6) * lv;
      if (f.t > 1.02) { f.t = 0; f.u = rr(-0.92, 0.92); }
      const [x, y] = this.pos(f.t, f.u), [x2, y2] = this.pos(Math.max(0, f.t - 0.012 * f.l * (0.3 + f.t)), f.u);
      const k = f.t;
      g.strokeStyle = `rgba(245,252,248,${(f.a * Math.sin(Math.PI * Math.min(1, f.t * 1.05))).toFixed(3)})`;
      g.lineWidth = Math.max(0.8, (0.6 + 1.8 * k) * s);
      g.beginPath(); g.moveTo(x2, y2); g.lineTo(x, y); g.stroke();
    }
    // 반짝임
    g.globalCompositeOperation = 'lighter';
    for (const p of this.glints) {
      const a = Math.sin(tt * p.sp + p.ph);
      if (a < 0.7) continue;
      const [x, y] = this.pos(p.t, p.u), q = (1 + 3 * p.t) * s;
      g.fillStyle = `rgba(255,255,240,${((a - 0.7) * 2.6).toFixed(3)})`;
      g.fillRect(x - q * 2, y, q * 4, Math.max(1, q * 0.5));
    }
    g.globalCompositeOperation = 'source-over';
    g.restore();
    // 여울 물방울
    const yc = this.yc;
    g.fillStyle = 'rgba(250,253,252,0.8)';
    for (const d of this.drops) {
      d.d += dt * d.v * 1.6 * lv;
      if (d.d > 1) { d.d = 0; d.i = Math.floor(R() * this.foamX.length); d.dx = rr(-6, 6); }
      const x = this.foamX[d.i] + d.dx * s, y = yc - 3 * s + d.d * 14 * s, q = Math.max(1, 1.6 * s * (1 - d.d));
      g.globalAlpha = 1 - d.d;
      g.fillRect(x, y, q, q * 1.6);
    }
    for (const [x, y, rw] of this.midRocks) { // 바위 둘레 물살
      g.globalAlpha = 0.35 + 0.25 * Math.sin(tt * 3 + x);
      g.strokeStyle = '#f4faf8'; g.lineWidth = Math.max(1, 1.5 * s);
      g.beginPath(); g.ellipse(x, y + 2 * s, rw * (1.15 + 0.05 * Math.sin(tt * 2 + y)), rw * 0.3, 0, 0.1, Math.PI - 0.1); g.stroke();
    }
    g.globalAlpha = 1;
    // 햇살 속 먼지
    g.globalCompositeOperation = 'lighter';
    for (const m of this.motes) {
      m.ph += dt; m.x += (m.vx + Math.sin(m.ph * 0.7) * 3) * dt * s; m.y += (m.vy + Math.cos(m.ph * 0.5) * 2) * dt * s;
      if (m.x < -10) m.x = w + 10; if (m.x > w + 10) m.x = -10; if (m.y < -10) m.y = h * 0.8; if (m.y > h * 0.85) m.y = 0;
      g.globalAlpha = 0.35 + 0.3 * Math.sin(m.ph * 1.3);
      const d = 3 * s; g.drawImage(this.mote, m.x - d, m.y - d, d * 2, d * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
}

// ───────── 여름밤(별, 큰 나무 그림자, 반딧불) ─────────
export class SummerNight {
  constructor(flies = true) { this.flies = flies; }
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800), r = seeded(715);
    const portrait = w / h < 0.9;
    const bg = (this.bg = canvas(w, h)), g = bg.getContext('2d');
    g.fillStyle = vgrad(g, 0, h * 0.78, [[0, '#030714'], [0.5, '#0a1634'], [0.85, '#17284f'], [1, '#22355f']]);
    g.fillRect(0, 0, w, h);
    g.save(); g.translate(w * 0.4, h * 0.25); g.rotate(-0.7);
    const mw = g.createLinearGradient(0, -h * 0.1, 0, h * 0.1);
    mw.addColorStop(0, 'rgba(150,165,220,0)'); mw.addColorStop(0.5, 'rgba(170,180,230,0.1)'); mw.addColorStop(1, 'rgba(150,165,220,0)');
    g.fillStyle = mw; g.fillRect(-w, -h * 0.1, w * 2.4, h * 0.2);
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(225,232,255,${(0.08 + r() * 0.3).toFixed(2)})`; g.fillRect((r() - 0.4) * w * 2, (r() + r() + r() - 1.5) * h * 0.07, 0.9, 0.9); }
    g.restore();
    const mx = w * 0.78, my = h * 0.18, mr = Math.min(w, h) * 0.032;
    const halo = g.createRadialGradient(mx, my, mr, mx, my, mr * 14);
    halo.addColorStop(0, 'rgba(190,205,250,0.28)'); halo.addColorStop(1, 'rgba(90,110,180,0)');
    g.fillStyle = halo; g.fillRect(mx - mr * 14, my - mr * 14, mr * 28, mr * 28);
    drawMoon(g, mx, my, mr, 0.42, 1);
    // 먼 산과 능선 위 나무
    const far = ridgeLine(w, h * 0.66, h * 0.06, { seed: 61, scale: 0.3, oct: 5, peaks: [{ x: 0.25, w: 0.15, h: 0.6 }] });
    g.fillStyle = vgrad(g, h * 0.55, h * 0.75, [[0, '#1a2645'], [1, '#121b33']]); g.fill(ridgePath(far, h));
    const near = ridgeLine(w, h * 0.75, h * 0.035, { seed: 63, scale: 0.25, oct: 4 });
    const bumps = new Path2D();
    for (let x = -10; x < w + 10; x += (4 + r() * 8) * s) { const y = ridgeY(near, x), rad = (5 + r() * 12) * s; bumps.moveTo(x + rad, y); bumps.arc(x, y - rad * 0.3, rad, 0, TAU); }
    g.fillStyle = '#0b1328'; g.fill(bumps); g.fill(ridgePath(near, h));
    // 큰 나무 그림자
    broadleaf(g, w * (portrait ? 0.14 : 0.17), h * 0.96, h * (portrait ? 0.5 : 0.62), { rng: r, bark: '#04070d', spread: 0.6, up: 0.1, leaves: { cols: ['#04070d', '#060a13', '#0a1020', '#101a30'], size: 0.009, radius: 0.085, cover: 0.9 } });
    // 앞쪽 풀밭
    g.fillStyle = vgrad(g, h * 0.86, h, [[0, '#070c18'], [1, '#03050b']]);
    g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w + 8; x += 8) g.lineTo(x, h * 0.88 + Math.sin(x / w * 7) * 6 * s); g.lineTo(w, h); g.closePath(); g.fill();
    for (let x = 0; x < w; x += (3 + r() * 5) * s) tuft(g, x, h * 0.9 + r() * h * 0.1, (12 + r() * 40) * s, { rng: r, n: 7, color: ['#04070e', '#070c18', '#0a1222'][Math.floor(r() * 3)], width: Math.max(0.8, 1.3 * s) });
    grainOver(g, w, h, 0.03);
    vignette(g, w, h, 0.4);
    this.stars = makeStars(r, w, h * 0.62, s, 200, far);
    this.meteor = new Meteor(w, h, s);
    this.ff = Array.from({ length: 30 }, () => ({ x: R() * w, y: rr(0.6, 0.97) * h, vx: rr(-12, 12), vy: rr(-8, 8), ph: R() * TAU }));
    this.ffGlow = glow('rgba(214,255,130,1)', 48);
  }
  draw(g, w, h, dt) {
    const t = (this.t += dt), s = this.s;
    g.drawImage(this.bg, 0, 0);
    drawStars(g, this.stars, t);
    this.meteor.draw(g, dt);
    if (!this.flies) return;
    g.globalCompositeOperation = 'lighter';
    for (const f of this.ff) {
      f.ph += dt * 1.3;
      f.vx += rr(-20, 20) * dt; f.vy += rr(-20, 20) * dt;
      f.vx *= 0.98; f.vy *= 0.98;
      f.x = (f.x + f.vx * dt * s + w) % w;
      f.y = Math.min(h * 0.98, Math.max(h * 0.55, f.y + f.vy * dt * s));
      const a = Math.max(0, Math.sin(f.ph)) ** 3;
      if (a < 0.02) continue;
      g.globalAlpha = a;
      const d = 14 * Math.max(0.7, s); g.drawImage(this.ffGlow, f.x - d, f.y - d, d * 2, d * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
}

// ───────── 실시간 서울(지금 시각·날씨·계절을 따르는 하늘과 도시) ─────────
// 한강 둔치에서 남쪽을 바라본 풍경: 먼 바위산, 남산과 서울타워, 높은 탑, 건너편 아파트·빌딩, 강, 다리, 이쪽 둔치 공원.
// 해와 달은 실제 방위·고도대로 놓는다(화면 가로 = 방위 105°~255°, 세로 = 고도).
// 그림은 세 겹: 하늘(해 고도가 0.5도 바뀌거나 날씨가 바뀔 때 다시 그림), 낮 도시, 밤 도시(불 켜진 창).
// 낮·밤 도시는 처음에 한 번 그려 두고 해 고도에 따라 섞는다(해 질 녘에는 창에 불이 하나둘 켜지는 것처럼 보인다).
const SKY = [
  [-90, '#03060d', '#060b17', '#0b1222'],
  [-18, '#04081a', '#0a1430', '#141e3b'],
  [-10, '#0a1433', '#1b2553', '#33325f'],
  [-4, '#18244f', '#3c3f73', '#a9637a'],
  [0, '#2a3d75', '#7a6a98', '#f08a5d'],
  [4, '#3f62a3', '#9d9fc0', '#f6b27a'],
  [10, '#4a7cc4', '#8fb4e0', '#dcd6c8'],
  [25, '#3f7ad0', '#86b6ea', '#c3dcf3'],
  [90, '#3a74cc', '#7fb0e8', '#bcd8f2'],
].map(([a, ...c]) => [a, ...c.map(hex)]);
function skyAt(alt) {
  for (let i = 1; i < SKY.length; i++) {
    if (alt <= SKY[i][0]) {
      const [a0, ...c0] = SKY[i - 1], [a1, ...c1] = SKY[i], t = (alt - a0) / (a1 - a0);
      return c0.map((c, k) => mixa(c, c1[k], t));
    }
  }
  return SKY[SKY.length - 1].slice(1);
}
const AZ0 = 105, AZ1 = 255;

const seasonTree = (m) => (m === 12 || m <= 2 ? 'bare' : m === 3 ? 'bud' : m === 4 ? 'blossom' : m <= 9 ? 'green' : 'autumn');
const TREE_COLS = {
  green: { day: ['#2f4a2a', '#46683a', '#6f9150', '#a3bf73'], night: ['#05080a', '#080d10', '#0d1418', '#142028'] },
  bud: { day: ['#56663a', '#7a8f4e', '#a2b66c', '#c8d698'], night: ['#05080a', '#080d10', '#0d1418', '#142028'] },
  blossom: { day: ['#c48aa0', '#e6aec2', '#f6d2de', '#fff2f6'], night: ['#100c14', '#18121c', '#241b29', '#33263a'] },
  autumn: { day: ['#7c3a22', '#c0652c', '#e19c3c', '#f3cd6a'], night: ['#08080a', '#0d0c0f', '#141216', '#1d1a1e'] },
};
const HILL_COL = { bare: ['#5b5a4e', '#4a4a41'], bud: ['#6a7356', '#5b6449'], blossom: ['#71765c', '#5e6a4c'], green: ['#3f5a3c', '#33492f'], autumn: ['#7a6040', '#5d4c33'] };
const GRASS_COL = { bare: '#8a8462', bud: '#7f8a56', blossom: '#6f8a4a', green: '#567d3a', autumn: '#8c8450' };
const BK = {
  apt: { day: '#d3cec6', side: '#a49f99' },
  off: { day: '#93a7bd', side: '#6d8096' },
  low: { day: '#b8ad9f', side: '#8f867a' },
};

export class Live {
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800);
    this.portrait = w / h < 0.9;
    this.yT = h * 0.705; this.yB = h * 0.85; this.hz = h * 0.66;
    this.month = new Date().getMonth() + 1;
    this.season = seasonTree(this.month);
    this.sky = canvas(w, h); this.day = canvas(w, h); this.night = canvas(w, h);
    this.key = ''; this.lateNow = null; this.lastState = -9;
    this.geo();
    this.beacons = [];
    this.paintCity(this.day.getContext('2d'), false, false);
    const r = seeded(99);
    this.stars = Array.from({ length: 70 }, () => ({ x: r() * w, y: Math.pow(r(), 1.4) * h * 0.5, a: 0.2 + r() * 0.6, q: (0.5 + r() * 1.1) * Math.max(1, s) }));
    this.clouds = Array.from({ length: 16 }, (_, i) => ({ x: r() * w * 1.4 - w * 0.2, y: h * (0.05 + r() * 0.4), sc: 0.6 + r() * 0.9, v: 4 + r() * 8, k: i, seed: r() * 1000 }));
    this.puffs = null;
    this.falls = []; this.flash = 0; this.nextBolt = 4; this.bolt = null;
    // 움직이는 차(건너편 강변도로·다리)
    this.road = Array.from({ length: this.portrait ? 14 : 26 }, () => ({ x: R() * w, v: rr(30, 70) * s * (R() < 0.5 ? 1 : -1) }));
    this.cars = Array.from({ length: 12 }, (_, i) => ({ u: R(), lane: R() < 0.5 ? 0 : 1, v: rr(0.05, 0.09), col: ['#c9ccd1', '#2d3138', '#8a2f2a', '#e8e9eb'][i % 4] }));
    this.sunSpr = glow('rgba(255,236,200,1)', 128);
    this.warmSpr = glow('rgba(255,150,80,1)', 128);
    this.moonSpr = glow('rgba(200,215,255,1)', 128);
    this.redSpr = glow('rgba(255,60,50,1)', 32);
    this.whiteSpr = glow('rgba(235,240,255,1)', 32);
    this.ambSpr = glow('rgba(255,190,120,1)', 32);
    this.towerSpr = glow('rgba(150,195,255,1)', 64);
    this.shimmer = Array.from({ length: 50 }, () => ({ x: R() * w, y: rr(this.yT + 2 * s, this.yB), l: rr(8, 40) * s, ph: R() * TAU, v: rr(3, 9) * s }));
  }

  // 모양(씨앗 난수): 산 능선, 남산, 탑, 건물 줄, 다리, 둔치 나무
  geo() {
    const { w, h, s, yT, yB } = this, r = seeded(20261203);
    // 산 모양의 가로 단위는 높이에 묶는다(가로 1.8 : 세로 1 화면에서 예전과 같음). 화면 비율이 바뀌면 늘지 않고 양옆만 더/덜 보인다
    const span = (this.ridgeSpan = h * 1.8), origin = w * 0.46 - span * 0.46;
    this.far = ridgeLine(w, h * 0.595, h * 0.07, { span, origin, seed: 11, scale: 0.22, oct: 6, sharp: 0.6, peaks: [{ x: 0.3, w: 0.06, h: 1.3 }, { x: 0.37, w: 0.05, h: 0.9 }, { x: 0.86, w: 0.1, h: 0.5 }] });
    this.mid = ridgeLine(w, h * 0.64, h * 0.03, { span, origin, seed: 23, scale: 0.3, oct: 4, peaks: [{ x: 0.08, w: 0.12, h: 0.6 }] });
    this.nam = { x: w * (this.portrait ? 0.62 : 0.64), top: h * 0.565, half: h * 0.28, base: yT - h * 0.01 };
    this.lotte = { x: w * (this.portrait ? 0.17 : 0.2), base: yT - h * 0.012, H: h * 0.36, half: Math.max(6, 13 * s) };
    const bspan = Math.max(w, 700);
    const mk = (y, hmin, hmax, wmin, wmax, kinds, gap) => {
      const out = [];
      let x = -r() * 20 * s;
      while (x < w + 10) {
        const bw = (wmin + r() * (wmax - wmin)) * bspan / 1000;
        let bh = (hmin + r() * (hmax - hmin)) * h * (r() < 0.12 ? 1.6 : 1);
        bh *= lerp(0.38, 1, clamp01(Math.abs(x + bw / 2 - this.nam.x) / (this.nam.half * 0.95))); // 남산 앞은 낮게
        if (Math.abs(x + bw / 2 - this.lotte.x) < this.lotte.half * 2) bh *= 0.6;
        out.push({ x, w: bw, h: bh, y, kind: kinds[Math.floor(r() * kinds.length)], seed: Math.floor(r() * 1e9), side: (2 + r() * 5) * s });
        x += bw + (r() < gap ? (2 + r() * 12) * s : 0);
      }
      return out;
    };
    this.bFar = mk(yT - h * 0.014, 0.03, 0.085, 14, 34, ['apt', 'apt', 'off', 'low'], 0.5);
    this.bMid = mk(yT - h * 0.01, 0.04, 0.135, 22, 52, ['apt', 'apt', 'off', 'off', 'low'], 0.55);
    this.bNear = mk(yT - h * 0.006, 0.014, 0.045, 26, 70, ['low', 'low', 'apt'], 0.35);
    // 다리: 이쪽 둔치 왼쪽 끝에서 건너편으로 비스듬히
    this.bridge = { x0: -w * 0.12, y0: yB - h * 0.004, x1: w * (this.portrait ? 0.5 : 0.36), y1: yT + h * 0.002 };
    // 둔치 나무와 가로등
    this.trees = (this.portrait ? [[0.9, 0.27], [0.06, 0.2]] : [[0.07, 0.3], [0.86, 0.33], [0.96, 0.27], [0.5, 0.18]]).map(([fx, fh]) => ({ x: w * fx, hh: h * fh, seed: Math.floor(r() * 1e9) }));
    this.lamps = (this.portrait ? [0.35, 0.72] : [0.26, 0.42, 0.66, 0.78]).map((fx) => w * fx);
  }

  bridgeAt(u) {
    const B = this.bridge, h = this.h;
    const yw = lerp(B.y0, B.y1, u), hd = lerp(h * 0.085, h * 0.009, u), th = lerp(h * 0.026, h * 0.003, u);
    return { x: lerp(B.x0, B.x1, u), yw, top: yw - hd, bot: yw - hd + th, k: 1 - u };
  }

  /** 도시 한 벌(낮 또는 밤)을 그린다 */
  paintCity(g, night, late) {
    const { w, h, s, yT, yB } = this, r = seeded(777);
    g.clearRect(0, 0, w, h);
    const C = (d, n) => (night ? n : d);
    const hazeCol = C('#b7c8dc', '#1a2135');
    const hz = (c, k) => mixc(c, hazeCol, k);
    const season = this.season;
    // 먼 바위산과 앞산
    const fp = ridgePath(this.far, h);
    g.fillStyle = vgrad(g, h * 0.45, yT, [[0, C('#8f9db3', '#121a2e')], [1, C('#a5b3c6', '#161e33')]]); g.fill(fp);
    if (!night) { // 바위 결
      g.save(); g.clip(fp);
      const nz = noise1(5), sp = this.ridgeSpan, ox = w * 0.46 - sp * 0.46;
      for (let x = 0; x < w; x += 2 * s) {
        const top = ridgeY(this.far, x), v = fbm(nz, (x - ox) / (sp * 0.02), 3), len = (14 + 70 * Math.abs(fbm(nz, (x - ox) / (sp * 0.05) + 3, 2))) * s;
        g.strokeStyle = v > 0 ? `rgba(225,230,238,${(0.22 * v).toFixed(3)})` : `rgba(60,70,90,${(-0.25 * v).toFixed(3)})`;
        g.lineWidth = 1.5 * s; g.beginPath(); g.moveTo(x, top); g.lineTo(x + len * 0.2, top + len); g.stroke();
      }
      g.restore();
    }
    g.fillStyle = C(hz(HILL_COL[season][1], 0.45), '#0e1526'); g.fill(ridgePath(this.mid, h));
    // 먼 건물
    this.buildings(g, this.bFar, { night, late, haze: C(0.5, 0.25), hazeCol, scale: 0.7 });
    // 높은 탑(멀리, 왼쪽)
    this.tallTower(g, night, hazeCol);
    // 남산과 서울타워
    this.namsan(g, night, hazeCol);
    // 가운데·앞 건물
    this.buildings(g, this.bMid, { night, late, haze: C(0.22, 0.1), hazeCol, scale: 1 });
    this.buildings(g, this.bNear, { night, late, haze: C(0.08, 0), hazeCol, scale: 1.25, shops: true });
    // 건너편 강변: 둑, 도로, 가로등
    g.fillStyle = C('#8f918d', '#0a0c11'); g.fillRect(0, yT - h * 0.012, w, h * 0.012 + 1);
    g.fillStyle = C('#6e706d', '#07080c'); g.fillRect(0, yT - h * 0.004, w, h * 0.004 + 1);
    g.fillStyle = C('#5b5f63', '#0c0e14'); g.fillRect(0, yT - h * 0.0125, w, Math.max(1, 1.2 * s));
    this.roadLamps = [];
    for (let x = 6 * s; x < w; x += 24 * s) {
      g.fillStyle = C('#6a6d70', '#0c0e14'); g.fillRect(x, yT - h * 0.012 - 7 * s, Math.max(0.8, 0.8 * s), 7 * s);
      this.roadLamps.push(x);
      if (night) { g.fillStyle = 'rgba(255,196,120,0.95)'; g.fillRect(x - 0.8 * s, yT - h * 0.012 - 7.5 * s, 2.4 * s, 1.4 * s); }
    }
    // 강: 위 풍경이 비치고(물결에 끊김), 물빛을 입힌다
    const snap = copyOf(g.canvas);
    reflect(g, snap, w, yT, h * 0.2, C(0.5, 0.75), yB + h * 0.02);
    g.fillStyle = vgrad(g, yT, yB, [[0, C('rgba(52,76,100,0.18)', 'rgba(3,6,14,0.2)')], [1, C('rgba(40,62,84,0.5)', 'rgba(3,6,14,0.55)')]]);
    g.fillRect(0, yT, w, yB - yT + h * 0.02);
    ripples(g, w, yT + 1, yB + h * 0.02, C('rgba(225,235,245,0.55)', 'rgba(60,75,105,0.5)'), r, s, 0.5);
    ripples(g, w, yT + 1, yB + h * 0.02, C('rgba(40,58,78,0.6)', 'rgba(2,4,10,0.8)'), r, s, 0.7);
    if (night) { // 강변 불빛이 물에 길게 비친다
      g.globalCompositeOperation = 'lighter';
      for (const x of this.roadLamps) {
        const len = h * (0.05 + 0.07 * r());
        for (let y = yT + 1; y < yT + len; y += (1.5 + 2 * r()) * s) {
          const k = (y - yT) / len, ww = (1.5 + 4 * k) * s * (0.6 + r());
          g.fillStyle = `rgba(255,180,100,${(0.5 * (1 - k) * (0.4 + 0.6 * r())).toFixed(3)})`;
          g.fillRect(x - ww / 2 + (r() - 0.5) * 3 * s, y, ww, Math.max(1, s));
        }
      }
      g.globalCompositeOperation = 'source-over';
    }
    // 다리
    this.drawBridge(g, night);
    // 이쪽 둔치
    const nz = noise1(66), nb = new Path2D();
    nb.moveTo(0, h);
    for (let x = 0; x <= w + 6; x += 6) nb.lineTo(x, yB + fbm(nz, x / (w * 0.2), 2) * 2 * s);
    nb.lineTo(w, h); nb.closePath();
    const grass = GRASS_COL[season];
    g.fillStyle = vgrad(g, yB, h, [[0, C(mixc(grass, '#ffffff', 0.05), '#0b0e0f')], [1, C(mixc(grass, '#000000', 0.35), '#050607')]]);
    g.fill(nb);
    g.fillStyle = C('#a3a39b', '#14161b'); g.fillRect(0, yB - 1, w, h * 0.011); // 물가 돌 둑
    g.fillStyle = C('rgba(255,255,255,0.25)', 'rgba(255,255,255,0.04)'); g.fillRect(0, yB - 1, w, Math.max(1, s));
    const py0 = yB + h * 0.035, py1 = yB + h * 0.07; // 산책길·자전거길
    g.fillStyle = C('#c2bcae', '#15161a'); g.fillRect(0, py0, w, py1 - py0);
    g.fillStyle = C('#9a6f5a', '#130f0f'); g.fillRect(0, py1, w, h * 0.022);
    g.fillStyle = C('rgba(255,255,255,0.7)', 'rgba(255,255,255,0.08)');
    for (let x = 0; x < w; x += 22 * s) g.fillRect(x, py1 + h * 0.0105, 10 * s, Math.max(1, s));
    if (!night) for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '40,50,30' : '200,200,160'},${(0.08 + 0.12 * r()).toFixed(2)})`; g.fillRect(r() * w, py1 + h * 0.022 + r() * (h - py1), 2 * s, 1 * s); }
    // 가로등과 불빛
    for (const x of this.lamps) {
      if (night) { g.globalCompositeOperation = 'lighter'; lightPool(g, x, py0 + h * 0.015, 70 * s, 12 * s, '255,200,140', 0.4); g.globalCompositeOperation = 'source-over'; }
      const top = py0 - h * 0.13;
      g.fillStyle = C('#5d6268', '#0b0c10'); g.fillRect(x - 1.2 * s, top, 2.4 * s, py0 - top + 2 * s);
      g.fillRect(x - 1.2 * s, top, 12 * s, 2.2 * s);
      g.fillStyle = C('#d9dde0', 'rgba(255,226,180,1)'); g.fillRect(x + 4 * s, top + 2 * s, 7 * s, 1.6 * s);
    }
    this.lampHeads = this.lamps.map((x) => [x + 7.5 * s, py0 - h * 0.13 + 3 * s]);
    // 둔치 나무(계절따라)
    const cols = TREE_COLS[season === 'bare' ? 'green' : season];
    for (const T of this.trees) {
      const leaves = season === 'bare' ? null : { cols: night ? cols.night : cols.day, size: 0.009, radius: season === 'bud' ? 0.05 : 0.085, cover: season === 'bud' ? 0.3 : 0.8 };
      broadleaf(g, T.x, h * 1.0, T.hh, { rng: seeded(T.seed), bark: C('#3e3530', '#06070a'), barkLit: night ? null : '#6f625a', spread: 0.66, up: 0.1, trunk: 0.3, width: 0.045, taper: 0.66, depth: season === 'bare' ? 7 : undefined, leaves });
    }
    grainOver(g, w, h, 0.025);
  }

  /** 건물 줄. 화면 가운데보다 왼쪽 건물은 오른쪽 옆면이, 오른쪽 건물은 왼쪽 옆면이 보인다 */
  buildings(g, list, o) {
    const { w, h, s } = this, night = o.night;
    const hz = (c) => mixc(c, o.hazeCol, o.haze);
    const p = night ? (o.late ? 0.16 : 0.42) : 0;
    for (const b of list) {
      const P = BK[b.kind], side = b.side * (b.x + b.w / 2 < w / 2 ? 1 : -1), sx = side > 0 ? b.x + b.w : b.x, top = b.y - b.h;
      g.fillStyle = hz(night ? '#07090e' : P.side);
      g.beginPath(); g.moveTo(sx, b.y); g.lineTo(sx, top); g.lineTo(sx + side, top + Math.abs(side) * 0.3); g.lineTo(sx + side, b.y); g.closePath(); g.fill();
    }
    for (const b of list) {
      const P = BK[b.kind], r = seeded(b.seed), x = b.x, bw = b.w, bh = b.h, top = b.y - bh;
      const base = night ? '#0c0f17' : P.day;
      g.fillStyle = vgrad(g, top, b.y, [[0, hz(mixc(base, '#ffffff', night ? 0.02 : 0.1))], [1, hz(mixc(base, '#000000', night ? 0 : 0.14))]]);
      g.fillRect(x, top, bw, bh + 1);
      const fl = Math.max(1.6, (b.kind === 'off' ? 4.4 : 3.7) * s * o.scale);
      const rows = Math.max(1, Math.floor((bh - fl * 1.2) / fl));
      if (b.kind === 'apt') {
        const units = Math.max(2, Math.round(bw / (fl * 2.6))), uw = bw / units;
        for (let j = 0; j < rows; j++) {
          const y = top + fl * 0.9 + j * fl;
          if (!night) {
            g.fillStyle = hz('#56677a'); g.globalAlpha = 0.5; g.fillRect(x + uw * 0.1, y, bw - uw * 0.2, fl * 0.42);
            g.fillStyle = '#ffffff'; g.globalAlpha = 0.18; g.fillRect(x, y + fl * 0.62, bw, Math.max(0.6, fl * 0.12));
            g.globalAlpha = 1;
          } else {
            for (let i = 0; i < units; i++) {
              const u = r();
              if (u >= p) continue;
              const warm = r() < 0.82;
              g.fillStyle = warm ? `rgba(255,${(190 + u * 120) | 0},${(120 + u * 90) | 0},0.9)` : 'rgba(205,225,255,0.85)';
              g.fillRect(x + i * uw + uw * 0.14, y, uw * 0.72, fl * 0.48);
            }
          }
        }
        if (!night) { g.fillStyle = hz(mixc(P.day, '#000000', 0.2)); for (let i = 1; i < units; i++) g.fillRect(x + i * uw - 0.3, top + fl * 0.6, Math.max(0.6, 0.6 * s), bh - fl * 0.6); }
        g.fillStyle = hz(night ? '#0c0f17' : mixc(P.day, '#000000', 0.06));
        g.fillRect(x + bw * 0.38, top - fl * 1.3, bw * 0.24, fl * 1.3);
      } else if (b.kind === 'off') {
        if (!night) {
          const gr = g.createLinearGradient(x, top, x + bw * 0.6, b.y);
          gr.addColorStop(0, hz('#dbe6f1')); gr.addColorStop(0.45, hz('#97aec6')); gr.addColorStop(1, hz('#6c84a1'));
          g.fillStyle = gr; g.fillRect(x + 0.5, top + 0.5, bw - 1, bh);
          g.fillStyle = hz('#4a5d74'); g.globalAlpha = 0.45;
          const mul = Math.max(2.4, 3 * s * o.scale);
          for (let xx = x + mul; xx < x + bw - 1; xx += mul) g.fillRect(xx, top + 0.5, Math.max(0.5, 0.45 * s), bh);
          g.globalAlpha = 0.22; for (let j = 0; j < rows; j++) g.fillRect(x, top + fl * (j + 1), bw, Math.max(0.5, 0.45 * s));
          g.globalAlpha = 1;
        } else {
          for (let j = 0; j < rows; j++) {
            if (r() > p * 0.95) continue;
            const y = top + fl * (j + 0.55), a = r() < 0.35 ? r() * 0.5 : 0, b2 = r() < 0.35 ? 0.5 + r() * 0.5 : 1;
            g.fillStyle = r() < 0.75 ? 'rgba(205,225,255,0.85)' : 'rgba(255,232,190,0.8)';
            g.fillRect(x + bw * a + 1, y, bw * (b2 - a) - 2, fl * 0.45);
          }
        }
        if (bh > h * 0.075) { // 안테나와 장애등
          g.fillStyle = hz(night ? '#0c0f17' : '#6d7682');
          g.fillRect(x + bw / 2 - 0.6 * s, top - fl * 3, Math.max(0.8, 1.2 * s), fl * 3);
          if (!night) this.beacons.push([x + bw / 2, top - fl * 3, r() * TAU]);
        }
      } else {
        const cw = fl * 1.7, n = Math.max(1, Math.floor(bw / cw)), gx = (bw - n * cw) / 2;
        for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
          const wx = x + gx + i * cw + cw * 0.2, wy = top + fl * 0.8 + j * fl;
          if (!night) { g.fillStyle = hz('#4f5a66'); g.globalAlpha = 0.45; g.fillRect(wx, wy, cw * 0.6, fl * 0.45); g.globalAlpha = 1; }
          else if (r() < p * 0.8) { g.fillStyle = `rgba(255,${(200 + r() * 40) | 0},140,0.85)`; g.fillRect(wx, wy, cw * 0.6, fl * 0.45); }
        }
        if (o.shops && night) { // 1층 가게 불빛
          for (let xx = x + 1; xx < x + bw - 2; xx += (6 + r() * 10) * s) {
            if (r() < 0.35) continue;
            g.fillStyle = ['rgba(255,214,150,0.9)', 'rgba(200,230,255,0.85)', 'rgba(255,170,120,0.85)', 'rgba(180,255,210,0.7)'][Math.floor(r() * 4)];
            g.fillRect(xx, b.y - fl * 1.1, (4 + r() * 6) * s, fl * 0.8);
          }
        }
      }
    }
  }

  /** 멀리 보이는 아주 높은 탑(위로 갈수록 가늘어지고 꼭대기가 갈라진 모양) */
  tallTower(g, night, hazeCol) {
    const { s } = this, T = this.lotte, x = T.x, H = T.H, base = T.base, half = T.half;
    const k = night ? 0.15 : 0.42;
    const hw = (t) => half * (1 - 0.74 * Math.pow(t, 1.6));
    const p = new Path2D();
    p.moveTo(x - hw(0), base);
    for (let i = 1; i <= 40; i++) { const t = i / 40; p.lineTo(x - hw(t), base - H * t); }
    p.lineTo(x - hw(1) * 0.15, base - H * 0.93); // 꼭대기 갈라진 틈
    p.lineTo(x + hw(1) * 0.15, base - H * 0.93);
    for (let i = 40; i >= 0; i--) { const t = i / 40; p.lineTo(x + hw(t), base - H * t); }
    p.closePath();
    const gr = g.createLinearGradient(x - half, 0, x + half, 0);
    if (night) { gr.addColorStop(0, mixc('#141b2b', hazeCol, k)); gr.addColorStop(1, mixc('#0a0f1a', hazeCol, k)); }
    else { gr.addColorStop(0, mixc('#dfe7ef', hazeCol, k)); gr.addColorStop(0.5, mixc('#a7b7c9', hazeCol, k)); gr.addColorStop(1, mixc('#7d8fa6', hazeCol, k)); }
    g.fillStyle = gr; g.fill(p);
    g.save(); g.clip(p);
    g.fillStyle = night ? 'rgba(190,210,255,0.12)' : 'rgba(255,255,255,0.18)';
    g.fillRect(x - 0.4 * s, base - H, Math.max(0.6, 0.8 * s), H);
    if (night) for (let y = base - H * 0.9; y < base; y += 3 * s) { if (Math.sin(y * 0.37) > 0.6) { g.fillStyle = 'rgba(200,220,255,0.25)'; g.fillRect(x - half, y, half * 2, Math.max(0.6, 0.6 * s)); } }
    g.restore();
    if (night) { g.fillStyle = 'rgba(235,242,255,0.9)'; g.fillRect(x - hw(0.92), base - H * 0.92, hw(0.92) * 2, Math.max(1, 1.2 * s)); }
    this.towerTops = [[x, base - H * 0.99]];
  }

  /** 남산(계절 숲 빛깔)과 서울타워 */
  namsan(g, night, hazeCol) {
    const { h, s } = this, N = this.nam;
    const nz = noise1(321), p = new Path2D();
    p.moveTo(N.x - N.half * 1.2, N.base);
    for (let i = 0; i <= 80; i++) {
      const u = -1.2 + 2.4 * i / 80, k = Math.abs(u) > 1 ? 0 : Math.cos(Math.abs(u) * Math.PI / 2) ** 1.4;
      p.lineTo(N.x + u * N.half, N.base - (N.base - N.top) * k - Math.abs(fbm(nz, i * 0.9, 2)) * 3 * s);
    }
    p.lineTo(N.x + N.half * 1.2, N.base); p.closePath();
    const [c1, c2] = HILL_COL[this.season];
    g.fillStyle = night ? '#0b1019' : vgrad(g, N.top, N.base, [[0, mixc(c1, hazeCol, 0.28)], [1, mixc(c2, hazeCol, 0.32)]]);
    g.fill(p);
    if (!night) { // 숲 결: 작은 나무 머리(늘푸른 소나무 + 계절 활엽수), 위가 밝다
      g.save(); g.clip(p);
      const r = seeded(5), lc = TREE_COLS[this.season === 'bare' ? 'autumn' : this.season].day;
      const tones = ['#2f3d2e', '#3f4f3a', this.season === 'bare' ? '#6e6758' : mixc(lc[1], hazeCol, 0.3), this.season === 'bare' ? '#857d6b' : mixc(lc[2], hazeCol, 0.3)];
      const P4 = tones.map(() => new Path2D());
      for (let i = 0; i < 1400; i++) {
        const x = N.x + (r() * 2 - 1) * N.half, y = N.top + Math.pow(r(), 0.8) * (N.base - N.top), q = (1.6 + r() * 2.4) * s;
        const k = (r() < 0.38 ? 0 : 2) + (r() < 0.45 ? 1 : 0);
        P4[k].moveTo(x + q, y); P4[k].arc(x, y, q, 0, TAU);
      }
      P4.forEach((pp, i) => { g.fillStyle = mixc(tones[i], hazeCol, 0.2); g.fill(pp); });
      g.fillStyle = vgrad(g, N.top, N.base, [[0, 'rgba(255,250,235,0.1)'], [1, 'rgba(0,0,0,0.12)']]); g.fill(p);
      g.restore();
    }
    // 서울타워
    const x = N.x, ground = N.top + 2 * s, H = h * 0.2, u = H / 100;
    const C = night ? '#141a27' : '#e8ebee', Cs = night ? '#0b0f18' : '#b3bac3';
    g.fillStyle = night ? '#0d1119' : '#c8ccd0'; g.fillRect(x - 8 * u, ground - 5 * u, 16 * u, 5 * u + 2 * s);
    const shaft = (x0, x1, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(x - 3.4 * u * x0, ground - 4 * u); g.lineTo(x - 2.3 * u * x0, ground - 56 * u); g.lineTo(x + 2.3 * u * x1, ground - 56 * u); g.lineTo(x + 3.4 * u * x1, ground - 4 * u); g.closePath(); g.fill(); };
    shaft(1, 1, C); shaft(0, 1, Cs);
    const disc = (y0, y1, a, b, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(x - a * u, y0); g.lineTo(x - b * u, y1); g.lineTo(x + b * u, y1); g.lineTo(x + a * u, y0); g.closePath(); g.fill(); };
    disc(ground - 55 * u, ground - 59 * u, 3, 8.5, C);
    disc(ground - 59 * u, ground - 64 * u, 9, 9.4, night ? 'rgba(170,205,255,0.95)' : '#6f8197');
    disc(ground - 64 * u, ground - 67.5 * u, 9.4, 8, C);
    disc(ground - 67.5 * u, ground - 70 * u, 6.5, 4.2, Cs);
    const ant = [[70, 78, 1.6, 1.4], [78, 86, 1.4, 1.1], [86, 93, 1.1, 0.8], [93, 100, 0.8, 0.5]];
    ant.forEach(([a, b, wa, wb], i) => disc(ground - a * u, ground - b * u, wa, wb, night ? '#0d1119' : i % 2 ? '#e9ecef' : '#c8463c'));
    if (night) { g.fillStyle = 'rgba(200,225,255,0.9)'; g.fillRect(x - 9 * u, ground - 62 * u, 18 * u, Math.max(1, 1.5 * u)); }
    this.towerTops.push([x, ground - 100 * u]);
    this.towerDeck = [x, ground - 61.5 * u, 9 * u];
  }

  /** 아치 다리(교각·아치·난간·가로등) */
  drawBridge(g, night) {
    const { h, s } = this;
    const C = (d, n) => (night ? n : d);
    const us = []; for (let k = 0; k <= 9; k++) us.push((1 - Math.pow(0.8, k)) / (1 - Math.pow(0.8, 9)));
    // 교각
    for (const u of us.slice(1, -1)) {
      const b = this.bridgeAt(u), pw = lerp(h * 0.016, h * 0.003, u);
      g.fillStyle = C('#5f656c', '#090b10');
      g.beginPath(); g.moveTo(b.x - pw * 0.5, b.bot); g.lineTo(b.x + pw * 0.5, b.bot); g.lineTo(b.x + pw * 0.62, b.yw + pw * 0.3); g.lineTo(b.x - pw * 0.62, b.yw + pw * 0.3); g.closePath(); g.fill();
      if (!night) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(b.x, b.bot, pw * 0.5, b.yw - b.bot); }
    }
    // 상판
    const a = this.bridgeAt(0), z = this.bridgeAt(1);
    g.fillStyle = C('#4f565e', '#0b0d13');
    g.beginPath(); g.moveTo(a.x, a.top); g.lineTo(z.x, z.top); g.lineTo(z.x, z.bot); g.lineTo(a.x, a.bot); g.closePath(); g.fill();
    g.fillStyle = C('#b4bbc2', '#12151c');
    g.beginPath(); g.moveTo(a.x, a.top); g.lineTo(z.x, z.top); g.lineTo(z.x, z.top + (z.bot - z.top) * 0.3); g.lineTo(a.x, a.top + (a.bot - a.top) * 0.3); g.closePath(); g.fill();
    // 아치와 늘어뜨린 줄
    const lights = [];
    for (let k = 0; k < us.length - 1; k++) {
      const p = this.bridgeAt(us[k]), q = this.bridgeAt(us[k + 1]), m = this.bridgeAt((us[k] + us[k + 1]) / 2);
      const rise = (m.yw - m.top) * 0.75;
      const cx = m.x, cy = m.top - rise * 2;
      g.strokeStyle = C('#e3e6e8', '#141823'); g.lineWidth = Math.max(0.8, lerp(6, 1.2, us[k]) * s);
      g.beginPath(); g.moveTo(p.x, p.top); g.quadraticCurveTo(cx, cy, q.x, q.top); g.stroke();
      if (night) { g.strokeStyle = 'rgba(140,185,255,0.55)'; g.lineWidth = Math.max(0.6, lerp(1.6, 0.5, us[k]) * s); g.beginPath(); g.moveTo(p.x, p.top); g.quadraticCurveTo(cx, cy, q.x, q.top); g.stroke(); }
      g.strokeStyle = C('rgba(120,128,138,0.8)', 'rgba(20,24,34,0.9)'); g.lineWidth = Math.max(0.5, lerp(1.2, 0.4, us[k]) * s);
      for (let j = 1; j < 6; j++) {
        const t = j / 6, xx = (1 - t) ** 2 * p.x + 2 * (1 - t) * t * cx + t * t * q.x, yy = (1 - t) ** 2 * p.top + 2 * (1 - t) * t * cy + t * t * q.top;
        const dy = lerp(p.top, q.top, t);
        g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx, dy); g.stroke();
      }
      lights.push([lerp(p.x, q.x, 0.5), lerp(p.top, q.top, 0.5) - (m.yw - m.top) * 0.12, us[k]]);
    }
    this.bridgeLights = lights;
    if (night) { // 다리 불빛이 물에 비친다
      g.globalCompositeOperation = 'lighter';
      for (const [x, , u] of lights) {
        const b = this.bridgeAt(u), len = h * lerp(0.08, 0.02, u);
        for (let y = b.yw; y < b.yw + len; y += 2 * s) {
          const k = (y - b.yw) / len;
          g.fillStyle = `rgba(255,205,140,${(0.4 * (1 - k)).toFixed(3)})`;
          g.fillRect(x - (2 + 3 * k) * s * (1 - u * 0.7), y, (4 + 6 * k) * s * (1 - u * 0.7), Math.max(1, s));
        }
      }
      g.globalCompositeOperation = 'source-over';
    }
  }

  state(now) {
    const wx = weather(), d = describe(wx?.code);
    const sun = sunPos(now), moon = moonPos(now), hr = now.getHours();
    return {
      alt: sun.alt, az: sun.az, malt: moon.alt, maz: moon.az, phase: moonPhase(now),
      wx, kind: d.kind, amount: d.amount, cloud: clamp01((wx?.cloud ?? 15) / 100), wind: wx?.wind ?? 5,
      light: clamp01((sun.alt + 6) / 12), lateNight: hr >= 1 && hr < 5,
    };
  }

  /** 방위·고도 → 화면 위치 */
  place(az, alt) {
    const { w, h, hz } = this;
    return [w * (az - AZ0) / (AZ1 - AZ0), Math.max(h * 0.06, hz - alt * (h * 0.6 / 60))];
  }

  paintSky(S) {
    const { w, h, s, yT } = this, g = this.sky.getContext('2d');
    let [top, mid, bot] = skyAt(S.alt);
    const wet = S.kind === 'rain' || S.kind === 'snow' || S.kind === 'storm';
    const over = (this.over = clamp01(Math.pow(S.cloud, 1.5) * 0.85 + (wet ? 0.25 : 0) + (S.kind === 'fog' ? 0.35 : 0)));
    const L = S.light;
    const gTop = mixa(hex('#10131a'), hex('#7b8592'), L), gBot = mixa(hex('#3a2f2e'), hex('#aeb5be'), L);
    top = mixa(top, gTop, over); mid = mixa(mid, mixa(gTop, gBot, 0.5), over); bot = mixa(bot, gBot, over);
    g.fillStyle = vgrad(g, 0, yT, [[0, css(top)], [0.55, css(mid)], [1, css(bot)]]);
    g.fillRect(0, 0, w, h);
    // 해 쪽 지평선이 더 붉다(해 뜨고 질 무렵)
    const glowK = clamp01(1 - Math.abs(S.alt - 1) / 11) * (1 - over * 0.8);
    if (glowK > 0.02) {
      const [sx] = this.place(S.az, 0), gx = Math.max(-w * 0.3, Math.min(w * 1.3, sx));
      const gr = g.createRadialGradient(gx, this.hz, 0, gx, this.hz, w * 0.75);
      gr.addColorStop(0, `rgba(255,150,90,${(0.55 * glowK).toFixed(3)})`); gr.addColorStop(0.4, `rgba(255,120,90,${(0.2 * glowK).toFixed(3)})`); gr.addColorStop(1, 'rgba(255,120,90,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, yT);
    }
    // 밤 도시 불빛이 낮은 하늘(과 구름)에 번진다
    const pol = (1 - L) * (0.18 + 0.35 * over);
    g.fillStyle = vgrad(g, yT - h * 0.3, yT, [[0, 'rgba(255,170,110,0)'], [1, `rgba(255,160,100,${pol.toFixed(3)})`]]);
    g.fillRect(0, yT - h * 0.3, w, h * 0.3);
    const starA = clamp01((-S.alt - 8) / 8) * (1 - over);
    if (starA > 0.02) for (const st of this.stars) { g.fillStyle = `rgba(230,236,255,${(st.a * starA).toFixed(3)})`; g.fillRect(st.x, st.y, st.q, st.q); }
    // 물에 비친 하늘
    const snap = copyOf(this.sky);
    reflect(g, snap, w, yT, yT, 0.92, h);
    g.fillStyle = `rgba(10,18,30,${(0.18 + 0.2 * (1 - L)).toFixed(3)})`; g.fillRect(0, yT, w, h - yT);
    // 구름(이 빛에 맞는 색으로)
    const cc = mixa(mixa(hex('#3b3a44'), hex('#f2f4f8'), L), hex('#f2b08e'), clamp01(1 - Math.abs(S.alt) / 7) * 0.6);
    const ccN = mixa(cc, hex('#5a4038'), (1 - L) * 0.5); // 밤 구름은 도시 불빛에 붉다
    const puff = canvas(128, 128), pg = puff.getContext('2d'), rg = pg.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, css(ccN, 0.9)); rg.addColorStop(0.45, css(ccN, 0.55)); rg.addColorStop(1, css(ccN, 0));
    pg.fillStyle = rg; pg.fillRect(0, 0, 128, 128);
    this.puffs = this.clouds.map((cl) => {
      const r = seeded(Math.floor(cl.seed) + 1), cw = 380 * s * cl.sc, chh = 100 * s * cl.sc, pad = chh * 0.7;
      const cv = canvas(cw + pad * 2, chh + pad * 2), cg = cv.getContext('2d');
      cg.globalAlpha = 0.2;
      for (let i = 0; i < 28; i++) {
        const u = r(), bulge = Math.sin(Math.PI * u), rad = chh * (0.22 + 0.33 * r()) * (0.55 + 0.45 * bulge);
        cg.drawImage(puff, pad + cw * (0.06 + 0.88 * u) - rad, pad + chh * (0.62 - 0.3 * bulge * r()) - rad, rad * 2, rad * 2);
      }
      return cv;
    });
  }

  draw(g, w, h, dt) {
    const now = new Date(), s = this.s;
    this.t += dt;
    if (!this.cur || this.t - this.lastState > 1) { this.lastState = this.t; this.cur = this.state(now); }
    const S = this.cur;
    const key = `${Math.round(S.alt * 2)}|${S.kind}|${Math.round(S.cloud * 10)}|${Math.round(S.az / 3)}`;
    if (key !== this.key) { this.key = key; this.paintSky(S); }
    if (S.lateNight !== this.lateNow) { this.lateNow = S.lateNight; this.paintCity(this.night.getContext('2d'), true, S.lateNight); }
    const L = S.light, over = this.over;
    g.drawImage(this.sky, 0, 0);
    // 해와 달(실제 자리)
    this.sunX = null;
    if (S.alt > -1.5) {
      const [x, y] = this.place(S.az, S.alt), sr = Math.min(w, h) * 0.032, warm = clamp01(1 - S.alt / 14), a = 1 - over * 0.9;
      if (x > -sr * 8 && x < w + sr * 8) {
        g.globalCompositeOperation = 'lighter';
        const gs = sr * (6 + 4 * warm);
        g.globalAlpha = (0.35 + 0.4 * warm) * a; g.drawImage(warm > 0.5 ? this.warmSpr : this.sunSpr, x - gs, y - gs, gs * 2, gs * 2);
        g.globalAlpha = 0.7 * a; g.drawImage(this.sunSpr, x - sr * 3, y - sr * 3, sr * 6, sr * 6);
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        g.fillStyle = css(mixa(hex('#fffbf2'), hex('#ffc47e'), warm), a);
        g.beginPath(); g.arc(x, y, sr * (1 + 0.15 * warm), 0, TAU); g.fill();
        this.sunX = x;
      }
    }
    if (S.malt > -1 && S.phase > 0.04 && S.phase < 0.96) {
      const [x, y] = this.place(S.maz, S.malt), mr = Math.min(w, h) * 0.026, a = (1 - over * 0.85) * (S.alt > 0 ? 0.55 : 1);
      if (x > -mr * 4 && x < w + mr * 4) {
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.3 * a * (1 - L * 0.7);
        g.drawImage(this.moonSpr, x - mr * 7, y - mr * 7, mr * 14, mr * 14);
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        drawMoon(g, x, y, mr, S.phase, a);
      }
    }
    // 구름
    const n = Math.round(S.cloud * this.clouds.length * (S.kind === 'clear' ? 0.7 : 1)), wind = 0.6 + S.wind / 15;
    for (let i = 0; i < n; i++) {
      const cl = this.clouds[i], cv = this.puffs[i];
      cl.x += cl.v * wind * dt * s;
      if (cl.x > w + 20) cl.x = -cv.width - 20;
      g.globalAlpha = 0.85; g.drawImage(cv, cl.x, cl.y);
    }
    g.globalAlpha = 1;
    // 도시: 낮 → 밤으로 섞는다
    if (L > 0.01) g.drawImage(this.day, 0, 0);
    if (L < 0.99) { g.globalAlpha = L > 0.01 ? 1 - L : 1; g.drawImage(this.night, 0, 0); g.globalAlpha = 1; }
    if (over > 0.05 && L > 0.05) { // 흐린 날은 도시도 회색빛(위쪽은 서서히)
      g.fillStyle = vgrad(g, h * 0.45, h * 0.62, [[0, 'rgba(80,88,100,0)'], [1, `rgba(80,88,100,${(over * 0.22 * L).toFixed(3)})`]]);
      g.fillRect(0, h * 0.45, w, h * 0.55);
    }
    // 물 위 해 그림자 길
    const yT = this.yT, yB = this.yB;
    if (this.sunX != null && S.alt < 25) {
      const k = (1 - over) * clamp01(1 - S.alt / 25);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 24; i++) {
        const v = (i + 0.5) / 24, y = yT + 2 + v * (yB - yT - 4), half = (8 + 50 * v) * s;
        const ph = Math.sin(this.t * (1.3 + (i % 5) * 0.4) + i * 1.7);
        if (ph < 0.2) continue;
        g.fillStyle = `rgba(255,${(200 + 40 * (S.alt / 25)) | 0},150,${(0.35 * ph * k).toFixed(3)})`;
        const len = (6 + 24 * v) * s; g.fillRect(this.sunX + Math.sin(i * 7.1) * half - len / 2, y, len, Math.max(1, s));
      }
      g.globalCompositeOperation = 'source-over';
    }
    // 잔물결 반짝임
    g.fillStyle = L > 0.4 ? 'rgba(255,255,255,0.3)' : 'rgba(255,214,160,0.22)';
    for (const p of this.shimmer) {
      p.x += p.v * dt; if (p.x > w + p.l) p.x = -p.l;
      const a = Math.sin(this.t * 1.2 + p.ph); if (a < 0.3) continue;
      g.globalAlpha = a - 0.3; g.fillRect(p.x, p.y, p.l * (0.4 + 0.6 * (p.y - yT) / (yB - yT)), Math.max(1, s));
    }
    g.globalAlpha = 1;
    // 차: 건너편 강변도로, 다리
    const dark = 1 - L, roadY = yT - h * 0.007;
    for (const c of this.road) {
      c.x += c.v * dt; if (c.x > w + 10) c.x = -10; if (c.x < -10) c.x = w + 10;
      if (dark > 0.3) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = dark; const d = 4 * s; g.drawImage(c.v > 0 ? this.whiteSpr : this.redSpr, c.x - d, roadY - d, d * 2, d * 2); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
      else { g.fillStyle = 'rgba(40,44,52,0.7)'; g.fillRect(c.x - 2 * s, roadY - 1 * s, 4 * s, 1.8 * s); }
    }
    for (const c of this.cars) {
      c.u += (c.lane ? c.v : -c.v) * dt * 0.6; if (c.u > 1) c.u = 0; if (c.u < 0) c.u = 1;
      const b = this.bridgeAt(c.u), q = Math.max(0.6, 7 * s * b.k), y = b.top - q * 0.4;
      if (dark > 0.3) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = dark; g.drawImage(c.lane ? this.redSpr : this.whiteSpr, b.x - q, y - q, q * 2, q * 2); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
      else { g.fillStyle = c.col; g.fillRect(b.x - q * 0.6, y - q * 0.35, q * 1.2, q * 0.5); }
    }
    // 밤: 다리 가로등, 서울타워 빛, 높은 건물 장애등
    if (dark > 0.2) {
      g.globalCompositeOperation = 'lighter';
      for (const [x, y, u] of this.bridgeLights) { const d = lerp(10, 3, u) * s; g.globalAlpha = dark * 0.9; g.drawImage(this.ambSpr, x - d, y - d, d * 2, d * 2); }
      for (const [x, y] of this.lampHeads) { const d = 16 * s; g.globalAlpha = dark * 0.8; g.drawImage(this.ambSpr, x - d, y - d, d * 2, d * 2); }
      const [tx, ty, tr] = this.towerDeck; const d = tr * 3.2;
      g.globalAlpha = dark * (0.7 + 0.1 * Math.sin(this.t * 0.8)); g.drawImage(this.towerSpr, tx - d, ty - d, d * 2, d * 2);
      for (const [x, y, ph] of this.beacons.concat(this.towerTops.map(([x, y]) => [x, y, 0]))) {
        const a = Math.max(0, Math.sin(this.t * 2.1 + ph)) ** 6 * dark;
        if (a < 0.02) continue;
        g.globalAlpha = a; g.drawImage(this.redSpr, x - 6 * s, y - 6 * s, 12 * s, 12 * s);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    // 비·눈
    const wet = S.kind === 'rain' || S.kind === 'storm' ? 'rain' : S.kind === 'snow' ? 'snow' : '';
    const want = wet ? Math.round((wet === 'rain' ? 420 : 300) * S.amount) : 0;
    if (this.fallKind !== wet) { this.fallKind = wet; this.falls = []; }
    while (this.falls.length < want) this.falls.push(this.spawn(wet, true));
    if (this.falls.length > want) this.falls.length = want;
    const slant = Math.min(0.45, S.wind / 45);
    if (wet === 'rain') {
      g.lineWidth = 1; g.strokeStyle = `rgba(190,205,225,${0.18 + 0.3 * L})`;
      g.beginPath();
      for (const f of this.falls) { f.y += f.v * dt; f.x -= f.v * dt * slant; if (f.y > h) Object.assign(f, this.spawn('rain', false)); g.moveTo(f.x, f.y); g.lineTo(f.x + f.l * slant, f.y - f.l); }
      g.stroke();
    } else if (wet === 'snow') {
      g.fillStyle = 'rgba(245,248,255,0.85)';
      for (const f of this.falls) {
        f.ph += dt; f.y += f.v * dt; f.x += Math.cos(f.ph) * f.sway * dt - f.v * dt * slant * 0.6;
        if (f.y > h + 10) Object.assign(f, this.spawn('snow', false));
        g.beginPath(); g.arc(f.x, f.y, f.r, 0, TAU); g.fill();
      }
    }
    if (S.kind === 'fog') { g.fillStyle = vgrad(g, 0, h, [[0, 'rgba(190,196,205,0.15)'], [0.55, 'rgba(190,196,205,0.55)'], [1, 'rgba(160,166,175,0.6)']]); g.fillRect(0, 0, w, h); }
    if (S.kind === 'storm') {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) { this.flash = 1; this.nextBolt = rr(6, 18); this.bolt = R() < 0.6 ? this.makeBolt() : null; }
    }
    if (this.flash > 0.02) {
      g.fillStyle = `rgba(210,220,255,${Math.min(0.5, this.flash * 0.45)})`; g.fillRect(0, 0, w, h);
      if (this.bolt && this.flash > 0.4) { g.strokeStyle = `rgba(240,244,255,${this.flash})`; g.lineWidth = 2; g.beginPath(); this.bolt.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
      this.flash *= Math.exp(-dt / 0.12);
    }
  }

  makeBolt() {
    const { w, h } = this, pts = [];
    let x = rr(0.2, 0.8) * w, y = 0;
    while (y < h * 0.55) { pts.push([x, y]); x += rr(-30, 30); y += rr(15, 40); }
    return pts;
  }

  spawn(kind, any) {
    const { w, h, s } = this;
    if (kind === 'rain') return { x: R() * w * 1.3, y: any ? R() * h : -30, v: rr(700, 1100) * s * 1.2, l: rr(10, 24) * s * 1.2 };
    return { x: R() * w * 1.2, y: any ? R() * h : -10, v: rr(25, 70) * s, r: rr(0.8, 2.8) * s * 1.3, sway: rr(8, 24) * s, ph: R() * TAU };
  }
}
