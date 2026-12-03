// "풍경" 테마: 배경 소리에 맞는 움직이는 그림(캔버스). 이미지 파일 없이 그린다.
// 가장 나중에 켠 배경 소리가 풍경을 정하고, 아무것도 안 켰으면 고른 풍경(계절·실시간 서울·크리스마스)을 보여 준다.
import { weather, sunAltitude, sunTimes, moonPhase, describe } from './weather.js';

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
    const sx = w * 0.66, sy = hz - h * 0.035, sr = h * 0.055, sun = sprite('rgba(255,196,140,1)', 128);
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.7;
    g.drawImage(sun, sx - sr * 4, sy - sr * 4, sr * 8, sr * 8);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#ffd9a8';
    g.beginPath(); g.arc(sx, sy, sr, Math.PI, 0); g.fill();
    const sea = g.createLinearGradient(0, hz, 0, this.shore);
    sea.addColorStop(0, '#3a4466'); sea.addColorStop(0.35, '#283656'); sea.addColorStop(1, '#16243c');
    g.fillStyle = sea;
    g.fillRect(0, hz, w, this.shore - hz + 2);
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

// ───────── 시냇물(숲) ─────────
class Stream {
  init(w, h) {
    this.trees = Array.from({ length: 16 }, () => ({ x: R() * w, wdt: rr(10, 34) * (w / 1000), shade: rr(0, 1) }));
    this.trees.sort((a, b) => a.shade - b.shade);
    this.flow = Array.from({ length: 150 }, () => ({ x: R() * w, y: rr(0.64, 1) * h, l: rr(10, 46), v: rr(30, 110), a: rr(0.08, 0.32), ph: R() * TAU }));
    this.rocks = Array.from({ length: 6 }, () => ({ x: R() * w, y: rr(0.7, 0.95) * h, rx: rr(24, 60) * (w / 1000), ry: rr(10, 20) }));
  }
  draw(g, w, h, dt, info) {
    const t = (this.t = (this.t || 0) + dt);
    const lv = info.on ? info.level : 0.5;
    g.fillStyle = vgrad(g, h, [[0, '#0b1c15'], [0.6, '#1c3a2b'], [1, '#1c3a2b']]);
    g.fillRect(0, 0, w, h);
    // 햇살
    for (let i = 0; i < 4; i++) {
      const x0 = w * (0.15 + i * 0.22), a = 0.03 + 0.02 * Math.sin(t * 0.4 + i);
      g.fillStyle = `rgba(220,255,210,${a})`;
      g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0 + w * 0.08, 0); g.lineTo(x0 + w * 0.22, h * 0.65); g.lineTo(x0 + w * 0.1, h * 0.65); g.fill();
    }
    for (const tr of this.trees) {
      const c = 8 + tr.shade * 18 | 0;
      g.fillStyle = `rgb(${c},${c + 14},${c + 8})`;
      g.fillRect(tr.x, 0, tr.wdt, h * 0.66);
    }
    hills(g, w, h, h * 0.64, h * 0.02, 2.2, '#0f2219');
    // 물
    g.fillStyle = vgrad(g, h, [[0, '#1a3a3e'], [0.63, '#1a3a3e'], [1, '#0b1f23']]);
    g.fillRect(0, h * 0.63, w, h * 0.37);
    for (const f of this.flow) {
      f.x += f.v * dt * (0.7 + 0.6 * lv);
      f.ph += dt * 4;
      if (f.x > w + f.l) { f.x = -f.l; f.y = rr(0.64, 1) * h; }
      g.strokeStyle = `rgba(210,240,240,${f.a * (0.6 + 0.4 * Math.sin(f.ph))})`;
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(f.x + f.l, f.y + Math.sin(f.ph) * 1.5); g.stroke();
    }
    for (const r of this.rocks) {
      g.fillStyle = '#0a1412';
      g.beginPath(); g.ellipse(r.x, r.y, r.rx, r.ry, 0, 0, TAU); g.fill();
      g.strokeStyle = `rgba(230,245,245,${0.25 + 0.2 * Math.sin(t * 3 + r.x)})`;
      g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(r.x - 4, r.y + 2, r.rx + 6, r.ry + 4, 0, Math.PI * 0.6, Math.PI * 1.4); g.stroke();
    }
    vignette(g, w, h, 0.5);
  }
}

// ───────── 여름밤(별, 반딧불) ─────────
class Night {
  constructor(flies = true) { this.flies = flies; }
  init(w, h) {
    this.stars = Array.from({ length: 240 }, () => ({ x: R() * w, y: Math.pow(R(), 1.4) * h * 0.65, r: rr(0.4, 1.4), ph: R() * TAU, sp: rr(0.5, 2) }));
    this.ff = Array.from({ length: 28 }, () => ({ x: R() * w, y: rr(0.55, 0.95) * h, vx: rr(-12, 12), vy: rr(-8, 8), ph: R() * TAU }));
    this.glow = sprite('rgba(210,255,120,1)', 48);
    this.moon = sprite('rgba(230,235,255,1)', 128);
  }
  draw(g, w, h, dt, info) {
    const t = (this.t = (this.t || 0) + dt);
    g.fillStyle = vgrad(g, h, [[0, '#03060d'], [0.7, '#0f1b33'], [1, '#18264a']]);
    g.fillRect(0, 0, w, h);
    for (const s of this.stars) {
      s.ph += dt * s.sp;
      g.fillStyle = `rgba(235,240,255,${0.35 + 0.35 * Math.sin(s.ph)})`;
      g.fillRect(s.x, s.y, s.r, s.r);
    }
    const mx = w * 0.78, my = h * 0.2, mr = Math.min(w, h) * 0.045;
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.35;
    g.drawImage(this.moon, mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#e9ecf6';
    g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
    hills(g, w, h, h * 0.74, h * 0.06, 0.7, '#0b1222');
    hills(g, w, h, h * 0.86, h * 0.04, 3.3, '#060a13');
    if (this.flies) {
      g.globalCompositeOperation = 'lighter';
      for (const f of this.ff) {
        f.ph += dt * 1.3;
        f.vx += rr(-20, 20) * dt; f.vy += rr(-20, 20) * dt;
        f.vx *= 0.98; f.vy *= 0.98;
        f.x = (f.x + f.vx * dt + w) % w;
        f.y = Math.min(h * 0.98, Math.max(h * 0.5, f.y + f.vy * dt));
        const a = Math.max(0, Math.sin(f.ph)) ** 3;
        g.globalAlpha = a;
        g.drawImage(this.glow, f.x - 12, f.y - 12, 24, 24);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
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

// ───────── 사계절(배경 소리를 켜지 않았을 때의 기본 풍경) ─────────
/** 정해진 바탕(하늘·언덕·나무)은 init에서 한 번 그리고, 매 프레임엔 떨어지는 것만 그린다 */
class Season {
  constructor(kind) { this.kind = kind; }
  init(w, h) {
    this.w = w; this.h = h;
    const s = Math.min(w, h) / 800;
    const bg = (this.bg = document.createElement('canvas'));
    bg.width = w; bg.height = h;
    const g = bg.getContext('2d');
    const K = this.kind;
    const sky = {
      spring: [[0, '#251f3f'], [0.55, '#6a4d7c'], [0.82, '#d996ab'], [1, '#f0bfc2']],
      autumn: [[0, '#1f1528'], [0.5, '#6d3341'], [0.8, '#c8603f'], [1, '#e9a25a']],
      winter: [[0, '#060b18'], [0.55, '#12213f'], [1, '#2c4168']],
    }[K];
    g.fillStyle = vgrad(g, h, sky);
    g.fillRect(0, 0, w, h);
    if (K === 'winter') {
      for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(225,235,255,${rr(0.15, 0.6).toFixed(2)})`; const r = rr(0.4, 1.3); g.fillRect(R() * w, Math.pow(R(), 1.5) * h * 0.55, r, r); }
      const mx = w * 0.78, my = h * 0.17, mr = Math.min(w, h) * 0.04;
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.35;
      g.drawImage(sprite('rgba(200,215,255,1)', 128), mx - mr * 6, my - mr * 6, mr * 12, mr * 12);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#eef2fb'; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
      hills(g, w, h, h * 0.66, h * 0.06, 0.9, '#7d8eab');
      hills(g, w, h, h * 0.76, h * 0.05, 2.6, '#aebbd1');
      // 전나무(눈 덮임)
      const trees = Array.from({ length: 14 }, () => ({ x: R() * w, hh: rr(0.12, 0.24) * h, b: rr(0.74, 0.86) * h })).sort((a, b) => a.b - b.b);
      for (const tr of trees) this.pine(g, tr.x, tr.b, tr.hh);
      // 불 켜진 오두막
      const cx = w * 0.3, cy = h * 0.82, cw = 110 * s, ch = 60 * s;
      g.fillStyle = '#16131a'; g.fillRect(cx - cw / 2, cy - ch, cw, ch);
      g.fillStyle = '#e9eef8';
      g.beginPath(); g.moveTo(cx - cw * 0.62, cy - ch); g.lineTo(cx, cy - ch - 48 * s); g.lineTo(cx + cw * 0.62, cy - ch); g.closePath(); g.fill();
      g.globalCompositeOperation = 'lighter';
      g.drawImage(sprite('rgba(255,190,100,1)', 64), cx - 60 * s, cy - ch * 0.75 - 40 * s, 120 * s, 100 * s);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#ffcf7d'; g.fillRect(cx - 16 * s, cy - ch * 0.7, 32 * s, 24 * s);
      hills(g, w, h, h * 0.9, h * 0.03, 4.4, '#dfe6f2');
    } else {
      const sun = K === 'autumn';
      const mx = w * (sun ? 0.7 : 0.22), my = h * (sun ? 0.6 : 0.2), mr = Math.min(w, h) * (sun ? 0.06 : 0.035);
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = sun ? 0.7 : 0.3;
      g.drawImage(sprite(sun ? 'rgba(255,170,90,1)' : 'rgba(255,230,240,1)', 128), mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.fillStyle = sun ? '#ffd29a' : '#fbeff3'; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
      hills(g, w, h, h * 0.68, h * 0.05, 1.7, sun ? '#5a2a33' : '#4a3d5e');
      hills(g, w, h, h * 0.8, h * 0.05, 3.9, sun ? '#2e1820' : '#2a2338');
      const cols = K === 'spring' ? ['#f6c1d1', '#ee9fbb', '#fbd9e4', '#e88aa9'] : ['#d9542b', '#e8892f', '#f2b544', '#a8382a'];
      const trees = Array.from({ length: 7 }, (_, i) => ({ x: (i + 0.5 + rr(-0.3, 0.3)) * w / 7, b: rr(0.8, 0.92) * h, hh: rr(0.22, 0.36) * h })).sort((a, b) => a.b - b.b);
      for (const tr of trees) this.tree(g, tr.x, tr.b, tr.hh, cols, s);
      hills(g, w, h, h * 0.93, h * 0.02, 5.2, sun ? '#1c1014' : '#1b1726');
    }
    vignette(g, w, h, 0.45);
    // 떨어지는 것: 겨울 눈, 봄 꽃잎, 가을 낙엽
    const n = K === 'winter' ? 260 : K === 'spring' ? 80 : 55;
    this.bits = Array.from({ length: n }, () => this.spawn(true));
    this.cols = K === 'spring' ? ['#f9c9d6', '#f2a7c0', '#fde3ea'] : ['#d9542b', '#e8892f', '#f2b544', '#b8442c'];
  }
  spawn(any) {
    const { w, h } = this, s = Math.min(w, h) / 800;
    const b = { x: R() * w * 1.2 - w * 0.1, y: any ? R() * h : -20, ph: R() * TAU, rot: R() * TAU };
    if (this.kind === 'winter') Object.assign(b, { r: rr(0.8, 3.2) * s * 1.4, vy: rr(25, 70) * s, sway: rr(8, 26) * s, a: rr(0.45, 0.95) });
    else Object.assign(b, { r: rr(4, 8) * s, vy: rr(30, 65) * s, vx: rr(10, 35) * s, sway: rr(14, 40) * s, vr: rr(-2.5, 2.5), c: Math.floor(R() * 4) });
    return b;
  }
  pine(g, x, base, hh) {
    for (let i = 0; i < 3; i++) {
      const top = base - hh * (0.45 + i * 0.27), wd = hh * (0.36 - i * 0.08);
      g.fillStyle = '#0f1a2a';
      g.beginPath(); g.moveTo(x, top); g.lineTo(x - wd, top + hh * 0.42); g.lineTo(x + wd, top + hh * 0.42); g.closePath(); g.fill();
      g.fillStyle = 'rgba(235,242,252,0.85)';
      g.beginPath(); g.moveTo(x, top); g.lineTo(x - wd * 0.45, top + hh * 0.17); g.lineTo(x + wd * 0.45, top + hh * 0.17); g.closePath(); g.fill();
    }
    g.fillStyle = '#0c1420'; g.fillRect(x - hh * 0.03, base - hh * 0.05, hh * 0.06, hh * 0.08);
  }
  tree(g, x, base, hh, cols, s) {
    g.strokeStyle = '#1a1015'; g.lineWidth = hh * 0.045; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, base); g.quadraticCurveTo(x - hh * 0.05, base - hh * 0.5, x + hh * 0.04, base - hh * 0.72); g.stroke();
    g.lineWidth = hh * 0.02;
    for (const [dx, dy] of [[-0.25, -0.6], [0.22, -0.66], [-0.12, -0.85], [0.15, -0.88]]) {
      g.beginPath(); g.moveTo(x, base - hh * 0.55); g.lineTo(x + dx * hh, base + dy * hh); g.stroke();
    }
    for (let i = 0; i < 70; i++) {
      const a = R() * TAU, d = Math.sqrt(R());
      const px = x + Math.cos(a) * d * hh * 0.42, py = base - hh * 0.78 + Math.sin(a) * d * hh * 0.26;
      g.fillStyle = cols[Math.floor(R() * cols.length)];
      g.globalAlpha = rr(0.55, 0.95);
      g.beginPath(); g.arc(px, py, rr(6, 15) * s * (hh / (0.3 * this.h)), 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
  }
  draw(g, w, h, dt) {
    g.drawImage(this.bg, 0, 0);
    const winter = this.kind === 'winter';
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i];
      b.ph += dt * (winter ? 0.9 : 1.6);
      b.y += b.vy * dt;
      b.x += (winter ? 0 : b.vx * dt) + Math.cos(b.ph) * b.sway * dt;
      if (b.y > h + 20 || b.x > w + 40) { this.bits[i] = this.spawn(false); continue; }
      if (winter) {
        g.fillStyle = `rgba(245,248,255,${b.a.toFixed(2)})`;
        g.beginPath(); g.arc(b.x, b.y, b.r, 0, TAU); g.fill();
      } else {
        b.rot += b.vr * dt;
        g.save();
        g.translate(b.x, b.y); g.rotate(b.rot);
        g.scale(1, 0.45 + 0.4 * Math.abs(Math.sin(b.ph)));
        g.fillStyle = this.cols[b.c % this.cols.length];
        g.beginPath();
        if (this.kind === 'spring') g.ellipse(0, 0, b.r, b.r * 0.62, 0, 0, TAU);
        else { g.moveTo(0, -b.r); g.lineTo(b.r * 0.7, 0); g.lineTo(0, b.r); g.lineTo(-b.r * 0.7, 0); g.closePath(); }
        g.fill();
        g.restore();
      }
    }
  }
}

// ───────── 색 섞기 ─────────
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mixa = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (a, al = 1) => `rgba(${Math.round(a[0])},${Math.round(a[1])},${Math.round(a[2])},${al})`;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
/** 늘 같은 모양이 나오게 씨앗 있는 난수(창이 바뀌어도 도시 모양이 그대로) */
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

// ───────── 실시간 서울(지금 시각·날씨를 따르는 하늘과 도시) ─────────
// 해 고도로 하늘색을 정하고(밤 → 여명 → 노을 → 낮), 구름 양·비·눈·안개·뇌우를 서울의 지금 날씨에서 가져온다.
// 바탕(하늘·해·달·산·남산 타워·아파트·불 켜진 창)은 해 고도가 0.5도 바뀌거나 날씨가 바뀔 때만 다시 그린다.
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

class Live {
  init(w, h) {
    this.w = w; this.h = h;
    this.bg = document.createElement('canvas');
    this.bg.width = w; this.bg.height = h;
    this.key = '';
    this.t = 0;
    const r = seeded(20261203), s = Math.min(w, h) / 800;
    this.s = s;
    // 산(북한산처럼 바위 봉우리), 남산과 타워, 뒤쪽 건물, 앞쪽 아파트
    this.ridge = [];
    for (let x = 0; x <= w + 8; x += 8) {
      const t = x / w;
      const peak = Math.max(0, 1 - Math.abs(t - 0.2) / 0.16) ** 1.6 * 0.09 + Math.max(0, 1 - Math.abs(t - 0.33) / 0.09) ** 2 * 0.05;
      this.ridge.push([x, h * (0.66 - peak - 0.025 * Math.sin(t * 9 + 1.3) - 0.012 * Math.sin(t * 31))]);
    }
    this.tower = { x: w * 0.7, hill: h * 0.615 };
    const mk = (n, base, hmin, hmax, wmin, wmax, apt) => {
      const out = [];
      let x = -r() * 30 * s;
      while (x < w) {
        const bw = (wmin + r() * (wmax - wmin)) * Math.max(w, 600) / 1000, bh = h * (hmin + r() * (hmax - hmin));
        out.push({ x, w: bw, h: bh, base, apt, wins: [] });
        x += bw + r() * 6 * s;
      }
      for (const b of out) {
        const cw = (b.apt ? 7 : 5) * s + 1, ch = (b.apt ? 8 : 6) * s + 1;
        const cols = Math.max(1, Math.floor((b.w - 4 * s) / (cw * 1.7))), rows = Math.max(1, Math.floor((b.h - 8 * s) / (ch * 1.8)));
        const gx = (b.w - cols * cw) / (cols + 1), gy = (b.h - 6 * s - rows * ch) / (rows + 1);
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
          b.wins.push({ x: b.x + gx + i * (cw + gx), y: base - b.h + 6 * s + gy + j * (ch + gy), w: cw, h: ch, u: r(), cool: r() < 0.22 });
        }
      }
      return out;
    };
    this.back = mk(0, h * 0.8, 0.05, 0.13, 22, 60, false);
    this.front = mk(0, h * 0.875, 0.1, 0.21, 30, 70, true);
    this.beacons = [...this.front].sort((a, b) => b.h - a.h).slice(0, 4).map((b) => ({ x: b.x + b.w / 2, y: b.base - b.h - 2 * s, ph: r() * TAU }));
    this.beacons.push({ x: this.tower.x, y: h * 0.415, ph: 0 });
    this.stars = Array.from({ length: 70 }, () => ({ x: r() * w, y: Math.pow(r(), 1.4) * h * 0.5, a: 0.2 + r() * 0.6, r: 0.5 + r() * 1.1 }));
    this.clouds = Array.from({ length: 16 }, (_, i) => ({ x: r() * w * 1.4 - w * 0.2, y: h * (0.05 + r() * 0.4), sc: 0.6 + r() * 0.9, v: 4 + r() * 8, k: i, seed: r() * 1000 }));
    this.puffs = null;
    this.falls = [];
    this.flash = 0; this.nextBolt = 4; this.bolt = null;
  }

  state(now) {
    const wx = weather();
    const d = describe(wx?.code);
    const alt = sunAltitude(now);
    const st = sunTimes(now);
    const frac = st.to > st.from ? clamp01((now - st.from) / (st.to - st.from)) : 0.5;
    const hr = now.getHours();
    return {
      alt, frac, dayArc: st.day, wx, kind: d.kind, amount: d.amount,
      cloud: clamp01((wx?.cloud ?? 15) / 100), wind: wx?.wind ?? 5,
      light: clamp01((alt + 6) / 12), lateNight: hr >= 1 && hr < 5,
    };
  }

  paint(S) {
    const { w, h, s } = this, g = this.bg.getContext('2d');
    let [top, mid, bot] = skyAt(S.alt);
    // 구름·비가 많을수록 회색으로(밤에는 도시 불빛이 구름에 비쳐 붉은 기)
    const wet = S.kind === 'rain' || S.kind === 'snow' || S.kind === 'storm';
    const over = clamp01(Math.pow(S.cloud, 1.5) * 0.85 + (wet ? 0.25 : 0) + (S.kind === 'fog' ? 0.35 : 0));
    const gTop = mixa(hex('#10131a'), hex('#7b8592'), S.light), gBot = mixa(hex('#3a2f2e'), hex('#aeb5be'), S.light);
    top = mixa(top, gTop, over); mid = mixa(mid, mixa(gTop, gBot, 0.5), over); bot = mixa(bot, gBot, over);
    g.fillStyle = vgrad(g, h, [[0, css(top)], [0.45, css(mid)], [0.78, css(bot)], [1, css(bot)]]);
    g.fillRect(0, 0, w, h);
    // 별(맑은 밤에만, 도시라 몇 개 안 보임)
    const starA = clamp01((-S.alt - 8) / 8) * (1 - over);
    if (starA > 0.02) for (const st of this.stars) { g.fillStyle = `rgba(230,236,255,${(st.a * starA).toFixed(3)})`; g.fillRect(st.x, st.y, st.r, st.r); }
    // 해 또는 달: 왼쪽(동)에서 오른쪽(서)으로 활 모양
    const horizon = h * 0.66, arcTop = h * 0.1;
    const px = w * (0.08 + 0.84 * S.frac), py = horizon - (horizon - arcTop) * Math.sin(Math.PI * S.frac) * 0.95;
    if (S.dayArc) {
      const sr = Math.min(w, h) * 0.035, a = 1 - over * 0.92;
      const warm = clamp01(1 - S.alt / 12);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.55 * a;
      g.drawImage(sprite(css(mixa(hex('#fff3c8'), hex('#ff9a55'), warm)), 128), px - sr * 7, py - sr * 7, sr * 14, sr * 14);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.fillStyle = css(mixa(hex('#fffaf0'), hex('#ffc98a'), warm), a);
      g.beginPath(); g.arc(px, py, sr, 0, TAU); g.fill();
    } else {
      const mr = Math.min(w, h) * 0.03, a = 1 - over * 0.85;
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.3 * a;
      g.drawImage(sprite('rgba(200,215,255,1)', 128), px - mr * 6, py - mr * 6, mr * 12, mr * 12);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      drawMoon(g, px, py, mr, moonPhase(), a);
    }
    // 땅 위 색: 낮이면 푸른 회색, 밤이면 거의 검정
    const L = S.light;
    const c = (day, night) => css(mixa(hex(night), hex(day), L));
    // 산
    g.fillStyle = c('#6f7f95', '#0c111f');
    g.beginPath(); g.moveTo(0, h); for (const [x, y] of this.ridge) g.lineTo(x, y); g.lineTo(w, h); g.fill();
    // 남산과 타워
    const T = this.tower;
    g.fillStyle = c('#55667c', '#0a0e1a');
    g.beginPath(); g.moveTo(T.x - w * 0.2, h * 0.8);
    g.bezierCurveTo(T.x - w * 0.09, h * 0.66, T.x - w * 0.04, T.hill, T.x, T.hill);
    g.bezierCurveTo(T.x + w * 0.04, T.hill, T.x + w * 0.09, h * 0.66, T.x + w * 0.2, h * 0.8); g.fill();
    const tw = Math.max(2, 4 * s);
    g.fillStyle = c('#4a586b', '#080b14');
    g.fillRect(T.x - tw / 2, h * 0.5, tw, T.hill - h * 0.5 + 2);
    g.fillRect(T.x - tw * 0.18, h * 0.415, tw * 0.36, h * 0.09);
    g.beginPath(); g.moveTo(T.x - tw * 2.2, h * 0.51); g.lineTo(T.x + tw * 2.2, h * 0.51); g.lineTo(T.x + tw * 1.5, h * 0.495);
    g.lineTo(T.x - tw * 1.5, h * 0.495); g.closePath(); g.fill();
    g.fillRect(T.x - tw * 1.7, h * 0.475, tw * 3.4, h * 0.022);
    if (L < 0.6) { // 밤에는 전망대 불
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = (1 - L / 0.6) * 0.9;
      g.drawImage(sprite('rgba(150,190,255,1)', 64), T.x - tw * 6, h * 0.486 - tw * 4, tw * 12, tw * 8);
      g.fillStyle = 'rgba(220,235,255,0.9)'; g.fillRect(T.x - tw * 1.5, h * 0.481, tw * 3, h * 0.01);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    // 건물: 뒤쪽 → 앞쪽, 밤이면 창에 불
    const dark = 1 - L;
    const p = dark * (S.lateNight ? 0.22 : 0.55);
    const layer = (list, col) => {
      g.fillStyle = col;
      for (const b of list) g.fillRect(b.x, b.base - b.h, b.w, b.h + 2);
      {
        for (const b of list) for (const wn of b.wins) {
          if (wn.u > p) { // 꺼진 창: 낮에는 유리가 조금 비친다
            if (L > 0.2) { g.fillStyle = `rgba(205,220,240,${(0.09 * L).toFixed(3)})`; g.fillRect(wn.x, wn.y, wn.w, wn.h); }
            continue;
          }
          g.fillStyle = wn.cool ? `rgba(200,222,255,${(0.75 * dark).toFixed(3)})` : `rgba(255,${200 + Math.round(wn.u * 60)},140,${(0.85 * dark).toFixed(3)})`;
          g.fillRect(wn.x, wn.y, wn.w, wn.h);
        }
      }
    };
    layer(this.back, c('#4b596c', '#070a13'));
    layer(this.front, c('#36414f', '#05070e'));
    g.fillStyle = c('#262d37', '#030409');
    g.fillRect(0, h * 0.873, w, h);
    // 안개
    if (S.kind === 'fog') { g.fillStyle = vgrad(g, h, [[0, 'rgba(190,196,205,0.15)'], [0.55, 'rgba(190,196,205,0.55)'], [1, 'rgba(160,166,175,0.6)']]); g.fillRect(0, 0, w, h); }
    vignette(g, w, h, 0.4);
    // 구름(이 빛에 맞는 색으로 미리 그려 둔다): 부드러운 덩이 여럿을 길게 겹친다. 가장자리가 잘리지 않게 여백을 둔다
    const cc = mixa(mixa(hex('#3b3a44'), hex('#f2f4f8'), L), hex('#f2b08e'), clamp01(1 - Math.abs(S.alt) / 7) * 0.6);
    const puff = document.createElement('canvas');
    puff.width = puff.height = 128;
    const pg = puff.getContext('2d'), rg = pg.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, css(cc, 0.9)); rg.addColorStop(0.45, css(cc, 0.55)); rg.addColorStop(1, css(cc, 0));
    pg.fillStyle = rg; pg.fillRect(0, 0, 128, 128);
    this.puffs = this.clouds.map((cl) => {
      const r = seeded(Math.floor(cl.seed) + 1), cw = 380 * s * cl.sc, chh = 100 * s * cl.sc, pad = chh * 0.7;
      const cv = document.createElement('canvas');
      cv.width = Math.max(4, Math.ceil(cw + pad * 2)); cv.height = Math.max(4, Math.ceil(chh + pad * 2));
      const cg = cv.getContext('2d');
      cg.globalAlpha = 0.2;
      for (let i = 0; i < 28; i++) {
        const u = r(), bulge = Math.sin(Math.PI * u);
        const rad = chh * (0.22 + 0.33 * r()) * (0.55 + 0.45 * bulge);
        const x = pad + cw * (0.06 + 0.88 * u), y = pad + chh * (0.62 - 0.3 * bulge * r());
        cg.drawImage(puff, x - rad, y - rad, rad * 2, rad * 2);
      }
      return cv;
    });
    this.S = S;
  }

  draw(g, w, h, dt) {
    const now = new Date();
    this.t += dt;
    if (!this.S || this.t - (this.lastState || -9) > 1) { this.lastState = this.t; this.cur = this.state(now); }
    const S = this.cur;
    const key = `${Math.round(S.alt * 2)}|${Math.round(S.frac * 300)}|${S.kind}|${Math.round(S.cloud * 10)}|${S.lateNight}`;
    if (key !== this.key) { this.key = key; this.paint(S); }
    g.drawImage(this.bg, 0, 0);
    // 구름: 구름 양만큼, 바람 따라 천천히
    const n = Math.round(S.cloud * this.clouds.length * (S.kind === 'clear' ? 0.7 : 1));
    const wind = 0.6 + S.wind / 15;
    for (let i = 0; i < n; i++) {
      const cl = this.clouds[i], cv = this.puffs[i];
      cl.x += cl.v * wind * dt * this.s;
      if (cl.x > w + 20) cl.x = -cv.width - 20;
      g.globalAlpha = 0.85;
      g.drawImage(cv, cl.x, cl.y);
    }
    g.globalAlpha = 1;
    // 비·눈
    const wet = S.kind === 'rain' || S.kind === 'storm' ? 'rain' : S.kind === 'snow' ? 'snow' : '';
    const want = wet ? Math.round((wet === 'rain' ? 420 : 300) * S.amount) : 0;
    if (this.fallKind !== wet) { this.fallKind = wet; this.falls = []; } // 비 ↔ 눈이 바뀌면 새로
    while (this.falls.length < want) this.falls.push(this.spawn(wet, true));
    if (this.falls.length > want) this.falls.length = want;
    const slant = Math.min(0.45, S.wind / 45);
    if (wet === 'rain') {
      g.lineWidth = 1;
      g.strokeStyle = `rgba(190,205,225,${0.18 + 0.3 * S.light})`;
      g.beginPath();
      for (const f of this.falls) {
        f.y += f.v * dt; f.x -= f.v * dt * slant;
        if (f.y > h) Object.assign(f, this.spawn('rain', false));
        g.moveTo(f.x, f.y); g.lineTo(f.x + f.l * slant, f.y - f.l);
      }
      g.stroke();
    } else if (wet === 'snow') {
      g.fillStyle = 'rgba(245,248,255,0.85)';
      for (const f of this.falls) {
        f.ph += dt; f.y += f.v * dt; f.x += Math.cos(f.ph) * f.sway * dt - f.v * dt * slant * 0.6;
        if (f.y > h + 10) Object.assign(f, this.spawn('snow', false));
        g.beginPath(); g.arc(f.x, f.y, f.r, 0, TAU); g.fill();
      }
    }
    // 뇌우면 이따금 번개
    if (S.kind === 'storm') {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) { this.flash = 1; this.nextBolt = rr(6, 18); this.bolt = R() < 0.6 ? Rain.prototype.makeBolt(w, h) : null; }
    }
    if (this.flash > 0.02) {
      g.fillStyle = `rgba(210,220,255,${Math.min(0.5, this.flash * 0.45)})`;
      g.fillRect(0, 0, w, h);
      if (this.bolt && this.flash > 0.4) {
        g.strokeStyle = `rgba(240,244,255,${this.flash})`; g.lineWidth = 2;
        g.beginPath(); this.bolt.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      }
      this.flash *= Math.exp(-dt / 0.12);
    }
    // 높은 건물 꼭대기 항공 장애등(밤)
    if (S.light < 0.5) {
      g.globalCompositeOperation = 'lighter';
      for (const b of this.beacons) {
        const a = Math.max(0, Math.sin(this.t * 2.1 + b.ph)) ** 6 * (1 - S.light * 2);
        if (a < 0.02) continue;
        g.globalAlpha = a;
        g.drawImage(sprite('rgba(255,60,50,1)', 32), b.x - 7 * this.s, b.y - 7 * this.s, 14 * this.s, 14 * this.s);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
  }

  spawn(kind, any) {
    const { w, h, s } = this;
    if (kind === 'rain') return { x: R() * w * 1.3, y: any ? R() * h : -30, v: rr(700, 1100) * s * 1.2, l: rr(10, 24) * s * 1.2 };
    return { x: R() * w * 1.2, y: any ? R() * h : -10, v: rr(25, 70) * s, r: rr(0.8, 2.8) * s * 1.3, sway: rr(8, 24) * s, ph: R() * TAU };
  }
}

/** 달: phase 0 = 삭, 0.5 = 보름. 차오를 때는 오른쪽이 밝다(북반구) */
function drawMoon(g, x, y, r, phase, a = 1) {
  g.save();
  g.translate(x, y);
  g.fillStyle = `rgba(40,48,66,${0.55 * a})`;
  g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  if (phase > 0.5) g.scale(-1, 1);
  const k = Math.cos(phase * TAU);
  g.fillStyle = `rgba(240,243,250,${a})`;
  g.beginPath();
  g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  g.ellipse(0, 0, Math.max(0.01, r * Math.abs(k)), r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
  g.fill();
  g.restore();
}

// ───────── 크리스마스(눈 오는 밤, 불 켜진 집과 장식한 트리) ─────────
class Christmas {
  init(w, h) {
    this.w = w; this.h = h; this.t = 0;
    const s = (this.s = Math.min(w, h) / 800);
    const r = seeded(1225);
    const bg = (this.bg = document.createElement('canvas'));
    bg.width = w; bg.height = h;
    const g = bg.getContext('2d');
    g.fillStyle = vgrad(g, h, [[0, '#040918'], [0.5, '#0d1a3a'], [1, '#22335a']]);
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(225,235,255,${(0.15 + r() * 0.5).toFixed(2)})`; const q = 0.4 + r() * 1.2; g.fillRect(r() * w, Math.pow(r(), 1.5) * h * 0.55, q, q); }
    hills(g, w, h, h * 0.7, h * 0.05, 1.3, '#4c5c7d');
    // 먼 마을 불빛
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const x = r() * w, y = h * (0.69 + r() * 0.05);
      g.globalAlpha = 0.5 + r() * 0.4;
      g.drawImage(sprite('rgba(255,190,110,1)', 32), x - 5 * s, y - 5 * s, 10 * s, 10 * s);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    hills(g, w, h, h * 0.79, h * 0.04, 2.7, '#8d9dbd');
    // 집(왼쪽)
    const hx = w * 0.26, hb = h * 0.86, hw = 230 * s, hh = 120 * s;
    this.chimney = { x: hx + hw * 0.22, y: hb - hh - 92 * s };
    g.fillStyle = '#3a2a2e'; g.fillRect(this.chimney.x - 11 * s, this.chimney.y, 22 * s, 60 * s);
    g.fillStyle = '#2c2129'; g.fillRect(hx - hw / 2, hb - hh, hw, hh);
    g.fillStyle = '#e9eef8';
    g.beginPath(); g.moveTo(hx - hw * 0.62, hb - hh + 4 * s); g.lineTo(hx, hb - hh - 86 * s); g.lineTo(hx + hw * 0.62, hb - hh + 4 * s); g.closePath(); g.fill();
    g.fillStyle = '#cfd8ea'; g.fillRect(hx - hw * 0.62, hb - hh, hw * 1.24, 7 * s);
    const win = (x, y, ww, wh) => {
      g.globalCompositeOperation = 'lighter';
      g.drawImage(sprite('rgba(255,170,80,1)', 64), x - ww * 1.2, y - wh * 1.1, ww * 3.4, wh * 3.2);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#ffcd7a'; g.fillRect(x, y, ww, wh);
      g.fillStyle = '#5a3a2a'; g.fillRect(x + ww / 2 - 1.5 * s, y, 3 * s, wh); g.fillRect(x, y + wh / 2 - 1.5 * s, ww, 3 * s);
    };
    win(hx - hw * 0.4, hb - hh * 0.72, 40 * s, 36 * s);
    win(hx + hw * 0.16, hb - hh * 0.72, 40 * s, 36 * s);
    // 문과 화환
    g.fillStyle = '#5b2a26'; g.fillRect(hx - 18 * s, hb - 66 * s, 36 * s, 66 * s);
    g.strokeStyle = '#1f5a34'; g.lineWidth = 6 * s; g.beginPath(); g.arc(hx, hb - 44 * s, 11 * s, 0, TAU); g.stroke();
    g.fillStyle = '#c8302c'; g.beginPath(); g.arc(hx, hb - 34 * s, 3.5 * s, 0, TAU); g.fill();
    // 처마 전구 자리
    this.lights = [];
    const COLS = ['#ff5a4f', '#ffd45a', '#56d27a', '#5aa8ff', '#fff1d0'];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, x = hx - hw * 0.6 + hw * 1.2 * t, y = hb - hh + 10 * s + Math.sin(t * Math.PI * 4) ** 2 * 6 * s;
      this.lights.push({ x, y, c: COLS[i % COLS.length], ph: r() * TAU, sp: 1 + r() * 2, size: 9 * s });
    }
    // 트리(오른쪽)
    const tx = w * 0.68, tb = h * 0.87, th = Math.min(h * 0.52, w * 0.75);
    g.fillStyle = '#3b2518'; g.fillRect(tx - th * 0.035, tb - th * 0.08, th * 0.07, th * 0.09);
    const tiers = 4;
    for (let i = 0; i < tiers; i++) {
      const base = tb - th * (0.07 + i * 0.19), top = base - th * 0.36, half = th * (0.33 - i * 0.065);
      const gr = g.createLinearGradient(tx - half, 0, tx + half, 0);
      gr.addColorStop(0, '#0c3220'); gr.addColorStop(0.55, '#195a36'); gr.addColorStop(1, '#0b2b1c');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(tx, top); g.lineTo(tx - half, base); g.lineTo(tx + half, base); g.closePath(); g.fill();
      // 가지 끝 눈
      g.fillStyle = 'rgba(236,242,252,0.92)';
      for (let k = 0; k < 9; k++) { const x = tx - half + (k + 0.5) * (half * 2 / 9); g.beginPath(); g.arc(x, base - 2 * s, half * 0.07, Math.PI, 0); g.fill(); }
      // 전구 줄(늘어진 곡선)
      const yy = base - th * 0.12, hw2 = half * 0.78;
      for (let k = 0; k <= 12; k++) {
        const t = k / 12, x = tx - hw2 + hw2 * 2 * t, y = yy + Math.sin(t * Math.PI) * th * 0.035 - (t - 0.5) * th * 0.04;
        this.lights.push({ x, y, c: COLS[(k + i) % COLS.length], ph: r() * TAU, sp: 0.7 + r() * 1.8, size: 10 * s });
      }
      // 방울 장식
      for (let k = 0; k < 4; k++) {
        const t = 0.15 + r() * 0.7, by = base - th * (0.03 + r() * 0.2), maxHalf = half * (base - by) / (base - top);
        const bx = tx + (t - 0.5) * 2 * maxHalf * 0.8, br = 6 * s;
        g.fillStyle = ['#c8302c', '#e2b23a', '#c9ced8', '#3b6fd0'][k];
        g.beginPath(); g.arc(bx, by, br, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(bx - br * 0.35, by - br * 0.35, br * 0.3, 0, TAU); g.fill();
      }
    }
    this.star = { x: tx, y: tb - th * (0.07 + 3 * 0.19) - th * 0.36 - 4 * s, r: 18 * s };
    g.fillStyle = '#ffd76a';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? this.star.r * 0.45 : this.star.r;
      g.lineTo(this.star.x + Math.cos(a) * rad, this.star.y + Math.sin(a) * rad);
    }
    g.closePath(); g.fill();
    // 선물 상자
    const gifts = [[-0.2, 42, 30, '#b8312b', '#f1d27a'], [0.16, 34, 40, '#2f6d4a', '#f4f4f4'], [0.02, 28, 24, '#3a5fb0', '#e6c15a']];
    for (const [dx, gw, gh, col, rib] of gifts) {
      const x = tx + dx * th - gw * s / 2, y = tb - gh * s;
      g.fillStyle = col; g.fillRect(x, y, gw * s, gh * s);
      g.fillStyle = rib; g.fillRect(x + gw * s / 2 - 2.5 * s, y, 5 * s, gh * s); g.fillRect(x, y + gh * s * 0.4, gw * s, 4 * s);
    }
    // 눈 덮인 땅
    hills(g, w, h, h * 0.88, h * 0.015, 4.1, '#dfe6f3');
    g.fillStyle = vgrad(g, h, [[0.85, 'rgba(120,140,190,0)'], [1, 'rgba(60,75,120,0.55)']]);
    g.fillRect(0, h * 0.85, w, h * 0.15);
    vignette(g, w, h, 0.42);
    this.glows = Object.fromEntries(COLS.map((c) => [c, sprite(c, 32)]));
    this.starGlow = sprite('rgba(255,220,130,1)', 128);
    this.smoke = Array.from({ length: 14 }, (_, i) => ({ t: i / 14 * 7, dx: r() * 2 - 1 }));
    this.smokeSpr = sprite('rgba(170,180,200,1)', 64);
    this.flakes = Array.from({ length: 220 }, () => this.flake(true));
  }

  flake(any) {
    const { w, h, s } = this;
    return { x: R() * w * 1.2 - w * 0.1, y: any ? R() * h : -10, r: rr(0.8, 3) * s * 1.4, vy: rr(22, 60) * s, sway: rr(8, 24) * s, ph: R() * TAU, a: rr(0.5, 0.95) };
  }

  draw(g, w, h, dt) {
    this.t += dt;
    const s = this.s;
    g.drawImage(this.bg, 0, 0);
    // 굴뚝 연기
    for (const p of this.smoke) {
      p.t += dt;
      if (p.t > 7) { p.t -= 7; p.dx = R() * 2 - 1; }
      const k = p.t / 7, size = (14 + 50 * k) * s;
      g.globalAlpha = 0.22 * (1 - k) * Math.min(1, p.t * 2);
      g.drawImage(this.smokeSpr, this.chimney.x + (p.dx * 6 + 30 * k * k) * s - size / 2, this.chimney.y - 90 * k * s - size / 2, size, size);
    }
    g.globalAlpha = 1;
    // 별과 전구
    g.globalCompositeOperation = 'lighter';
    const sg = this.star.r * (3.2 + 0.4 * Math.sin(this.t * 1.3));
    g.globalAlpha = 0.6; g.drawImage(this.starGlow, this.star.x - sg, this.star.y - sg, sg * 2, sg * 2);
    for (const L of this.lights) {
      const a = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.t * L.sp + L.ph)) ** 2;
      g.globalAlpha = a;
      g.drawImage(this.glows[L.c], L.x - L.size, L.y - L.size, L.size * 2, L.size * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    for (const L of this.lights) { g.fillStyle = L.c; g.fillRect(L.x - 1.6 * s, L.y - 1.6 * s, 3.2 * s, 3.2 * s); }
    // 눈
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      f.ph += dt * 0.9; f.y += f.vy * dt; f.x += Math.cos(f.ph) * f.sway * dt;
      if (f.y > h + 10) { this.flakes[i] = this.flake(false); continue; }
      g.fillStyle = `rgba(245,248,255,${f.a.toFixed(2)})`;
      g.beginPath(); g.arc(f.x, f.y, f.r, 0, TAU); g.fill();
    }
  }
}

const MAKERS = {
  rain: () => new Rain(false), storm: () => new Rain(true), waves: () => new Waves(), fire: () => new Fire(),
  wind: () => new Wind(), stream: () => new Stream(), night: () => new Night(true), calm: () => new Night(false),
  spring: () => new Season('spring'), summer: () => new Night(true), autumn: () => new Season('autumn'), winter: () => new Season('winter'),
  white: () => new Noise('white'), pink: () => new Noise('pink'), brown: () => new Noise('brown'),
  live: () => new Live(), christmas: () => new Christmas(),
};
const NOISES = new Set(['white', 'pink', 'brown']);

/** 무대(stages.js의 다른 테마와 같은 모양) */
export class SceneStage {
  constructor(root, cb) {
    this.cb = cb;
    this.root = root;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'scene-canvas';
    this.shade = document.createElement('div');
    this.shade.className = 'scene-shade';
    // 실시간 서울: 시계와 날씨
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
    this.canvas.addEventListener('click', () => this.cb.onToggle());
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(root);
    this.resize();
  }
  resize() {
    const cw = this.root.clientWidth, ch = this.root.clientHeight;
    // 화소 수 상한(약 240만): 큰 화면·고배율에서도 매 프레임 그리는 양을 묶어 둔다
    const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(2.4e6 / Math.max(1, cw * ch)));
    const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
    if (w === this.canvas.width && h === this.canvas.height) return;
    this.canvas.width = this.off.width = w;
    this.canvas.height = this.off.height = h;
    this.scenes.clear();
  }
  scene(id) {
    if (!this.scenes.has(id)) {
      const s = (MAKERS[id] || MAKERS.calm)();
      s.init(this.canvas.width, this.canvas.height);
      this.scenes.set(id, s);
    }
    return this.scenes.get(id);
  }
  setOptions(o) {
    this.view = o?.view || 'auto';
    this.noiseColor = o?.noiseColor !== false;
  }
  setTrack() {}
  /** 아무 배경 소리도 안 켰을 때의 풍경: 계절(자동이면 날짜로), 실시간 서울, 크리스마스 */
  base() { return this.view === 'auto' ? seasonOf('auto') : this.view; }
  /** 지금 보여 줄 풍경: 가장 나중에 켠 배경 소리. 소음 색을 끄면 소음은 건너뛴다 */
  want(a) {
    let p = a?.primary || null;
    if (p && !this.noiseColor && NOISES.has(p)) p = [...(a.active?.() || [])].reverse().find((id) => !NOISES.has(id)) || null;
    return p || this.base();
  }
  sceneName(a) {
    const id = this.want(a);
    if (id === 'live') { const w = weather(), d = describe(w?.code); return w ? `지금 서울 · ${d.name}` : '지금 서울'; }
    return SCENE_NAMES[id] || '';
  }
  updateHud(now) {
    const on = this.cur === 'live';
    if (this.hud.hidden === on) this.hud.hidden = !on;
    if (!on || now - this.hudAt < 1000) return;
    this.hudAt = now;
    const d = new Date(), w = weather(), st = sunTimes(d);
    const p2 = (x) => String(x).padStart(2, '0'), hm = (t) => { const x = new Date(t); return `${p2(x.getHours())}:${p2(x.getMinutes())}`; };
    const [dateEl, timeEl, wxEl] = this.hud.children;
    dateEl.textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일`;
    timeEl.textContent = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const parts = ['서울'];
    if (w) { parts.push(describe(w.code).name); if (Number.isFinite(w.temp)) parts.push(`${Math.round(w.temp)}°`); }
    if (st.rise && st.set) parts.push(`해 뜸 ${hm(st.rise)} · 해 짐 ${hm(st.set)}`);
    wxEl.textContent = parts.join('  ·  ');
  }
  frame(dt, st) {
    const a = st.ambient;
    const want = this.want(a);
    if (want !== this.cur) { this.prev = this.cur; this.cur = want; this.mix = this.prev ? 0 : 1; }
    this.updateHud(performance.now());
    const w = this.canvas.width, h = this.canvas.height;
    const step = st.reduceMotion ? 0 : dt;
    const info = (id) => ({ on: !!a?.isOn(id), level: a?.level(id) || 0, timeline: a?.timeline(id) });
    this.scene(this.cur).draw(this.g, w, h, step, info(this.cur));
    if (this.mix < 1 && this.prev) {
      this.mix = Math.min(1, this.mix + dt / 1.2);
      const og = this.off.getContext('2d');
      this.scene(this.prev).draw(og, w, h, step, info(this.prev));
      this.g.globalAlpha = 1 - this.mix;
      this.g.drawImage(this.off, 0, 0);
      this.g.globalAlpha = 1;
      if (this.mix >= 1) this.prev = null;
    }
  }
  destroy() { this.ro.disconnect(); this.canvas.remove(); this.shade.remove(); this.hud.remove(); }
}

/** 'auto'면 날짜로: 3~5월 봄, 6~8월 여름, 9~11월 가을, 12~2월 겨울 */
export function seasonOf(setting = 'auto', d = new Date()) {
  if (setting && setting !== 'auto') return setting;
  const m = d.getMonth() + 1;
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
}
export const SEASON_NAMES = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
export const SCENE_NAMES = { live: '지금 서울', christmas: '눈 오는 크리스마스 밤', spring: '벚꽃 지는 봄 저녁', summer: '여름밤', autumn: '낙엽 지는 가을 저녁', winter: '눈 내리는 겨울밤', calm: '여름밤', rain: '비 오는 밤', storm: '폭풍우', waves: '해 질 녘 바다', fire: '장작불', wind: '바람 부는 들판', stream: '숲속 시냇물', night: '반딧불 여름밤', white: '백색 소음', pink: '분홍 소음', brown: '갈색 소음' };
