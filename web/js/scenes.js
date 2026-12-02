// "풍경" 테마: 배경 소리에 맞는 움직이는 그림(캔버스). 이미지 파일 없이 그린다.
// 가장 나중에 켠 배경 소리가 풍경을 정하고, 아무것도 안 켰으면 여름밤 하늘을 보여 준다.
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
        let x = pos - (e - 0.45);
        if (x < -duration / 2) x += duration;
        if (x >= 0 && x < 1.2) {
          flash = Math.max(flash, (x < 0.06 ? 1 : Math.exp(-(x - 0.06) / 0.12)) + (x > 0.22 && x < 0.3 ? 0.7 : 0));
          if (this.lastEvent !== i) { this.lastEvent = i; this.bolt = this.makeBolt(w, h); }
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

const MAKERS = {
  rain: () => new Rain(false), storm: () => new Rain(true), waves: () => new Waves(), fire: () => new Fire(),
  wind: () => new Wind(), stream: () => new Stream(), night: () => new Night(true), calm: () => new Night(false),
  spring: () => new Season('spring'), summer: () => new Night(true), autumn: () => new Season('autumn'), winter: () => new Season('winter'),
  white: () => new Noise('white'), pink: () => new Noise('pink'), brown: () => new Noise('brown'),
};

/** 무대(stages.js의 다른 테마와 같은 모양) */
export class SceneStage {
  constructor(root, cb) {
    this.cb = cb;
    this.root = root;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'scene-canvas';
    this.shade = document.createElement('div');
    this.shade.className = 'scene-shade';
    root.append(this.canvas, this.shade);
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
  setOptions(o) { this.season = seasonOf(o?.season); }
  setTrack() {}
  frame(dt, st) {
    const a = st.ambient;
    const want = a?.primary || this.season || seasonOf('auto');
    if (want !== this.cur) { this.prev = this.cur; this.cur = want; this.mix = this.prev ? 0 : 1; }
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
  destroy() { this.ro.disconnect(); this.canvas.remove(); this.shade.remove(); }
}

/** 'auto'면 날짜로: 3~5월 봄, 6~8월 여름, 9~11월 가을, 12~2월 겨울 */
export function seasonOf(setting = 'auto', d = new Date()) {
  if (setting && setting !== 'auto') return setting;
  const m = d.getMonth() + 1;
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
}
export const SEASON_NAMES = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
export const SCENE_NAMES = { spring: '벚꽃 지는 봄 저녁', summer: '여름밤', autumn: '낙엽 지는 가을 저녁', winter: '눈 내리는 겨울밤', calm: '여름밤', rain: '비 오는 밤', storm: '폭풍우', waves: '해 질 녘 바다', fire: '장작불', wind: '바람 부는 들판', stream: '숲속 시냇물', night: '반딧불 여름밤', white: '백색 소음', pink: '분홍 소음', brown: '갈색 소음' };
