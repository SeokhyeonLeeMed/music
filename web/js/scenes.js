// "풍경" 테마: 배경 소리에 맞는 움직이는 그림(캔버스). 이미지 파일 없이 그린다.
// 고른 풍경(현재 날씨·사계절·겨울 둘)을 보여 주고, ASMR을 고르면 가장 나중에 켠 배경 소리의 풍경을 보여 준다.
import { weather, sunTimes, describe } from './weather.js';
import * as land from './scenes-land.js';
import { Cove } from './scenes-mix.js';

const R = Math.random;
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const rr = (a, b) => a + R() * (b - a);

function vgrad(g, h, stops) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  return gr;
}

/** 부드러운 원(빛망울·불꽃) 스프라이트 */
function sprite(color, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, color);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return c;
}

let grainTile = null;
function grain() {
  if (grainTile) return grainTile;
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const g = c.getContext('2d'), img = g.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) { const v = R() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  return (grainTile = c);
}

function vignette(g, w, h, a = 0.55) {
  const gr = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.25, w / 2, h * 0.5, Math.max(w, h) * 0.75);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(1, `rgba(0,0,0,${a})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

function hills(g, w, h, base, amp, seed, color) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w; x += 8) {
    const t = x / w;
    g.lineTo(x, base - amp * (0.5 * Math.sin(t * 5.1 + seed) + 0.3 * Math.sin(t * 11.3 + seed * 2) + 0.2 * Math.sin(t * 23 + seed * 3)));
  }
  g.lineTo(w, h);
  g.fill();
}

// ───────── 비 / 천둥 번개 ─────────
class Rain {
  constructor(storm) { this.storm = storm; }
  init(w, h) {
    this.bokeh = Array.from({ length: 34 }, () => ({ x: R() * w, y: rr(0.35, 1) * h, r: rr(10, 55) * (w / 900), warm: R() < 0.6, a: rr(0.05, 0.2), ph: R() * TAU }));
    this.streaks = Array.from({ length: this.storm ? 420 : 260 }, () => ({ x: R() * w * 1.2, y: R() * h, l: rr(14, 34), v: rr(900, 1500), a: rr(0.12, 0.35) }));
    this.drops = Array.from({ length: 70 }, () => ({ x: R() * w, y: R() * h, r: rr(1.4, 4.2), vy: R() < 0.15 ? rr(10, 60) : 0, trail: 0 }));
    this.warm = sprite('rgba(255,180,110,1)');
    this.cool = sprite('rgba(130,175,255,1)');
    this.bolt = null;
    this.lastEvent = -1;
  }
  draw(g, w, h, dt, info) {
    const lvl = info.on ? 0.6 + 0.4 * info.level : 0.55;
    g.fillStyle = vgrad(g, h, this.storm ? [[0, '#04070c'], [1, '#111a27']] : [[0, '#09131f'], [1, '#1b2a3d']]);
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    for (const b of this.bokeh) {
      b.ph += dt * 0.4;
      g.globalAlpha = b.a * (0.75 + 0.25 * Math.sin(b.ph));
      g.drawImage(b.warm ? this.warm : this.cool, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
    }
    g.globalAlpha = 1;
    // 번개: 천둥 소리보다 0.4초 먼저
    let flash = 0;
    if (this.storm && info.timeline) {
      const { pos, events, duration } = info.timeline;
      events.forEach((e, i) => {
        const t = e.t ?? e, k = e.k ?? 1; // 녹음에서 찾은 천둥 시각과 세기
        let x = pos - (t - 0.45);
        if (x < -duration / 2) x += duration;
        if (x >= 0 && x < 1.2) {
          flash = Math.max(flash, ((x < 0.06 ? 1 : Math.exp(-(x - 0.06) / 0.12)) + (x > 0.22 && x < 0.3 ? 0.7 : 0)) * k);
          if (this.lastEvent !== i) { this.lastEvent = i; this.bolt = k > 0.55 ? this.makeBolt(w, h) : null; }
        }
      });
    }
    if (flash > 0.02) {
      g.fillStyle = `rgba(200,215,255,${Math.min(0.55, flash * 0.5)})`;
      g.fillRect(0, 0, w, h);
      if (flash > 0.35 && this.bolt) {
        g.strokeStyle = `rgba(235,240,255,${Math.min(1, flash)})`;
        g.lineWidth = 2.2;
        g.beginPath();
        this.bolt.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over';
    // 빗줄기
    const slant = this.storm ? 0.28 : 0.12;
    g.lineWidth = 1;
    for (const s of this.streaks) {
      s.y += s.v * dt * lvl;
      s.x -= s.v * dt * slant * lvl;
      if (s.y > h) { s.y = -s.l; s.x = R() * w * 1.25; }
      g.strokeStyle = `rgba(185,210,245,${s.a * lvl})`;
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.lineTo(s.x + s.l * slant, s.y - s.l);
      g.stroke();
    }
    // 유리에 맺힌 물방울
    for (const d of this.drops) {
      if (d.vy) {
        d.y += d.vy * dt;
        d.trail = Math.min(80, d.trail + d.vy * dt);
        if (d.y > h + 10) { d.y = -10; d.x = R() * w; d.trail = 0; }
        g.strokeStyle = 'rgba(190,215,255,0.08)';
        g.lineWidth = d.r * 0.9;
        g.beginPath(); g.moveTo(d.x, d.y - d.trail); g.lineTo(d.x, d.y); g.stroke();
      } else if (R() < 0.0006) d.vy = rr(15, 70);
      g.fillStyle = 'rgba(10,20,35,0.45)';
      g.beginPath(); g.arc(d.x, d.y, d.r, 0, TAU); g.fill();
      g.fillStyle = 'rgba(210,230,255,0.5)';
      g.beginPath(); g.arc(d.x - d.r * 0.3, d.y - d.r * 0.35, d.r * 0.35, 0, TAU); g.fill();
    }
    vignette(g, w, h, 0.5);
  }
  makeBolt(w, h) {
    let x = rr(0.2, 0.8) * w, y = 0;
    const pts = [[x, y]];
    while (y < h * 0.55) { y += rr(12, 30); x += rr(-22, 22); pts.push([x, y]); }
    return pts;
  }
}

// ───────── 파도(해 질 녘 바다) ─────────
// 물결 줄은 수평선에서 해변 쪽으로 다가오며(원근) 커지고, 해변에서는 밀려온 물이 소리 세기를 부드럽게 따라
// 모래 위로 쓸려 올라왔다 빠진다. 옆으로 미끄러지는 움직임은 없다.
class Waves {
  init(w, h) {
    this.w = w; this.h = h;
    this.hz = h * 0.46; this.shore = h * 0.72;
    this.swells = Array.from({ length: 8 }, (_, i) => ({ z: i / 8, ph: R() * TAU, k: rr(0.8, 1.25) }));
    this.sparks = Array.from({ length: 46 }, () => ({ y: R(), x: rr(-1, 1), ph: R() * TAU, sp: rr(0.6, 1.6) }));
    this.foam = Array.from({ length: 90 }, () => ({ x: R(), r: rr(0.6, 2.2), ph: R() * TAU }));
    this.wash = 0.35; this.wet = 0.35; this.prevWash = 0.35;
    // 하늘·해·바다 바탕은 한 번만 그린다
    const bg = (this.bg = document.createElement('canvas'));
    bg.width = w; bg.height = h;
    const g = bg.getContext('2d');
    const hz = this.hz;
    g.fillStyle = vgrad(g, hz, [[0, '#18203a'], [0.55, '#4a3b63'], [1, '#e3906f']]);
    g.fillRect(0, 0, w, hz);
    // 지는 해: 중심을 수평선 조금 아래에 두고 수평선 위로 나온 부분만(예전엔 반원 밑변이 수평선보다
    // 높이의 3.5%만큼 위에 있어 해가 떠 보였다 — 2026-12-10 사용자)
    const sx = w * 0.66, sr = h * 0.055, sy = hz + sr * 0.18, sun = sprite('rgba(255,196,140,1)', 128);
    g.save();
    g.beginPath(); g.rect(0, 0, w, hz); g.clip();
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.7;
    g.drawImage(sun, sx - sr * 4, sy - sr * 4, sr * 8, sr * 8);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#ffd9a8';
    g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
    g.restore();
    const sea = g.createLinearGradient(0, hz, 0, this.shore);
    sea.addColorStop(0, '#3a4466'); sea.addColorStop(0.35, '#283656'); sea.addColorStop(1, '#16243c');
    g.fillStyle = sea;
    g.fillRect(0, hz, w, this.shore - hz + 2);
    // 해가 닿은 수평선이 물 위로 번진다
    const hg = g.createRadialGradient(sx, hz, 0, sx, hz, sr * 3.2);
    hg.addColorStop(0, 'rgba(255,214,168,0.55)'); hg.addColorStop(1, 'rgba(255,214,168,0)');
    g.save(); g.translate(0, hz); g.scale(1, 0.18); g.translate(0, -hz);
    g.fillStyle = hg; g.fillRect(sx - sr * 3.2, hz - sr * 3.2, sr * 6.4, sr * 6.4);
    g.restore();
    this.sx = sx;
  }
  draw(g, w, h, dt, info) {
    const t = (this.t = (this.t || 0) + dt);
    const hz = this.hz, shore = this.shore;
    g.drawImage(this.bg, 0, 0);
    // 해 그림자 반짝임: 제자리에서 반짝이기만
    for (const s of this.sparks) {
      s.ph += dt * s.sp * 2.2;
      const y = hz + 3 + s.y * (shore - hz) * 0.85, spread = 8 + s.y * w * 0.07;
      g.fillStyle = `rgba(255,205,160,${(0.22 * Math.max(0, Math.sin(s.ph)) * (1 - s.y * 0.7)).toFixed(3)})`;
      g.fillRect(this.sx + s.x * spread, y, 5 + s.y * 20, 1.5);
    }
    // 다가오는 물결
    for (const s of this.swells) {
      s.z += dt / 10;
      if (s.z >= 1) { s.z -= 1; s.ph = R() * TAU; s.k = rr(0.8, 1.25); }
      const z = s.z, y = hz + (shore - hz) * z * z, amp = (0.4 + 6 * z * z) * (h / 800);
      const fade = z > 0.9 ? (1 - z) / 0.1 : 1;
      const len = (40 + 260 * z) * s.k;
      g.beginPath();
      for (let x = -10; x <= w + 10; x += 12) {
        const yy = y + Math.sin(x / len + s.ph + t * 0.12) * amp;
        x < 0 ? g.moveTo(x, yy) : g.lineTo(x, yy);
      }
      g.strokeStyle = `rgba(205,218,240,${((0.05 + 0.3 * z) * fade).toFixed(3)})`;
      g.lineWidth = 0.6 + 2.4 * z;
      g.stroke();
    }
    // 해변으로 쓸려 오는 물(소리를 늦게, 부드럽게 따라감)
    const target = info.on ? info.level : 0.45 + 0.3 * Math.sin(t * 0.7);
    this.wash += (target - this.wash) * Math.min(1, dt * 1.1);
    const rising = this.wash > this.prevWash;
    this.prevWash = this.wash;
    this.wet = Math.max(this.wash, this.wet - dt * 0.03);
    const span = h - shore, front = shore + span * (0.08 + 0.62 * this.wash), wetY = shore + span * (0.08 + 0.62 * this.wet);
    const edge = (x, base) => base + Math.sin(x / 85 + t * 0.35) * 5 + Math.sin(x / 31 + 1.7) * 2.5;
    // 모래
    const sand = g.createLinearGradient(0, shore, 0, h);
    sand.addColorStop(0, '#3a3140'); sand.addColorStop(1, '#2a2330');
    g.fillStyle = sand;
    g.fillRect(0, shore, w, h - shore);
    // 젖은 모래(물이 빠진 자리)
    g.fillStyle = 'rgba(20,24,40,0.35)';
    g.beginPath(); g.moveTo(0, shore);
    for (let x = 0; x <= w; x += 16) g.lineTo(x, edge(x, wetY) + 6);
    g.lineTo(w, shore); g.fill();
    // 물
    const sheet = g.createLinearGradient(0, shore, 0, front);
    sheet.addColorStop(0, 'rgba(40,62,98,0.95)'); sheet.addColorStop(1, 'rgba(120,150,190,0.55)');
    g.fillStyle = sheet;
    g.beginPath(); g.moveTo(0, shore - 2);
    for (let x = 0; x <= w; x += 12) g.lineTo(x, edge(x, front));
    g.lineTo(w, shore - 2); g.fill();
    // 거품 줄과 거품 알갱이
    g.strokeStyle = `rgba(238,243,250,${rising ? 0.85 : 0.55})`;
    g.lineWidth = rising ? 3 : 2;
    g.beginPath();
    for (let x = 0; x <= w; x += 12) { const y = edge(x, front); x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    g.fillStyle = 'rgba(240,245,252,0.6)';
    for (const f of this.foam) {
      f.ph += dt * 1.5;
      const x = f.x * w, y = edge(x, front) - 3 - Math.abs(Math.sin(f.ph)) * 6;
      g.beginPath(); g.arc(x, y, f.r * (h / 800), 0, TAU); g.fill();
    }
    // 부서지는 물결 띠(해변선)
    g.strokeStyle = 'rgba(225,235,248,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 0; x <= w; x += 12) { const y = shore - 2 + Math.sin(x / 60 + t * 0.5) * 2; x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    vignette(g, w, h, 0.45);
  }
}

// ───────── 장작불 ─────────
class Fire {
  init(w, h) {
    this.flames = [];
    this.embers = [];
    this.spr = sprite('rgba(255,255,255,1)', 64);
  }
  draw(g, w, h, dt, info) {
    const t = (this.t = (this.t || 0) + dt);
    const lv = info.on ? info.level : 0.5 + 0.2 * Math.sin(t * 7) * Math.sin(t * 2.3);
    const cx = w / 2, base = h * 0.74, s = Math.min(w, h) / 700;
    const glow = 0.55 + 0.45 * lv;
    const bg = g.createRadialGradient(cx, base, 10, cx, base, Math.max(w, h) * (0.55 + 0.1 * glow));
    bg.addColorStop(0, `rgba(${120 + 60 * glow | 0},${50 + 25 * glow | 0},16,1)`);
    bg.addColorStop(0.35, '#2a1209');
    bg.addColorStop(1, '#060302');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    // 땅과 돌
    g.fillStyle = '#0d0705';
    g.beginPath(); g.ellipse(cx, base + 40 * s, 360 * s, 70 * s, 0, 0, TAU); g.fill();
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.05 + i * 0.1125), x = cx + Math.cos(a) * 190 * s, y = base + 30 * s + Math.sin(a) * 34 * s;
      g.fillStyle = `rgb(${38 + 30 * glow * (1 - Math.abs(Math.cos(a))) | 0},26,20)`;
      g.beginPath(); g.ellipse(x, y, 34 * s, 20 * s, 0, 0, TAU); g.fill();
    }
    // 장작
    g.fillStyle = '#1a0e08';
    for (const [ang, dx] of [[-0.35, -30], [0.35, 30], [0, 0]]) {
      g.save();
      g.translate(cx + dx * s, base + 10 * s);
      g.rotate(ang);
      g.fillRect(-150 * s, -16 * s, 300 * s, 32 * s);
      g.fillStyle = `rgba(255,${90 + 60 * lv | 0},30,${0.25 + 0.35 * lv})`;
      g.fillRect(-40 * s, -16 * s, 80 * s, 6 * s);
      g.fillStyle = '#1a0e08';
      g.restore();
    }
    // 불꽃 입자
    const rate = 260 * (0.6 + 0.6 * lv);
    for (let i = 0; i < rate * dt; i++) {
      this.flames.push({ x: cx + rr(-95, 95) * s * (1 - R() * 0.4), y: base - rr(0, 20) * s, vx: rr(-12, 12) * s, vy: -rr(90, 190) * s * (0.8 + 0.4 * lv), life: 0, max: rr(0.45, 1.1), r: rr(26, 52) * s });
    }
    if (R() < dt * (3 + 10 * lv)) this.embers.push({ x: cx + rr(-60, 60) * s, y: base - 40 * s, vx: rr(-20, 20) * s, vy: -rr(40, 110) * s, life: 0, max: rr(1.5, 3.5), ph: R() * TAU });
    g.globalCompositeOperation = 'lighter';
    this.flames = this.flames.filter((p) => (p.life += dt) < p.max);
    for (const p of this.flames) {
      const k = p.life / p.max;
      p.x += (p.vx + Math.sin(t * 9 + p.y * 0.03) * 18 * s) * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      const r = p.r * (1 - k * 0.75);
      const col = k < 0.2 ? [255, 214, 140] : k < 0.5 ? [255, 150, 50] : [220, 64, 18];
      g.globalAlpha = (1 - k) * 0.2;
      g.filter = 'none';
      g.drawImage(this.tint(col), p.x - r, p.y - r, r * 2, r * 2);
    }
    this.embers = this.embers.filter((p) => (p.life += dt) < p.max);
    for (const p of this.embers) {
      p.ph += dt * 3;
      p.x += (p.vx + Math.sin(p.ph) * 15 * s) * dt;
      p.y += p.vy * dt;
      g.globalAlpha = 1 - p.life / p.max;
      g.fillStyle = '#ffb455';
      g.fillRect(p.x, p.y, 2.2 * s + 0.8, 2.2 * s + 0.8);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    vignette(g, w, h, 0.6);
  }
  tint([r, gg, b]) {
    const key = `${r},${gg},${b}`;
    this.cache = this.cache || {};
    return (this.cache[key] = this.cache[key] || sprite(`rgba(${key},1)`, 64));
  }
}

// ───────── 바람(해 질 녘 들판) ─────────
class Wind {
  init(w, h) {
    this.blades = Array.from({ length: Math.floor(w / 4) }, (_, i) => ({ x: (i / (w / 4)) * w + rr(-3, 3), hgt: rr(0.06, 0.2) * h, ph: R() * TAU, wdt: rr(1.2, 2.6) }));
    this.clouds = Array.from({ length: 7 }, () => ({ x: R() * w, y: rr(0.08, 0.4) * h, rx: rr(80, 220) * (w / 1000), ry: rr(14, 34), a: rr(0.05, 0.12) }));
    this.seeds = Array.from({ length: 28 }, () => ({ x: R() * w, y: rr(0.4, 0.9) * h, ph: R() * TAU }));
  }
  draw(g, w, h, dt, info) {
    const t = (this.t = (this.t || 0) + dt);
    const gust = info.on ? info.level : 0.4 + 0.25 * Math.sin(t * 0.3);
    g.fillStyle = vgrad(g, h, [[0, '#1e2742'], [0.45, '#5a4a6a'], [0.68, '#d39a7c'], [1, '#d39a7c']]);
    g.fillRect(0, 0, w, h);
    for (const c of this.clouds) {
      c.x += (8 + 40 * gust) * dt;
      if (c.x - c.rx > w) c.x = -c.rx;
      g.fillStyle = `rgba(255,225,215,${c.a})`;
      g.beginPath(); g.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, TAU); g.fill();
    }
    hills(g, w, h, h * 0.66, h * 0.05, 1.3, '#3a3046');
    hills(g, w, h, h * 0.76, h * 0.045, 4.1, '#211c2a');
    g.strokeStyle = '#0f0c14';
    for (const b of this.blades) {
      const bend = (gust * 0.55 + 0.07 * Math.sin(t * 2.2 + b.ph) + 0.05 * Math.sin(t * 5 + b.ph * 2) * gust) * b.hgt;
      g.lineWidth = b.wdt;
      g.beginPath();
      g.moveTo(b.x, h);
      g.quadraticCurveTo(b.x + bend * 0.3, h - b.hgt * 0.55, b.x + bend, h - b.hgt + Math.abs(bend) * 0.25);
      g.stroke();
    }
    g.fillStyle = 'rgba(255,235,210,0.55)';
    for (const p of this.seeds) {
      p.ph += dt * 2;
      p.x += (20 + 140 * gust) * dt;
      p.y += Math.sin(p.ph) * 12 * dt;
      if (p.x > w + 10) { p.x = -10; p.y = rr(0.4, 0.9) * h; }
      g.fillRect(p.x, p.y, 2, 2);
    }
    vignette(g, w, h, 0.4);
  }
}

// ───────── 소음(추상: 천천히 섞이는 빛 + 입자) ─────────
const NOISE_PAL = {
  white: { bg: '#15171b', c: ['#c7ccd4', '#8d96a3', '#e8eaee'] },
  pink: { bg: '#22141a', c: ['#ef9fb2', '#f5c2a2', '#c3779a'] },
  brown: { bg: '#160e09', c: ['#9a6440', '#c88c52', '#5f3a23'] },
};
class Noise {
  constructor(kind) { this.p = NOISE_PAL[kind]; }
  init() { this.blobs = this.p.c.concat(this.p.c[0]).map((c, i) => ({ spr: sprite(c, 256), ax: rr(0.2, 0.4), ay: rr(0.15, 0.3), fx: rr(0.03, 0.07), fy: rr(0.025, 0.06), ph: i * 1.7 })); }
  draw(g, w, h, dt) {
    const t = (this.t = (this.t || 0) + dt);
    g.fillStyle = this.p.bg;
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    for (const b of this.blobs) {
      const x = w * (0.5 + b.ax * Math.sin(t * b.fx * TAU + b.ph)), y = h * (0.45 + b.ay * Math.sin(t * b.fy * TAU + b.ph * 1.3));
      const r = Math.max(w, h) * 0.42;
      g.globalAlpha = 0.28;
      g.drawImage(b.spr, x - r, y - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 0.07;
    const tile = grain(), ox = -R() * 160, oy = -R() * 160;
    for (let y = oy; y < h; y += 160) for (let x = ox; x < w; x += 160) g.drawImage(tile, x, y);
    g.globalAlpha = 1;
    vignette(g, w, h, 0.5);
  }
}

const MAKERS = {
  rain: () => new Rain(false), storm: () => new Rain(true), waves: () => new Waves(), fire: () => new Fire(),
  wind: () => new Wind(), stream: () => new land.Brook(), night: () => new land.SummerNight(true), calm: () => new land.SummerNight(false),
  spring: () => new land.Lake('spring'), summer: () => new land.SummerNight(true), autumn: () => new land.Lake('autumn'),
  winter: () => new land.Winter(), winterClear: () => new land.WinterMorning(),
  white: () => new Noise('white'), pink: () => new Noise('pink'), brown: () => new Noise('brown'),
  live: () => new land.Live(), christmas: () => new land.Christmas(), mix: () => new Cove(),
};
const NOISES = new Set(['white', 'pink', 'brown']);
/** 일반 화면에서 판을 자를 때 남길 자리(0~1, 가로·세로). 지평선·물가 같은 중심이 보이게 */
const ANCHOR = {
  live: [0.56, 0.8], spring: [0.5, 0.7], autumn: [0.5, 0.7], summer: [0.5, 0.6], night: [0.5, 0.6], calm: [0.5, 0.6],
  winter: [0.47, 0.7], winterClear: [0.45, 0.66], christmas: [0.4, 0.72], stream: [0.5, 0.66], waves: [0.5, 0.62],
  fire: [0.5, 0.7], wind: [0.5, 0.66], rain: [0.5, 0.5], storm: [0.5, 0.5], mix: [0.55, 0.62],
};

/** 고를 수 있는 풍경(설정 → 풍경, 무대 위 풍경 단추). asmr = 켠 배경 소리의 풍경(가장 나중에 켠 소리),
 *  mix = 켠 소리가 모두 한 풍경에(바닷가 야영지, scenes-mix.js — 2026-12-10 사용자 요청) */
export const VIEWS = [
  ['live', '현재 날씨', '서울 시각·날씨'], ['spring', '봄', '벚꽃 호숫가'], ['summer', '여름', '반딧불 밤'], ['autumn', '가을', '단풍 호숫가'],
  ['winter', '겨울(눈)', '눈 내리는 숲'], ['winterClear', '겨울(맑음)', '얼어붙은 아침'], ['asmr', 'ASMR', '배경 소리의 풍경'],
  ['mix', 'ASMR(통합)', '켠 소리가 한 풍경에'],
];
const VIEW_IDS = new Set(VIEWS.map((v) => v[0]));
/** 배경 소리를 따라가는 풍경(소리를 켜면 이리로, 다 끄면 그 전 풍경으로) */
export const ASMR_VIEWS = new Set(['asmr', 'mix']);
/** 예전 값(자동·크리스마스 등)을 지금 목록으로 */
export const normView = (v) => (VIEW_IDS.has(v) ? v : v === 'christmas' ? 'winter' : 'live');

/** 무대(stages.js의 다른 테마와 같은 모양) */
export class SceneStage {
  constructor(root, cb) {
    this.cb = cb;
    this.root = root;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'scene-canvas';
    this.shade = document.createElement('div');
    this.shade.className = 'scene-shade';
    // 현재 날씨: 날짜·시계·날씨·일출 일몰(설정에서 하나씩 끌 수 있음)
    this.hud = document.createElement('div');
    this.hud.className = 'scene-hud';
    this.hud.hidden = true;
    this.hud.innerHTML = '<div class="hud-date"></div><div class="hud-time"></div><div class="hud-wx"></div>';
    root.append(this.canvas, this.shade, this.hud);
    this.hudAt = 0;
    this.g = this.canvas.getContext('2d');
    this.off = document.createElement('canvas');
    this.scenes = new Map();
    this.cur = null;
    this.prev = null;
    this.mix = 1;
    this.FW = this.FH = 0;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(root);
    this.onWin = () => this.resize();
    addEventListener('resize', this.onWin);
    this.resize();
  }
  /** 풍경 판(CSS px): 전체 화면(집중 화면) 무대 모양으로 그려 두고, 일반 화면에서는 같은 배율로 잘라 보여 준다.
   *  예전엔 무대 크기에 바로 맞춰 그려서, 집중 화면을 켜고 끌 때 그림이 가로나 세로 한쪽으로만 늘었다 줄었다. */
  frameSize(cw, ch) {
    const bar = document.getElementById('bar');
    const fw = innerWidth || cw, fh = Math.max(1, (innerHeight || ch) - (bar?.offsetHeight || 0));
    const A = Math.min(2.6, Math.max(0.42, fw / fh));
    let W = cw / ch > A ? cw : ch * A, H = cw / ch > A ? cw / A : ch;
    // 반올림 차이(몇 px)로 판을 다시 그리지 않게
    if (this.fw && Math.abs(W - this.fw) <= 3 && Math.abs(H - this.fh) <= 3 && this.fw >= cw && this.fh >= ch) { W = this.fw; H = this.fh; }
    this.fw = W; this.fh = H;
    return [W, H];
  }
  resize() {
    const cw = Math.max(1, this.root.clientWidth), ch = Math.max(1, this.root.clientHeight);
    const [W, H] = this.frameSize(cw, ch);
    // 화소 수 상한(약 240만): 큰 화면·고배율에서도 매 프레임 그리는 양을 묶어 둔다(판 기준이라 집중 화면을 켜고 꺼도 같다)
    const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(2.4e6 / Math.max(1, W * H)));
    const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
    const FW = Math.max(w, Math.round(W * dpr)), FH = Math.max(h, Math.round(H * dpr));
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = this.off.width = w;
      this.canvas.height = this.off.height = h;
    }
    if (FW !== this.FW || FH !== this.FH) { this.FW = FW; this.FH = FH; this.scenes.clear(); }
  }
  scene(id) {
    if (!this.scenes.has(id)) {
      const s = (MAKERS[id] || MAKERS.calm)();
      s.init(this.FW, this.FH);
      this.scenes.set(id, s);
    }
    return this.scenes.get(id);
  }
  setOptions(o) {
    this.view = normView(o?.view);
    this.fallback = ASMR_VIEWS.has(normView(o?.prevView)) ? 'live' : normView(o?.prevView);
    this.noiseColor = o?.noiseColor !== false;
    this.hudOpt = { clock: true, date: true, weather: true, sun: true, ...(o?.hud || {}) };
    this.hudAt = 0;
  }
  setTrack() {}
  /** 지금 보여 줄 풍경: 고른 풍경. ASMR이면 가장 나중에 켠 배경 소리(소음 색을 끄면 소음은 건너뜀), 소리가 없으면 그 전에 고른 풍경 */
  want(a) {
    if (this.view !== 'asmr') return this.view;
    let p = a?.primary || null;
    if (p && !this.noiseColor && NOISES.has(p)) p = [...(a.active?.() || [])].reverse().find((id) => !NOISES.has(id)) || null;
    return p || this.fallback;
  }
  sceneName(a) {
    const id = this.want(a);
    if (id === 'live') { const w = weather(), d = describe(w?.code); return w ? `현재 날씨 · ${d.name}` : '현재 날씨'; }
    return SCENE_NAMES[id] || '';
  }
  updateHud(now) {
    const o = this.hudOpt || {};
    const on = this.cur === 'live' && (o.clock || o.date || o.weather || o.sun);
    if (this.hud.hidden === !!on) this.hud.hidden = !on;
    if (!on || now - this.hudAt < 1000) return;
    this.hudAt = now;
    const d = new Date(), w = weather(), st = sunTimes(d);
    const p2 = (x) => String(x).padStart(2, '0'), hm = (t) => { const x = new Date(t); return `${p2(x.getHours())}:${p2(x.getMinutes())}`; };
    const [dateEl, timeEl, wxEl] = this.hud.children;
    dateEl.hidden = !o.date;
    timeEl.hidden = !o.clock;
    dateEl.textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일`;
    timeEl.textContent = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const parts = [];
    if (o.weather) { parts.push('서울'); if (w) { parts.push(describe(w.code).name); if (Number.isFinite(w.temp)) parts.push(`${Math.round(w.temp)}°`); } }
    if (o.sun && st.rise && st.set) parts.push(`일출 ${hm(st.rise)}`, `일몰 ${hm(st.set)}`);
    wxEl.hidden = !parts.length;
    wxEl.textContent = parts.join('  ·  ');
  }
  /** 판을 무대에 맞춰 자르는 자리: 풍경마다 중심(anchor, 0~1)이 다르다 */
  place(g, id) {
    const [ax, ay] = ANCHOR[id] || [0.5, 0.6];
    g.setTransform(1, 0, 0, 1, -Math.round((this.FW - g.canvas.width) * ax), -Math.round((this.FH - g.canvas.height) * ay));
  }
  frame(dt, st) {
    const a = st.ambient;
    const want = this.want(a);
    if (want !== this.cur) { this.prev = this.cur; this.cur = want; this.mix = this.prev ? 0 : 1; }
    this.updateHud(performance.now());
    const W = this.FW, H = this.FH;
    const step = st.reduceMotion ? 0 : dt;
    // of: 다른 소리의 정보(통합 풍경은 켠 소리 모두를 본다), noiseColor: 소음을 그 색으로(끄면 통합 풍경에 안개 없음)
    const info = (id) => ({ on: !!a?.isOn(id), level: a?.level(id) || 0, timeline: a?.timeline(id), of: info, noiseColor: this.noiseColor });
    const cur = this.scene(this.cur);
    this.place(this.g, this.cur);
    cur.draw(this.g, W, H, step, info(this.cur));
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.mix < 1 && this.prev) {
      this.mix = Math.min(1, this.mix + dt / 1.2);
      const og = this.off.getContext('2d'), prev = this.scene(this.prev);
      this.place(og, this.prev);
      prev.draw(og, W, H, step, info(this.prev));
      og.setTransform(1, 0, 0, 1, 0, 0);
      this.g.globalAlpha = 1 - this.mix;
      this.g.drawImage(this.off, 0, 0);
      this.g.globalAlpha = 1;
      if (this.mix >= 1) this.prev = null;
    }
  }
  destroy() { this.ro.disconnect(); removeEventListener('resize', this.onWin); this.canvas.remove(); this.shade.remove(); this.hud.remove(); }
}

export const SCENE_NAMES = { mix: '바닷가 야영지', live: '현재 날씨', christmas: '눈 오는 크리스마스 밤', spring: '봄', summer: '여름', autumn: '가을', winter: '겨울(눈)', winterClear: '겨울(맑음)', calm: '여름밤', rain: '비 오는 밤', storm: '폭풍우', waves: '해 질 녘 바다', fire: '장작불', wind: '바람 부는 들판', stream: '숲속 시냇물', night: '반딧불 여름밤', white: '백색 소음', pink: '분홍 소음', brown: '갈색 소음' };
