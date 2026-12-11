// "ASMR(통합)" 풍경: 해 진 뒤 바닷가 야영지 한 장에 배경 소리 10가지가 다 들어갈 자리가 있다.
// 켠 소리의 것만 나타나고(켜고 끄면 1초쯤에 걸쳐 나타나고 사라짐), 아무것도 안 켜면 고요한 바닷가다.
//   빗소리 = 구름·빗줄기·물에 듣는 빗방울, 천둥 번개 = 짙은 구름·번개(천둥 0.45초 전), 파도 = 밀려오는 물결·모래 위로 쓸리는 물,
//   장작불 = 모래밭 화톳불(불빛이 둘레를 비춤), 바람 = 앞 풀이 눕고 씨앗이 날림(구름·비도 기욺), 시냇물 = 숲에서 나와 풀밭을 지나는 개울,
//   여름밤 풀벌레 = 풀밭 반딧불, 백색·분홍·갈색 소음 = 그 색 안개(소음 색 배경을 끄면 안개 없음).
// 2026-12-10 사용자: "빗소리·파도를 골랐을 때 해당되는 feature만 등장하도록, 조합마다 따로 만들지 말고 하나의 테마에
// 요소가 더해지거나 빠져도 이상하지 않게". 그래서 바탕(하늘·곶·숲·바다·모래·풀밭·돌 둘린 화덕)은 늘 있고, 소리의 것만 얹는다.
// 바탕은 init에서 한 번 그리고(씨앗 난수 — 창 크기가 바뀌어도 같은 모양), 매 프레임에는 움직이는 것만 그린다.
import {
  TAU, clamp01, lerp, mixc, css, seeded, noise1, fbm, vgrad, glow, grainOver, vignette, ridgeLine, ridgeY, ridgePath, spruce, rock, tuft,
} from './scene-kit.js';
import { drawMoon } from './scenes-land.js';

const R = Math.random;
const rr = (a, b) => a + R() * (b - a);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// 빗방울 고리가 들 수 있는 곳(보이는 물) 마스크(2026-12-11 사용자: 비를 켜면 곶의 나무 자리에도 빗방울 고리가 생긴다).
// 예전엔 고리 자리를 물가 왼쪽 땅(곶·풀밭)까지 넓게 골랐고, 물가 나무·바위가 물 위로 걸친 곳도 가리지 않았다.
// 이제 물(바다·개울)을 칠한 판에서, 그 위에 그리는 땅·바위·나무·덤불·풀을 본 그림과 같은 모양으로 지워 두고
// 고리가 다 자란 크기까지 이 판 안에 들 때만 띄운다.
const MASK = 0.5; // 마스크 배율(본 그림의 절반 해상도)
function waterMask(w, h, path) {
  const c = canvas(w * MASK, h * MASK), m = c.getContext('2d');
  m.scale(MASK, MASK);
  m.fillStyle = '#fff'; m.fill(path);
  m.globalCompositeOperation = 'destination-out'; // 이 뒤로 그리는 것은 색과 상관없이 지운다
  return m;
}
/** 본 그림(g)과 마스크(m)에 같은 난수로 그린다 — 나무·바위 모양이 둘에서 같게. 인자는 미리 계산해 둘 것 */
function twin(g, m, rng, fn) {
  const v = [];
  fn(g, () => { const x = rng(); v.push(x); return x; });
  let i = 0;
  fn(m, () => (i < v.length ? v[i++] : 0.5));
}
function maskBits(m) {
  const c = m.canvas, d = m.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] > 200 ? 1 : 0;
  return { a, w: c.width, h: c.height };
}

const RING_LIFE = 0.7, RING_MAX = 1 + 9 * RING_LIFE; // 빗방울 고리 수명(초)과 다 자란 크기 배율

const IDS = ['white', 'pink', 'brown', 'rain', 'storm', 'waves', 'fire', 'wind', 'stream', 'night'];
const NOISE_RGB = { white: [218, 224, 236], pink: [240, 172, 196], brown: [200, 146, 98] };

export class Cove {
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800), r = seeded(9091);
    const portrait = (this.portrait = w / h < 0.9);
    const nz = noise1(313);
    const yH = (this.yH = h * (portrait ? 0.45 : 0.5));
    // ── 땅 모양 ──
    // 곶: 왼쪽에서 숲 덮인 언덕이 바다로 내려가 xE에서 수평선에 닿고, 물가가 P까지 내려온다.
    // 모래밭: P에서 오른쪽으로 물가(waterY), P에서 아래로 풀밭과의 경계(sandX). 풀밭은 그 왼쪽, 숲 가장자리(edgeY) 아래.
    const xE = (this.xE = w * (portrait ? 0.3 : 0.38));
    const P = (this.P = [w * (portrait ? 0.4 : 0.47), yH + h * 0.095]);
    const topY = (x) => yH - h * 0.115 * Math.pow(1 - smooth(-0.05 * w, xE, x), 0.85) * (0.82 + 0.3 * fbm(nz, x / (w * 0.09), 4)) - 2 * s;
    const coastX = (y) => lerp(xE, P[0], Math.pow(clamp01((y - yH) / (P[1] - yH)), 0.8)) + fbm(nz, y / (9 * s) + 70, 3) * 5 * s;
    const waterY = (this.waterY = (x) => P[1] + h * 0.075 * Math.pow(clamp01((x - P[0]) / (w - P[0])), 0.8) + Math.sin(x / w * 9 + 1) * 2 * s);
    const sandX = (this.sandX = (y) => P[0] + w * (portrait ? 0.16 : 0.13) * Math.pow(clamp01((y - P[1]) / (h - P[1])), 1.25) + fbm(nz, y / (14 * s) + 30, 3) * 7 * s);
    const edgeY = (x) => yH + h * (0.035 + 0.045 * clamp01(x / P[0])) + fbm(nz, x / (w * 0.05) + 9, 3) * 5 * s;
    this.edgeY = edgeY;
    // 화덕(모래밭)·통나무
    const F = (this.F = [w * (portrait ? 0.71 : 0.74), h * 0.845]);
    // 개울: 숲 가장자리에서 나와 풀밭을 굽이쳐 화면 앞으로(가까울수록 넓게)
    const bx0 = w * (portrait ? 0.1 : 0.14), by0 = edgeY(bx0) + 3 * s, BH = h - by0;
    const bt = (y) => clamp01((y - by0) / BH);
    // 굽이: 가까울수록(화면 아래) 크게 휜다
    const bcx = (this.bcx = (y) => { const t = bt(y); return w * ((portrait ? 0.12 : 0.15) + (portrait ? 0.2 : 0.15) * t + (portrait ? 0.11 : 0.08) * (Math.sin(t * 5.2 - 0.4) - Math.sin(-0.4) * (1 - t)) * (0.4 + 0.6 * t)); });
    const bspan = portrait ? w * 1.1 : Math.max(w, h * 0.8);
    const bhw = (this.bhw = (y) => bspan * (0.005 + 0.075 * Math.pow(bt(y), 1.3)) * (1 + 0.12 * fbm(nz, y / (12 * s) + 200, 3)));
    // 양쪽 물가가 따로 들쭉날쭉(곧은 수로처럼 보이지 않게)
    const bside = (y, side) => bhw(y) * (1 + 0.22 * fbm(nz, y / (7 * s) + (side > 0 ? 400 : 600), 4));
    this.by0 = by0;

    const bg = (this.bg = canvas(w, h)), g = bg.getContext('2d');
    // ── 하늘: 해 진 뒤 푸른 때, 수평선 오른쪽에 남은 노을 ──
    g.fillStyle = vgrad(g, 0, yH, [[0, '#070c1f'], [0.35, '#121c3c'], [0.7, '#2c3560'], [0.88, '#5b4f78'], [1, '#9a6f82']]);
    g.fillRect(0, 0, w, yH + 2);
    const ag = g.createRadialGradient(w * 0.78, yH, 0, w * 0.78, yH, w * 0.55);
    ag.addColorStop(0, 'rgba(240,150,120,0.42)'); ag.addColorStop(0.5, 'rgba(180,110,140,0.14)'); ag.addColorStop(1, 'rgba(120,90,150,0)');
    g.fillStyle = ag; g.fillRect(0, 0, w, yH + 2);
    // 달(오른쪽 위)
    const mx = (this.mx = w * (portrait ? 0.74 : 0.8)), my = (this.my = h * 0.15), mr = (this.mr = Math.min(w, h) * 0.03);
    const halo = g.createRadialGradient(mx, my, mr, mx, my, mr * 12);
    halo.addColorStop(0, 'rgba(200,210,250,0.26)'); halo.addColorStop(1, 'rgba(110,120,190,0)');
    g.fillStyle = halo; g.fillRect(mx - mr * 12, my - mr * 12, mr * 24, mr * 24);
    drawMoon(g, mx, my, mr, 0.4, 1);
    // ── 먼 산(왼쪽, 바다 쪽으로 낮아짐): 노을빛에 묻힌 푸른 실루엣 ──
    const far = ridgeLine(w, yH - h * 0.1, h * 0.08, { seed: 91, scale: 0.22, oct: 5, span: h * 1.8, origin: 0, peaks: [{ x: 0.12, w: 0.12, h: 0.8 }] });
    for (const p of far) p[1] = lerp(yH + 2 * s, p[1], Math.pow(1 - smooth(0, w * (portrait ? 0.6 : 0.52), p[0]), 0.9));
    g.fillStyle = vgrad(g, yH - h * 0.14, yH, [[0, '#3a3e66'], [1, '#5a5274']]); g.fill(ridgePath(far, yH + 2 * s));
    this.far = far;
    // ── 바다: 하늘을 비추고 물가로 올수록 어둡다 ──
    const seaPath = new Path2D();
    seaPath.moveTo(xE - 4 * s, yH);
    seaPath.lineTo(w, yH);
    for (let x = w; x >= P[0]; x -= 6) seaPath.lineTo(x, waterY(x));
    for (let y = P[1]; y >= yH; y -= 4) seaPath.lineTo(coastX(y), y);
    seaPath.closePath();
    this.seaPath = seaPath;
    const seaM = waterMask(w, h, seaPath);
    g.save(); g.clip(seaPath);
    g.fillStyle = vgrad(g, yH, P[1] + h * 0.08, [[0, '#8a6a86'], [0.12, '#5a5a82'], [0.45, '#2c3a62'], [1, '#18243e']]);
    g.fillRect(0, yH, w, h - yH);
    const sg = g.createRadialGradient(w * 0.78, yH, 0, w * 0.78, yH, w * 0.4);
    sg.addColorStop(0, 'rgba(240,160,130,0.3)'); sg.addColorStop(1, 'rgba(240,160,130,0)');
    g.fillStyle = sg; g.fillRect(0, yH, w, h * 0.2);
    // 잔물결
    const span = P[1] + h * 0.08 - yH;
    for (let y = yH + 1.5 * s; y < P[1] + h * 0.08;) {
      const k = (y - yH) / span;
      for (let i = 0, n = Math.round((3 + 5 * r()) * w / 900); i < n; i++) {
        const len = (10 + r() * 90) * s * (0.3 + k);
        g.fillStyle = r() < 0.5 ? `rgba(200,205,240,${(0.05 + 0.12 * r() * (1 - k)).toFixed(3)})` : `rgba(10,16,34,${(0.12 + 0.2 * r()).toFixed(3)})`;
        g.fillRect(r() * w - len / 2, y, len, Math.max(1, (0.5 + 1.4 * k) * s));
      }
      y += (1.2 + r() * 2.2) * s * (0.5 + 1.4 * k);
    }
    // 달빛 길
    for (let y = yH + 2 * s; y < P[1] + h * 0.07; y += (1.4 + r() * 2.4) * s) {
      const k = (y - yH) / span, half = (6 + 50 * k) * s;
      for (let j = 0; j < 2; j++) {
        const len = (5 + r() * 30 * (0.4 + k)) * s;
        g.fillStyle = `rgba(235,238,255,${((0.05 + 0.18 * r()) * (1 - k * 0.6)).toFixed(3)})`;
        g.fillRect(mx + (r() * 2 - 1) * half - len / 2, y, len, Math.max(1, (0.6 + k) * s));
      }
    }
    g.restore();
    // ── 곶과 풀밭(땅 한 덩이) ──
    const land = new Path2D();
    land.moveTo(-4, h + 2);
    land.lineTo(-4, topY(-4));
    for (let x = 0; x <= xE; x += 4) land.lineTo(x, topY(x));
    for (let y = yH; y <= P[1]; y += 4) land.lineTo(coastX(y), y);
    for (let y = P[1]; y <= h + 2; y += 4) land.lineTo(sandX(y), y);
    land.closePath();
    // 모래밭(물가 아래, 풀밭 오른쪽)
    const sand = new Path2D();
    sand.moveTo(P[0], P[1]);
    for (let x = P[0]; x <= w + 6; x += 6) sand.lineTo(x, waterY(x));
    sand.lineTo(w + 6, h + 2);
    for (let y = h + 2; y >= P[1]; y -= 4) sand.lineTo(sandX(y), y);
    sand.closePath();
    this.sand = sand;
    g.fillStyle = vgrad(g, P[1], h, [[0, '#6a5f72'], [0.35, '#544b5e'], [1, '#3a3344']]);
    g.fill(sand);
    g.save(); g.clip(sand);
    // 젖은 모래 띠와 모래 결
    g.beginPath(); g.moveTo(P[0], P[1]);
    for (let x = P[0]; x <= w + 6; x += 8) g.lineTo(x, waterY(x));
    for (let x = w + 6; x >= P[0]; x -= 8) g.lineTo(x, waterY(x) + (10 + 18 * clamp01((x - P[0]) / (w - P[0]))) * s);
    g.closePath(); g.fillStyle = 'rgba(30,30,52,0.42)'; g.fill();
    for (let i = 0; i < 900; i++) {
      const y = P[1] + Math.pow(r(), 0.8) * (h - P[1]), x = P[0] + r() * (w - P[0]), k = (y - P[1]) / (h - P[1]);
      g.fillStyle = r() < 0.5 ? 'rgba(150,140,160,0.18)' : 'rgba(28,24,36,0.2)';
      g.fillRect(x, y, (1 + 2.5 * k) * s, Math.max(0.8, (0.5 + 0.8 * k) * s));
    }
    // 화덕 둘레가 조금 패이고 그을린 자리
    g.fillStyle = 'rgba(22,18,24,0.45)'; g.beginPath(); g.ellipse(F[0], F[1] + 4 * s, 58 * s, 16 * s, 0, 0, TAU); g.fill();
    g.restore();
    // 땅: 숲 밑바탕(짙음) → 풀밭
    g.fillStyle = '#0c1617'; g.fill(land);
    seaM.fill(land);
    const meadow = new Path2D();
    meadow.moveTo(-4, h + 2);
    for (let x = -4; x <= P[0] + 4; x += 6) meadow.lineTo(x, Math.max(edgeY(x), yH));
    for (let y = P[1]; y <= h + 2; y += 4) meadow.lineTo(sandX(y), y);
    meadow.closePath();
    this.meadow = meadow;
    g.save(); g.clip(land);
    g.fillStyle = vgrad(g, yH + h * 0.03, h, [[0, '#2a3b3a'], [0.25, '#203330'], [0.6, '#152520'], [1, '#0b1411']]);
    g.fill(meadow);
    // 풀밭 결: 풀 무더기와 들꽃 몇
    for (let i = 0; i < 700; i++) {
      const y = yH + h * 0.04 + Math.pow(r(), 0.7) * (h - yH), x = r() * (P[0] + w * 0.15), k = clamp01((y - yH) / (h - yH));
      if (x > sandX(Math.max(y, P[1])) - 4 * s) continue;
      tuft(g, x, y, (3 + 16 * k) * s * (0.6 + 0.8 * r()), { rng: r, n: 5, color: ['#1d302a', '#263c33', '#16241f', '#30483b'][Math.floor(r() * 4)], width: Math.max(0.6, (0.5 + 1.2 * k) * s) });
    }
    g.restore();
    // 물가 바위(곶 끝)
    for (let i = 0; i < 9; i++) {
      const y = lerp(yH + h * 0.02, P[1] + h * 0.01, r()), x = coastX(y) + (r() - 0.3) * 10 * s, k = (y - yH) / (P[1] - yH);
      const rw = (5 + 16 * k) * s * (0.6 + 0.7 * r());
      twin(g, seaM, r, (c, rng) => rock(c, x, y, rw, rw * 0.6, { rng, light: '#5a5e74', color: '#33384a', dark: '#161a24', rim: 'rgba(210,220,255,0.12)' }));
    }
    // 숲: 곶 등성이와 숲 가장자리를 따라 가문비(달빛은 오른쪽 위에서)
    const trees = [];
    for (let x = -10 * s; x < coastX(yH + h * 0.03); x += (3 + r() * 7) * s) {
      const ty = topY(x), ey = Math.min(edgeY(x), x > xE ? h : edgeY(x));
      if (ey - ty < 4 * s) continue;
      for (let j = 0, n = 1 + Math.floor((ey - ty) / (14 * s)); j < n; j++) {
        const by = lerp(ty + 6 * s, ey, (j + r()) / n);
        if (x > coastX(Math.min(by, P[1])) - 3 * s) continue;
        trees.push([x + (r() - 0.5) * 6 * s, by, (14 + 30 * r()) * s * (0.6 + 0.5 * clamp01((by - yH + h * 0.12) / (h * 0.2)))]);
      }
    }
    trees.sort((a, b) => a[1] - b[1]);
    for (const [x, by, hh] of trees) twin(g, seaM, r, (c, rng) => spruce(c, x, by, hh, { rng, color: '#0a1416', lit: '#15262b', lightSide: 1, width: 0.27, trunk: '#070c0c' }));
    // 숲 가장자리 아래 덤불
    for (let x = -10; x < P[0]; x += (5 + r() * 9) * s) {
      const y = edgeY(x) + 2 * s, rad = (4 + r() * 9) * s;
      if (x > coastX(Math.min(y, P[1])) - rad) continue;
      g.fillStyle = r() < 0.5 ? '#0f1c1c' : '#132422';
      for (const c of [g, seaM]) { c.beginPath(); c.ellipse(x, y, rad * 1.3, rad * 0.7, 0, Math.PI, 0); c.fill(); }
    }
    // 모래밭 가장자리 갯그령(풀밭과 모래 사이)
    for (let y = P[1] + 4 * s; y < h; y += (3 + r() * 6) * s) {
      const k = (y - P[1]) / (h - P[1]);
      tuft(g, sandX(y) + (r() - 0.3) * 14 * s, y, (5 + 26 * k) * s, { rng: r, n: 7, color: ['#2b3530', '#3a443a', '#222b27'][Math.floor(r() * 3)], width: Math.max(0.6, (0.6 + 1.1 * k) * s), lean: 0.15 });
    }
    // 화덕: 둥글게 놓인 돌과 그을린 장작(불을 안 켜도 있는 것)
    const fs = (this.fs = s * (portrait ? 0.95 : 1));
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * (i / 10), x = F[0] + Math.cos(a) * 44 * fs, y = F[1] + 2 * fs - Math.sin(a) * 9 * fs;
      if (i > 0 && i < 10 && a > 0.3 && a < Math.PI - 0.3) continue; // 뒤쪽 돌은 아래에서 따로
      rock(g, x, y, 10 * fs, 7 * fs, { rng: r, light: '#6e6a7c', color: '#3f3c4c', dark: '#1c1a24', rim: 'rgba(255,220,200,0.1)' });
    }
    for (let i = 1; i < 9; i++) { // 뒤쪽 돌(작고 어둡게)
      const a = Math.PI * (i / 9), x = F[0] + Math.cos(a) * 40 * fs, y = F[1] - Math.sin(a) * 10 * fs;
      rock(g, x, y, 8 * fs, 5.5 * fs, { rng: r, light: '#5c5868', color: '#35323f', dark: '#191720', rim: 'rgba(255,220,200,0.08)' });
    }
    g.lineCap = 'round';
    for (const [a, len, dy] of [[-0.42, 62, 0], [0.4, 58, 2], [0.05, 54, -3]]) {
      g.save(); g.translate(F[0], F[1] - 4 * fs + dy * fs); g.rotate(a);
      g.strokeStyle = '#1b1310'; g.lineWidth = 9 * fs; g.beginPath(); g.moveTo(-len / 2 * fs, 0); g.lineTo(len / 2 * fs, 0); g.stroke();
      g.strokeStyle = 'rgba(70,60,62,0.6)'; g.lineWidth = 2.5 * fs; g.beginPath(); g.moveTo(-len / 2 * fs, -3 * fs); g.lineTo(len / 2 * fs, -3 * fs); g.stroke();
      g.restore();
    }
    // 앉는 통나무(떠밀려 온 나무)
    {
      const lx = F[0] - (portrait ? 0.15 : 0.12) * w, ly = F[1] + 0.045 * h, L = 120 * fs;
      g.fillStyle = 'rgba(20,16,26,0.45)'; g.beginPath(); g.ellipse(lx, ly + 7 * fs, L * 0.55, 7 * fs, -0.08, 0, TAU); g.fill();
      g.save(); g.translate(lx, ly); g.rotate(-0.08);
      const lg = g.createLinearGradient(0, -11 * fs, 0, 11 * fs);
      lg.addColorStop(0, '#8a8094'); lg.addColorStop(0.45, '#5d5566'); lg.addColorStop(1, '#2a2530');
      g.fillStyle = lg; g.beginPath(); g.roundRect(-L / 2, -11 * fs, L, 22 * fs, 10 * fs); g.fill();
      g.strokeStyle = 'rgba(30,24,36,0.5)'; g.lineWidth = Math.max(0.6, 1 * fs);
      for (let i = 0; i < 6; i++) { const yy = (-7 + i * 2.8) * fs; g.beginPath(); g.moveTo(-L / 2 + 8 * fs, yy); g.lineTo(L / 2 - (4 + 10 * r()) * fs, yy + (r() - 0.5) * 2 * fs); g.stroke(); }
      g.fillStyle = '#4a4252'; g.beginPath(); g.ellipse(L / 2, 0, 5 * fs, 10.5 * fs, 0, 0, TAU); g.fill();
      g.strokeStyle = '#7a7086'; g.beginPath(); g.ellipse(L / 2, 0, 3 * fs, 6 * fs, 0, 0, TAU); g.stroke();
      g.restore();
    }
    grainOver(g, w, h, 0.03);
    this.seaBits = maskBits(seaM);
    // 하늘 영역(구름·별·번개는 산과 숲 뒤로)
    const sky = new Path2D();
    sky.moveTo(-4, -4); sky.lineTo(w + 4, -4); sky.lineTo(w + 4, yH);
    for (let x = w; x >= -4; x -= 6) sky.lineTo(x, Math.min(yH, ridgeY(far, Math.max(0, x)), x < xE ? topY(x) - 12 * s : yH));
    sky.closePath();
    this.skyPath = sky;
    this.stars = [];
    for (let i = 0; i < 420 && this.stars.length < 150; i++) {
      const y = Math.pow(r(), 1.3) * yH * 0.95, x = r() * w;
      if (y > Math.min(ridgeY(far, x), x < xE ? topY(x) - 14 * s : yH) - 6 * s) continue;
      if (Math.hypot(x - mx, y - my) < mr * 4) continue;
      this.stars.push({ x, y, a: (0.3 + r() * 0.7) * (1 - 0.6 * y / yH), r: (0.6 + r() * 1.2) * Math.max(0.8, s), ph: r() * TAU, sp: 0.4 + r() * 2.2 });
    }

    // ── 개울(따로 그린 판 — 시냇물을 켜면 나타남) ──
    const brook = (this.brookCv = canvas(w, h)), bgc = brook.getContext('2d');
    const Le = [], Re = [];
    for (let y = by0; y <= h + 4; y += 3) { Le.push([bcx(y) - bside(y, -1), y]); Re.push([bcx(y) + bside(y, 1), y]); }
    const water = new Path2D();
    water.moveTo(Le[0][0], Le[0][1]); for (const p of Le) water.lineTo(p[0], p[1]); for (let i = Re.length - 1; i >= 0; i--) water.lineTo(Re[i][0], Re[i][1]); water.closePath();
    this.brook = water;
    const brM = waterMask(w, h, water);
    for (const pts of [Le, Re]) { // 젖은 둑
      for (let i = 1; i < pts.length; i++) {
        const k = bt(pts[i][1]);
        bgc.strokeStyle = 'rgba(8,12,14,0.75)'; bgc.lineWidth = (2 + 9 * k) * s;
        bgc.beginPath(); bgc.moveTo(pts[i - 1][0], pts[i - 1][1]); bgc.lineTo(pts[i][0], pts[i][1]); bgc.stroke();
      }
    }
    bgc.save(); bgc.clip(water);
    // 물빛: 먼 곳은 노을 하늘이 비쳐 밝고, 가까울수록 검푸르다. 물가 쪽은 둑 그림자로 더 어둡다
    bgc.fillStyle = vgrad(bgc, by0, h, [[0, '#7a6f92'], [0.12, '#4c5378'], [0.45, '#232c4a'], [1, '#121a2e']]);
    bgc.fillRect(0, by0 - 2, w, h - by0 + 4);
    for (let y = by0; y < h; y += 3) {
      const t = bt(y), c = bcx(y), ww = bhw(y) * 1.25;
      const gr = bgc.createLinearGradient(c - ww, 0, c + ww, 0);
      gr.addColorStop(0, 'rgba(6,10,16,0.7)'); gr.addColorStop(0.3, 'rgba(6,10,16,0)'); gr.addColorStop(0.5, `rgba(150,156,200,${(0.1 * (1 - t * 0.6)).toFixed(3)})`);
      gr.addColorStop(0.7, 'rgba(6,10,16,0)'); gr.addColorStop(1, 'rgba(6,10,16,0.7)');
      bgc.fillStyle = gr; bgc.fillRect(c - ww, y, ww * 2, 3);
    }
    // 잔물결 줄(비친 하늘이 잘게 끊긴다)
    for (let i = 0; i < 520; i++) {
      const tt = Math.pow(r(), 0.75), y = by0 + tt * BH, x = bcx(y) + (r() * 2 - 1) * bhw(y) * 0.85, len = (3 + 18 * tt) * s * (0.5 + r());
      bgc.fillStyle = r() < 0.55 ? `rgba(190,196,236,${(0.06 + 0.14 * r()).toFixed(3)})` : `rgba(4,8,16,${(0.15 + 0.2 * r()).toFixed(3)})`;
      bgc.fillRect(x - len / 2, y, len, Math.max(1, (0.5 + 1.2 * tt) * s));
    }
    bgc.restore();
    // 물가 돌·풀, 여울(돌 줄)
    // 여울: 물 가운데 돌 몇 개와 그 아래로 하얗게 이는 물
    const yc = (this.yc = by0 + BH * 0.58), cross = [];
    for (const u of [-0.55, -0.1, 0.38]) cross.push([bcx(yc) + u * bhw(yc) + (r() - 0.5) * 8 * s, yc + (r() - 0.5) * 8 * s, (8 + 9 * r()) * s]);
    for (const [x, y, sz] of cross) {
      bgc.fillStyle = 'rgba(200,208,236,0.32)';
      for (const c of [bgc, brM]) { c.beginPath(); c.ellipse(x + sz * 0.2, y + sz * 0.5, sz * 1.5, sz * 0.45, 0, 0, TAU); c.fill(); } // 흰 물살 위에는 고리가 안 보인다
      twin(bgc, brM, r, (c, rng) => rock(c, x, y, sz, sz * 0.6, { rng, light: '#6c7286', color: '#3a4054', dark: '#171c26', rim: 'rgba(210,220,255,0.14)' }));
    }
    this.foamX = cross.map(([x]) => x);
    // 물가: 군데군데 돌, 물 위로 늘어진 풀(물가 선이 곧게 보이지 않게)
    for (const side of [-1, 1]) {
      for (let y = by0 + 4 * s; y < h + 10;) {
        const t = bt(y), step = (3 + 16 * t) * s;
        if (r() < 0.16) {
          const yy = y + (r() - 0.5) * step, x = bcx(yy) + side * bside(yy, side) * (0.9 + 0.2 * r()), rw = (2 + 16 * t) * s * (0.5 + r());
          twin(bgc, brM, r, (c, rng) => rock(c, x, yy, rw, rw * 0.55, { rng, light: '#5c6278', color: '#333849', dark: '#141822', rim: 'rgba(210,220,255,0.08)' }));
        }
        // 물 위로 늘어진 풀(난수는 예전과 같은 차례로 먼저 뽑는다: 자리 → 키 → 색)
        const tx = bcx(y) + side * bside(y, side) * (1.02 + 0.12 * r()), th = (3 + 26 * t) * s * (0.6 + 0.7 * r());
        const tc = ['#1a2b26', '#22372f', '#13211c', '#2a4036'][Math.floor(r() * 4)];
        twin(bgc, brM, r, (c, rng) => tuft(c, tx, y + 2 * s, th, { rng, n: 7, color: tc, width: Math.max(0.6, (0.6 + 1.2 * t) * s), lean: -side * 0.35 }));
        y += step;
      }
    }
    // 개울이 나오는 숲 가장자리를 덤불로 덮는다
    for (let i = 0; i < 6; i++) {
      const x = bcx(by0) + (r() - 0.5) * 34 * s, y = by0 + (r() - 0.2) * 6 * s, rad = (5 + r() * 7) * s;
      bgc.fillStyle = r() < 0.5 ? '#0f1c1c' : '#142522';
      for (const c of [bgc, brM]) { c.beginPath(); c.ellipse(x, y, rad * 1.4, rad * 0.8, 0, Math.PI, 0); c.fill(); }
    }
    this.brookBits = maskBits(brM);

    // ── 구름(빗소리·천둥 번개): 하늘 폭의 1.6배 띠를 천천히 흘린다 ──
    const cw = Math.round(w * 1.6), chh = Math.round(yH * 1.05);
    const cloud = (this.cloudCv = canvas(cw, chh)), cg = cloud.getContext('2d');
    const cr = seeded(77);
    cg.fillStyle = vgrad(cg, 0, chh, [[0, 'rgba(26,30,42,0.92)'], [0.6, 'rgba(36,40,56,0.78)'], [1, 'rgba(52,54,72,0.55)']]);
    cg.fillRect(0, 0, cw, chh);
    for (let i = 0; i < 130; i++) {
      const x = cr() * cw, y = Math.pow(cr(), 0.8) * chh, rx = (60 + cr() * 220) * s, ry = rx * (0.28 + cr() * 0.2);
      const dark = cr() < 0.55, gr = cg.createRadialGradient(x, y, 0, x, y, rx);
      const c = dark ? '18,20,30' : '78,80,104';
      gr.addColorStop(0, `rgba(${c},${dark ? 0.5 : 0.28})`); gr.addColorStop(1, `rgba(${c},0)`);
      cg.save(); cg.translate(x, y); cg.scale(1, ry / rx); cg.translate(-x, -y);
      cg.fillStyle = gr; cg.beginPath(); cg.arc(x, y, rx, 0, TAU); cg.fill(); cg.restore();
    }
    // 이음매 없이 흐르도록 가장자리를 서로 섞는다
    const seam = Math.round(cw * 0.12), tmp = canvas(seam, chh), tg = tmp.getContext('2d');
    tg.drawImage(cloud, 0, 0, seam, chh, 0, 0, seam, chh);
    tg.globalCompositeOperation = 'destination-in';
    const sm = tg.createLinearGradient(0, 0, seam, 0); sm.addColorStop(0, 'rgba(0,0,0,1)'); sm.addColorStop(1, 'rgba(0,0,0,0)');
    tg.fillStyle = sm; tg.fillRect(0, 0, seam, chh);
    cg.drawImage(tmp, cw - seam, 0);
    this.cloudX = 0;

    // ── 안개(소음): 흰 안개 띠를 색마다 물들여 둔다(반 해상도, 부드러워서 티 안 남) ──
    // 넓고 납작한 덩이를 여럿 겹쳐 이어진 띠로 만들고, 위아래는 서서히 사라지게. 가로로 이어 붙여도 이음매가 없게 양쪽에 같은 덩이
    const fw = Math.round(w * 0.7), fh = Math.round(h * 0.22);
    const fogW = canvas(fw, fh), fgc = fogW.getContext('2d'), fr = seeded(515);
    for (let i = 0; i < 90; i++) {
      const x = fr() * fw, y = fh * (0.38 + 0.24 * fr()), rx = fw * (0.08 + 0.16 * fr()), ry = fh * (0.12 + 0.12 * fr());
      for (const dx of [0, fw, -fw]) {
        const gr = fgc.createRadialGradient(x + dx, y, 0, x + dx, y, rx);
        gr.addColorStop(0, 'rgba(255,255,255,0.1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        fgc.save(); fgc.translate(x + dx, y); fgc.scale(1, ry / rx); fgc.translate(-(x + dx), -y);
        fgc.fillStyle = gr; fgc.beginPath(); fgc.arc(x + dx, y, rx, 0, TAU); fgc.fill(); fgc.restore();
      }
    }
    fgc.globalCompositeOperation = 'destination-in';
    fgc.fillStyle = vgrad(fgc, 0, fh, [[0, 'rgba(0,0,0,0)'], [0.5, 'rgba(0,0,0,1)'], [1, 'rgba(0,0,0,0)']]);
    fgc.fillRect(0, 0, fw, fh);
    this.fog = {};
    for (const [k, c] of Object.entries(NOISE_RGB)) {
      const cv = canvas(fw, fh), x = cv.getContext('2d');
      x.drawImage(fogW, 0, 0);
      x.globalCompositeOperation = 'source-in'; x.fillStyle = css(c); x.fillRect(0, 0, fw, fh);
      this.fog[k] = cv;
    }
    // [가운데 y, 흐르는 빠르기, 가로 배율, 높이] — 수평선 위 바다 안개, 풀밭·모래 위 낮은 안개
    this.fogBands = [[yH + h * 0.01, 7, 1.4, 0.26], [h * 0.66, -5, 1.7, 0.3], [h * 0.88, 9, 2.1, 0.34]].map(([y, v, sc, hh]) => ({ y, v: v * s, sc, hh: hh * h, x: R() * w }));

    // ── 움직이는 것들 ──
    this.amt = Object.fromEntries(IDS.map((id) => [id, 0]));
    this.first = true;
    this.swells = Array.from({ length: 9 }, (_, i) => ({ z: i / 9, ph: R() * TAU, k: rr(0.8, 1.25) }));
    this.foam = Array.from({ length: 70 }, () => ({ x: R(), r: rr(0.6, 2), ph: R() * TAU }));
    this.wash = 0.3; this.wet = 0.3; this.prevWash = 0.3;
    this.glints = Array.from({ length: 40 }, () => ({ y: R(), x: R() * 2 - 1, ph: R() * TAU, sp: rr(1, 3) }));
    this.flow = Array.from({ length: 110 }, () => ({ t: R(), u: rr(-0.9, 0.9), v: rr(0.6, 1.4), a: rr(0.15, 0.45), l: rr(0.6, 1.4) }));
    this.bglints = Array.from({ length: 40 }, () => ({ t: Math.pow(R(), 0.7), u: rr(-0.9, 0.9), ph: R() * TAU, sp: rr(1.5, 4) }));
    this.drops = Array.from({ length: 50 }, () => ({ i: Math.floor(R() * this.foamX.length), d: R(), v: rr(0.8, 1.6), dx: rr(-5, 5) }));
    this.flames = []; this.embers = []; this.smoke = [];
    this.flameSpr = glow('rgba(255,255,255,1)', 64);
    this.smokeSpr = glow('rgba(150,150,170,1)', 64);
    this.tints = {};
    // 앞 풀(바람에 눕는다): 풀밭 아래쪽과 모래밭 경계
    this.blades = [];
    for (let x = -6; x < w + 6; x += (3 + R() * 3.5) * Math.max(0.8, s)) {
      const y = h - R() * h * 0.06;
      if (x > sandX(y) + 24 * s) continue;
      this.blades.push({ x, y, hgt: rr(0.04, 0.13) * h * (x > sandX(y) ? 0.6 : 1), ph: R() * TAU, wdt: rr(1, 2.4) * Math.max(0.8, s) });
    }
    this.seeds = Array.from({ length: 30 }, () => ({ x: R() * w, y: rr(yH + h * 0.05, h * 0.95), ph: R() * TAU }));
    this.ff = Array.from({ length: 34 }, () => ({ x: R() * P[0] * 1.1, y: rr(yH + h * 0.06, h * 0.97), vx: rr(-12, 12), vy: rr(-8, 8), ph: R() * TAU }));
    this.ffGlow = glow('rgba(214,255,130,1)', 48);
    this.streaks = Array.from({ length: 420 }, () => ({ x: R() * w * 1.3 - w * 0.1, y: R() * h, l: rr(12, 30), v: rr(900, 1500), a: rr(0.12, 0.32) }));
    this.rings = [];
    this.bolt = null; this.lastEvent = -1;
    this.windNow = 0;
  }

  /** 소리마다 나타난 정도(0~1)를 켜짐에 맞춰 1초쯤에 걸쳐 바꾼다 */
  amounts(dt, of, noiseColor) {
    for (const id of IDS) {
      let want = of(id).on ? 1 : 0;
      if (!noiseColor && NOISE_RGB[id]) want = 0;
      const a = this.amt[id];
      this.amt[id] = this.first || dt === 0 ? want : a + (want - a) * Math.min(1, dt * 1.3);
      if (Math.abs(this.amt[id] - want) < 0.002) this.amt[id] = want;
    }
    this.first = false;
  }

  draw(g, w, h, dt, info) {
    const t = (this.t += dt), s = this.s, { yH, P, F } = this;
    const of = info?.of || (() => ({ on: false, level: 0 }));
    this.amounts(dt, of, info?.noiseColor !== false);
    const A = this.amt;
    const lv = (id) => of(id).level || 0;
    const cloud = Math.max(A.rain * 0.85, A.storm);
    const wind = A.wind * (0.35 + 0.65 * lv('wind')) + A.storm * 0.35;
    this.windNow += (wind - this.windNow) * Math.min(1, dt * 2);
    const W = this.windNow;
    g.drawImage(this.bg, 0, 0);

    // ── 하늘: 별(구름·안개에 가림), 구름, 번개 ──
    const mist = Math.min(1, A.white + A.pink + A.brown);
    const starK = (1 - cloud) * (1 - 0.6 * mist);
    if (starK > 0.02) {
      for (const st of this.stars) {
        const a = st.a * starK * (0.6 + 0.4 * Math.sin(t * st.sp + st.ph));
        if (a < 0.02) continue;
        g.fillStyle = `rgba(232,238,255,${a.toFixed(3)})`;
        g.fillRect(st.x, st.y, st.r, st.r);
      }
    }
    let flash = 0;
    if (A.storm > 0.01) {
      const tl = of('storm').timeline;
      if (tl) {
        tl.events.forEach((e, i) => {
          const et = e.t ?? e, k = e.k ?? 1;
          let x = tl.pos - (et - 0.45);
          if (x < -tl.duration / 2) x += tl.duration;
          if (x >= 0 && x < 1.2) {
            flash = Math.max(flash, ((x < 0.06 ? 1 : Math.exp(-(x - 0.06) / 0.12)) + (x > 0.22 && x < 0.3 ? 0.7 : 0)) * k);
            if (this.lastEvent !== i) { this.lastEvent = i; this.bolt = k > 0.55 ? this.makeBolt(w) : null; }
          }
        });
      }
      flash *= A.storm;
    }
    if (cloud > 0.005) {
      g.save(); g.clip(this.skyPath);
      g.fillStyle = `rgba(8,10,18,${(0.3 * cloud).toFixed(3)})`; g.fillRect(0, 0, w, yH + 2);
      this.cloudX = (this.cloudX + dt * (4 + 26 * W) * s) % this.cloudCv.width;
      const cw = this.cloudCv.width, ch = this.cloudCv.height, x0 = -this.cloudX;
      g.globalAlpha = cloud;
      g.drawImage(this.cloudCv, x0, 0, cw, ch);
      g.drawImage(this.cloudCv, x0 + cw, 0, cw, ch);
      if (A.storm > 0.01) { g.globalAlpha = A.storm * 0.5; g.fillStyle = '#05070d'; g.fillRect(0, 0, w, yH + 2); }
      g.globalAlpha = 1;
      if (flash > 0.02) { // 구름 속 번쩍임과 번개 줄기
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = `rgba(170,185,240,${Math.min(0.5, flash * 0.45).toFixed(3)})`; g.fillRect(0, 0, w, yH + 2);
        if (flash > 0.35 && this.bolt) {
          g.strokeStyle = `rgba(235,240,255,${Math.min(1, flash).toFixed(3)})`; g.lineWidth = 2.2 * Math.max(1, s);
          g.beginPath(); this.bolt.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
        }
        g.globalCompositeOperation = 'source-over';
      }
      g.restore();
    }

    // ── 바다: 달빛 반짝임, 밀려오는 물결, 빗방울 ──
    g.save(); g.clip(this.seaPath);
    if (cloud < 0.98) {
      g.globalCompositeOperation = 'lighter';
      const span = P[1] + h * 0.07 - yH;
      for (const p of this.glints) {
        const a = Math.sin(t * p.sp + p.ph);
        if (a < 0.6) continue;
        const k = p.y, y = yH + 2 * s + k * span, x = this.mx + p.x * (6 + 50 * k) * s;
        g.fillStyle = `rgba(240,242,255,${((a - 0.6) * 1.5 * (1 - cloud)).toFixed(3)})`;
        g.fillRect(x - (2 + 6 * k) * s, y, (4 + 12 * k) * s, Math.max(1, s));
      }
      g.globalCompositeOperation = 'source-over';
    }
    const wv = A.waves;
    if (wv > 0.01) {
      for (const sw of this.swells) {
        sw.z += dt / 11;
        if (sw.z >= 1) { sw.z -= 1; sw.ph = R() * TAU; sw.k = rr(0.8, 1.25); }
        const z = sw.z, amp = (0.4 + 5 * z * z) * (h / 800), fade = z > 0.9 ? (1 - z) / 0.1 : Math.min(1, z * 8);
        const len = (40 + 240 * z) * sw.k;
        g.beginPath();
        for (let x = 0; x <= w + 12; x += 12) {
          const y = yH + (this.waterY(x) - yH) * z * z + Math.sin(x / len + sw.ph + t * 0.12) * amp;
          x ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.strokeStyle = `rgba(200,212,240,${((0.05 + 0.28 * z) * fade * wv).toFixed(3)})`;
        g.lineWidth = 0.6 + 2.2 * z;
        g.stroke();
      }
    }
    g.restore();
    // 모래 위로 쓸리는 물(파도 세기를 부드럽게 따라감). 파도를 끄면 물가에 잔잔히 닿기만
    {
      const target = wv > 0.01 ? lv('waves') : 0.3;
      this.wash += (target - this.wash) * Math.min(1, dt * 1.1);
      const rising = this.wash > this.prevWash; this.prevWash = this.wash;
      this.wet = Math.max(this.wash, this.wet - dt * 0.03);
      const reach = h * 0.085 * wv, x0 = P[0];
      const edge = (x, k) => this.waterY(x) + (2 * s + reach * k) * (0.35 + 0.65 * clamp01((x - x0) / (w * 0.25))) + Math.sin(x / (85 * s) + t * 0.35) * 3 * s * (0.3 + wv);
      g.save(); g.clip(this.sand);
      if (wv > 0.01) {
        g.fillStyle = `rgba(22,24,44,${(0.3 * wv).toFixed(3)})`;
        g.beginPath(); g.moveTo(x0, P[1]);
        for (let x = x0; x <= w + 12; x += 16) g.lineTo(x, edge(x, 0.08 + 0.62 * this.wet) + 5 * s);
        g.lineTo(w + 12, P[1] - 4); g.closePath(); g.fill();
      }
      const front = 0.08 + 0.62 * this.wash;
      g.fillStyle = 'rgba(52,66,104,0.9)';
      g.beginPath(); g.moveTo(x0, P[1] - 3);
      for (let x = x0; x <= w + 12; x += 12) g.lineTo(x, edge(x, front));
      g.lineTo(w + 12, P[1] - 4); g.closePath(); g.fill();
      g.strokeStyle = `rgba(232,238,250,${((rising ? 0.8 : 0.5) * (0.35 + 0.65 * wv)).toFixed(3)})`;
      g.lineWidth = (rising ? 2.6 : 1.8) * Math.max(0.8, s);
      g.beginPath();
      for (let x = x0; x <= w + 12; x += 12) { const y = edge(x, front); x > x0 ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      if (wv > 0.01) {
        g.fillStyle = `rgba(236,242,252,${(0.55 * wv).toFixed(3)})`;
        for (const f of this.foam) {
          f.ph += dt * 1.5;
          const x = x0 + f.x * (w - x0), y = edge(x, front) - 2 * s - Math.abs(Math.sin(f.ph)) * 5 * s;
          g.beginPath(); g.arc(x, y, f.r * Math.max(0.8, s), 0, TAU); g.fill();
        }
      }
      g.restore();
    }

    // ── 개울(시냇물) ──
    const br = A.stream;
    if (br > 0.01) {
      g.globalAlpha = br;
      g.drawImage(this.brookCv, 0, 0);
      const k = 0.7 + 0.6 * (of('stream').on ? lv('stream') : 0.5);
      g.save(); g.clip(this.brook);
      g.lineCap = 'round';
      for (const f of this.flow) {
        f.t += dt * f.v * 0.05 * (0.4 + f.t * 1.6) * k;
        if (f.t > 1.02) { f.t = 0; f.u = rr(-0.9, 0.9); }
        const [x, y] = this.bpos(f.t, f.u), [x2, y2] = this.bpos(Math.max(0, f.t - 0.012 * f.l * (0.3 + f.t)), f.u);
        g.strokeStyle = `rgba(220,228,250,${(f.a * Math.sin(Math.PI * Math.min(1, f.t * 1.05)) * br).toFixed(3)})`;
        g.lineWidth = Math.max(0.8, (0.6 + 1.6 * f.t) * s);
        g.beginPath(); g.moveTo(x2, y2); g.lineTo(x, y); g.stroke();
      }
      g.globalCompositeOperation = 'lighter';
      for (const p of this.bglints) {
        const a = Math.sin(t * p.sp + p.ph);
        if (a < 0.7) continue;
        const [x, y] = this.bpos(p.t, p.u), q = (1 + 3 * p.t) * s;
        g.fillStyle = `rgba(235,238,255,${((a - 0.7) * 2.2 * br * (1 - 0.7 * cloud)).toFixed(3)})`;
        g.fillRect(x - q * 2, y, q * 4, Math.max(1, q * 0.5));
      }
      g.globalCompositeOperation = 'source-over';
      g.restore();
      g.fillStyle = 'rgba(230,236,252,0.75)';
      for (const d of this.drops) { // 여울 물방울
        d.d += dt * d.v * 1.6 * k;
        if (d.d > 1) { d.d = 0; d.i = Math.floor(R() * this.foamX.length); d.dx = rr(-5, 5); }
        const x = this.foamX[d.i] + d.dx * s, y = this.yc - 3 * s + d.d * 12 * s, q = Math.max(1, 1.4 * s * (1 - d.d));
        g.globalAlpha = (1 - d.d) * br;
        g.fillRect(x, y, q, q * 1.6);
      }
      g.globalAlpha = 1;
    }

    // ── 빗방울이 물에 듣는 자리(바다·개울) ──
    const rain = Math.min(1, A.rain + A.storm * 1.2);
    if (rain > 0.01) {
      const n = rain * 70 * dt * (w / 900);
      // 고리는 보이는 물 위에만(땅·숲·물가 바위·개울 돌과 흰 물살·덤불 위에는 없음). 자리를 몇 번 다시 뽑아 수는 그대로
      for (let i = 0; i < n || (i === 0 && R() < n); i++) {
        const brookDrop = br > 0.4 && R() < 0.25;
        for (let tries = 0; tries < 8; tries++) {
          let x, y, k;
          if (brookDrop) { [x, y] = this.bpos(Math.pow(R(), 0.6), rr(-0.85, 0.85)); k = (y - this.by0) / (h - this.by0); }
          else { x = rr(this.xE - 4 * s, w); y = rr(yH + 3 * s, this.waterY(x) - 2 * s); k = clamp01((y - yH) / (P[1] + h * 0.07 - yH)); }
          if (!this.ringFits(brookDrop ? this.brookBits : this.seaBits, x, y, RING_MAX * (0.4 + 1.4 * k) * s)) continue;
          this.rings.push(brookDrop ? { x, y, k, age: 0 } : { x, y, k, age: 0, sea: true });
          break;
        }
      }
    }
    if (this.rings.length) {
      g.lineWidth = Math.max(0.6, 0.8 * s);
      this.rings = this.rings.filter((q) => (q.age += dt) < RING_LIFE);
      for (const q of this.rings) {
        const rad = (1 + 9 * q.age) * (0.4 + 1.4 * q.k) * s;
        g.strokeStyle = `rgba(210,220,250,${(0.4 * (1 - q.age / RING_LIFE) * rain).toFixed(3)})`;
        g.beginPath(); g.ellipse(q.x, q.y, rad, rad * 0.32, 0, 0, TAU); g.stroke();
      }
    }

    // ── 구름 낀 밤은 땅도 어둡다 ──
    if (cloud > 0.005) { g.fillStyle = `rgba(4,7,14,${(0.32 * cloud).toFixed(3)})`; g.fillRect(0, 0, w, h); }

    // ── 화톳불 ──
    const fa = A.fire;
    if (fa > 0.01 || this.flames.length || this.embers.length) this.drawFire(g, w, h, dt, fa, of('fire').on ? lv('fire') : 0.5, W);

    // ── 반딧불(여름밤 풀벌레) ──
    if (A.night > 0.01) {
      g.globalCompositeOperation = 'lighter';
      for (const f of this.ff) {
        f.ph += dt * 1.3;
        f.vx += rr(-20, 20) * dt + W * 30 * dt; f.vy += rr(-20, 20) * dt;
        f.vx *= 0.98; f.vy *= 0.98;
        f.x += f.vx * dt * s; f.y = Math.min(h * 0.98, Math.max(yH + h * 0.05, f.y + f.vy * dt * s));
        if (f.x > this.sandX(Math.max(f.y, P[1])) + 20 * s) f.x = -10; if (f.x < -12) f.x = this.sandX(Math.max(f.y, P[1]));
        const a = Math.max(0, Math.sin(f.ph)) ** 3 * A.night * (1 - 0.5 * rain);
        if (a < 0.02) continue;
        g.globalAlpha = a;
        const d = 13 * Math.max(0.7, s); g.drawImage(this.ffGlow, f.x - d, f.y - d, d * 2, d * 2);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }

    // ── 앞 풀(바람이 불면 눕는다)·날리는 씨앗 ──
    g.strokeStyle = '#070c0b';
    for (const b of this.blades) {
      const bend = (W * 0.6 + 0.05 * Math.sin(t * (1.2 + 2 * W) + b.ph) + 0.06 * Math.sin(t * 5 + b.ph * 2) * W) * b.hgt;
      g.lineWidth = b.wdt;
      g.beginPath(); g.moveTo(b.x, b.y);
      g.quadraticCurveTo(b.x + bend * 0.3, b.y - b.hgt * 0.55, b.x + bend, b.y - b.hgt + Math.abs(bend) * 0.25);
      g.stroke();
    }
    if (A.wind > 0.01) {
      g.fillStyle = `rgba(230,226,240,${(0.5 * A.wind).toFixed(3)})`;
      for (const p of this.seeds) {
        p.ph += dt * 2; p.x += (20 + 160 * W) * dt * s; p.y += Math.sin(p.ph) * 12 * dt * s;
        if (p.x > w + 10) { p.x = -10; p.y = rr(yH + h * 0.05, h * 0.95); }
        g.fillRect(p.x, p.y, 2 * Math.max(0.8, s), 2 * Math.max(0.8, s));
      }
    }

    // ── 빗줄기 ──
    if (rain > 0.01) {
      const slant = 0.1 + 0.3 * W, n = Math.round(this.streaks.length * Math.min(1, 0.45 * A.rain + A.storm));
      const lvl = 0.75 + 0.25 * Math.max(lv('rain') * A.rain, lv('storm') * A.storm);
      g.lineWidth = Math.max(1, 0.9 * s);
      for (let i = 0; i < n; i++) {
        const st = this.streaks[i];
        st.y += st.v * dt * lvl; st.x -= st.v * dt * slant * lvl;
        if (st.y > h) { st.y = -st.l; st.x = R() * w * 1.3; }
        g.strokeStyle = `rgba(185,200,235,${(st.a * rain).toFixed(3)})`;
        g.beginPath(); g.moveTo(st.x, st.y); g.lineTo(st.x + st.l * slant * s, st.y - st.l * s); g.stroke();
      }
    }

    // ── 안개(소음: 백색·분홍·갈색, 켠 것들의 색으로) ──
    if (mist > 0.01) {
      for (const band of this.fogBands) {
        band.x = (band.x + (band.v + 10 * W * Math.sign(band.v || 1)) * dt) % (w * band.sc);
        const bw = w * band.sc, bh = band.hh, x0 = ((band.x % bw) + bw) % bw - bw;
        for (const k of ['white', 'pink', 'brown']) {
          if (A[k] < 0.01) continue;
          g.globalAlpha = Math.min(0.6, A[k] * 0.5);
          for (let x = x0; x < w; x += bw) g.drawImage(this.fog[k], x, band.y - bh / 2, bw, bh);
        }
      }
      g.globalAlpha = 1;
      const tint = [0, 0, 0]; let sum = 0;
      for (const k of ['white', 'pink', 'brown']) { sum += A[k]; NOISE_RGB[k].forEach((v, i) => { tint[i] += v * A[k]; }); }
      g.fillStyle = css(tint.map((v) => v / Math.max(sum, 1e-6)), 0.07 * mist);
      g.fillRect(0, 0, w, h);
    }

    // ── 번개가 땅까지 비춤 ──
    if (flash > 0.02) {
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = `rgba(150,165,220,${Math.min(0.3, flash * 0.25).toFixed(3)})`; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
    }
    vignette(g, w, h, 0.42);
  }

  bpos(t, u) { const y = this.by0 + (this.h - this.by0) * t; return [this.bcx(y) + u * this.bhw(y), y]; }

  /** 물 마스크(바다·개울)에서 (x, y)가 보이는 물인지 */
  waterAt(kind, x, y) {
    const b = kind === 'sea' ? this.seaBits : kind === 'brook' ? this.brookBits : kind;
    if (!b) return false;
    const ix = Math.floor(x * MASK), iy = Math.floor(y * MASK);
    return ix >= 0 && iy >= 0 && ix < b.w && iy < b.h && b.a[iy * b.w + ix] === 1;
  }

  /** 다 자란 고리(반지름 rad, 납작한 타원)가 가운데와 네 끝 모두 물 위에 드는지 */
  ringFits(b, x, y, rad) {
    const ry = rad * 0.32;
    return this.waterAt(b, x, y) && this.waterAt(b, x - rad, y) && this.waterAt(b, x + rad, y) && this.waterAt(b, x, y - ry) && this.waterAt(b, x, y + ry);
  }

  makeBolt(w) {
    const yH = this.yH;
    let x = rr(0.5, 0.92) * w, y = 0;
    const pts = [[x, y]];
    while (y < yH - 4) { y = Math.min(yH - 2, y + rr(10, 26) * this.s); x += rr(-18, 18) * this.s; pts.push([x, y]); }
    return pts;
  }

  drawFire(g, w, h, dt, fa, lvl, W) {
    const t = this.t, s = this.fs, [cx, base] = this.F;
    const glowK = fa * (0.6 + 0.4 * lvl);
    // 둘레를 비추는 불빛(모래·돌·통나무)
    if (glowK > 0.01) {
      g.globalCompositeOperation = 'lighter';
      const R0 = h * 0.28 * (0.9 + 0.1 * Math.sin(t * 9) * Math.sin(t * 3.3));
      const gr = g.createRadialGradient(cx, base - 10 * s, 0, cx, base - 10 * s, R0);
      gr.addColorStop(0, `rgba(255,150,60,${(0.42 * glowK).toFixed(3)})`); gr.addColorStop(0.35, `rgba(220,90,30,${(0.16 * glowK).toFixed(3)})`); gr.addColorStop(1, 'rgba(160,50,20,0)');
      g.fillStyle = gr; g.fillRect(cx - R0, base - 10 * s - R0, R0 * 2, R0 * 2);
      g.globalCompositeOperation = 'source-over';
    }
    // 불꽃 입자
    const rate = 170 * (0.6 + 0.6 * lvl) * fa;
    for (let i = 0; i < rate * dt; i++) {
      this.flames.push({ x: cx + rr(-30, 30) * s * (1 - R() * 0.4), y: base - rr(2, 10) * s, vx: rr(-5, 5) * s, vy: -rr(45, 95) * s * (0.8 + 0.4 * lvl), life: 0, max: rr(0.4, 0.95), r: rr(10, 20) * s });
    }
    if (R() < dt * (2 + 8 * lvl) * fa) this.embers.push({ x: cx + rr(-20, 20) * s, y: base - 18 * s, vx: rr(-10, 10) * s, vy: -rr(30, 80) * s, life: 0, max: rr(1.4, 3), ph: R() * TAU });
    if (R() < dt * 3 * fa) this.smoke.push({ x: cx + rr(-8, 8) * s, y: base - 40 * s, life: 0, max: rr(4, 7), dx: R() * 2 - 1 });
    g.globalCompositeOperation = 'lighter';
    this.flames = this.flames.filter((p) => (p.life += dt) < p.max);
    for (const p of this.flames) {
      const k = p.life / p.max;
      p.x += (p.vx + Math.sin(t * 9 + p.y * 0.05) * 8 * s + W * 30 * s * k) * dt;
      p.y += p.vy * dt; p.vx *= 0.98;
      const r = p.r * (1 - k * 0.75);
      const col = k < 0.2 ? '255,214,140' : k < 0.5 ? '255,150,50' : '220,64,18';
      g.globalAlpha = (1 - k) * 0.24;
      g.drawImage(this.tint(col), p.x - r, p.y - r, r * 2, r * 2);
    }
    this.embers = this.embers.filter((p) => (p.life += dt) < p.max);
    g.fillStyle = '#ffb455';
    for (const p of this.embers) {
      p.ph += dt * 3; p.x += (p.vx + Math.sin(p.ph) * 10 * s + W * 50 * s) * dt; p.y += p.vy * dt;
      g.globalAlpha = 1 - p.life / p.max;
      g.fillRect(p.x, p.y, 1.8 * s + 0.6, 1.8 * s + 0.6);
    }
    g.globalCompositeOperation = 'source-over';
    // 연기(바람에 기움)
    this.smoke = this.smoke.filter((p) => (p.life += dt) < p.max);
    for (const p of this.smoke) {
      const k = p.life / p.max, size = (12 + 60 * k) * s;
      g.globalAlpha = 0.12 * (1 - k) * Math.min(1, p.life * 2);
      g.drawImage(this.smokeSpr, p.x + (p.dx * 6 + (20 + 140 * W) * k * k) * s - size / 2, p.y - 110 * k * s - size / 2, size, size);
    }
    g.globalAlpha = 1;
  }

  tint(col) { return (this.tints[col] = this.tints[col] || glow(`rgba(${col},1)`, 64)); }
}
