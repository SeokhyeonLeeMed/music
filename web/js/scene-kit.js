// 풍경 그림 도구(scenes.js가 쓴다): 씨앗 난수·잡음, 산 능선, 전나무·활엽수, 바위·풀·고사리, 오두막·선물 상자·가로등.
// 모두 바탕 캔버스에 한 번만 그리는 것들이라 조금 무거워도 된다(매 프레임 그리지 않는다).
// 씨앗 난수를 쓰므로 창 크기가 바뀌어도 같은 모양이 나온다.

export const TAU = Math.PI * 2;
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
export const mixa = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const css = (a, al = 1) => `rgba(${Math.round(a[0])},${Math.round(a[1])},${Math.round(a[2])},${al})`;
const rgb = (c) => (typeof c !== 'string' ? c : c[0] === '#' ? hex(c) : c.match(/[\d.]+/g).slice(0, 3).map(Number));
/** 두 색(#rrggbb 또는 [r,g,b])을 t만큼 섞은 css 색 */
export const mixc = (a, b, t, al = 1) => css(mixa(rgb(a), rgb(b), t), al);

export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

/** 1차원 값 잡음(−1~1, 부드럽게 이어짐) */
export function noise1(seed) {
  const r = seeded(seed), v = Float32Array.from({ length: 512 }, () => r() * 2 - 1);
  return (x) => {
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    const a = v[i & 511], b = v[(i + 1) & 511];
    return a + (b - a) * u;
  };
}
/** 잡음 여러 겹(크게 굽이치고 작게 들쭉날쭉) */
export function fbm(n, x, oct = 4) {
  let s = 0, a = 1, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { s += a * n(x * f + i * 17.31); norm += a; a *= 0.5; f *= 2.07; }
  return s / norm;
}

export function vgrad(g, y0, y1, stops) {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  return gr;
}

/** 부드러운 빛 덩이 */
export function glow(color, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, color);
  gr.addColorStop(0.25, color.replace(/,\s*[\d.]+\)$/, ',0.55)'));
  gr.addColorStop(1, color.replace(/,\s*[\d.]+\)$/, ',0)'));
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return c;
}

let grainTile = null;
/** 고운 입자(색 띠 없애기·종이 느낌) */
export function grainOver(g, w, h, a = 0.035) {
  if (!grainTile) {
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = 192;
    const gg = grainTile.getContext('2d'), img = gg.createImageData(192, 192), r = seeded(77);
    for (let i = 0; i < img.data.length; i += 4) { const v = r() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    gg.putImageData(img, 0, 0);
  }
  g.save();
  g.globalAlpha = a;
  g.globalCompositeOperation = 'overlay';
  for (let y = 0; y < h; y += 192) for (let x = 0; x < w; x += 192) g.drawImage(grainTile, x, y);
  g.restore();
}

export function vignette(g, w, h, a = 0.5, cy = 0.45) {
  const gr = g.createRadialGradient(w / 2, h * cy, Math.min(w, h) * 0.3, w / 2, h * 0.5, Math.hypot(w, h) * 0.62);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(1, `rgba(0,0,0,${a})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

// ───────── 산 능선 ─────────
/** 능선 점들. base = 평균 높이(y), amp = 높낮이, scale = 굽이 너비(화면 비율), sharp = 바위 봉우리처럼 뾰족한 정도 */
export function ridgeLine(w, base, amp, o = {}) {
  // span·origin: 모양의 가로 단위와 원점(기본은 화면 폭). 높이에 묶으면 화면 비율이 바뀌어도 가로로 늘지 않는다
  const { seed = 1, scale = 0.3, oct = 5, sharp = 0, step = 3, peaks = [], span = w, origin = 0 } = o;
  const n = noise1(seed), pts = [];
  for (let x = -step; x <= w + step; x += step) {
    const t = (x - origin) / Math.max(span, 1);
    let v = fbm(n, t / scale, oct);
    if (sharp) v = lerp(v, 0.55 - Math.abs(fbm(n, t / scale * 0.8 + 40, oct)) * 1.7, sharp);
    let y = base - amp * v;
    for (const p of peaks) { const d = (t - p.x) / p.w; y -= amp * p.h * Math.exp(-d * d * 2.2); }
    pts.push([x, y]);
  }
  pts.step = step;
  return pts;
}
export function ridgeY(pts, x) {
  const i = Math.max(0, Math.min(pts.length - 2, Math.floor((x + pts.step) / pts.step)));
  const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
  return lerp(y0, y1, clamp01((x - x0) / (x1 - x0)));
}
export function ridgePath(pts, h) {
  const p = new Path2D();
  p.moveTo(pts[0][0], h);
  for (const [x, y] of pts) p.lineTo(x, y);
  p.lineTo(pts[pts.length - 1][0], h);
  p.closePath();
  return p;
}

// ───────── 전나무(가문비) ─────────
const qpt = (ax, ay, bx, by, cx, cy, u) => [(1 - u) ** 2 * ax + 2 * (1 - u) * u * bx + u * u * cx, (1 - u) ** 2 * ay + 2 * (1 - u) * u * by + u * u * cy];

/**
 * 가문비나무 한 그루: 가지 층마다 끝이 처지고 아래쪽이 바늘잎 톱니. snow(0~1)면 가지 위에 눈.
 * o: rng, color(그늘 쪽), lit(빛 받는 쪽), lightSide(−1 왼쪽 / 1 오른쪽), width(밑동 반폭 비율), snow, snowColor, snowShade, trunk
 */
export function spruce(g, x, base, hgt, o = {}) {
  const r = o.rng || Math.random;
  const col = o.color || '#15241d', lit = o.lit || col, ls = o.lightSide ?? -1, snow = o.snow || 0;
  const sc = o.snowColor || '#eef3fb', ss = o.snowShade || '#b4c1d8';
  const wd = (o.width ?? 0.3) * (0.88 + 0.24 * r());
  if (hgt < 16) { // 아주 작은 나무: 톱니 두세 단 실루엣
    g.fillStyle = col;
    g.beginPath(); g.moveTo(x, base - hgt);
    const k = hgt < 8 ? 2 : 3;
    for (let i = 1; i <= k; i++) { const t = i / k; g.lineTo(x + hgt * wd * t, base - hgt * (1 - t) + hgt * 0.06); g.lineTo(x + hgt * wd * t * 0.45, base - hgt * (1 - t) + hgt * 0.02); }
    g.lineTo(x, base);
    for (let i = k; i >= 1; i--) { const t = i / k; g.lineTo(x - hgt * wd * t * 0.45, base - hgt * (1 - t) + hgt * 0.02); g.lineTo(x - hgt * wd * t, base - hgt * (1 - t) + hgt * 0.06); }
    g.closePath(); g.fill();
    if (snow > 0.3 && hgt > 7) { g.fillStyle = ss; g.beginPath(); g.moveTo(x, base - hgt); g.lineTo(x - hgt * wd * 0.3, base - hgt * 0.68); g.lineTo(x + hgt * wd * 0.3, base - hgt * 0.68); g.closePath(); g.fill(); }
    return;
  }
  const n = Math.max(6, Math.min(26, Math.round(hgt / 9)));
  const trunkH = hgt * 0.06, crown = hgt - trunkH, sp = crown / n;
  g.fillStyle = o.trunk || '#1b1512';
  g.fillRect(x - hgt * 0.015, base - trunkH - sp, hgt * 0.03, trunkH + sp);
  for (let i = 0; i < n; i++) {
    const t = i / n, ty = base - trunkH - crown * t;
    const W0 = crown * wd * Math.pow(1 - t, 0.92) * (0.8 + 0.35 * r()) + hgt * 0.012;
    for (const side of [-1, 1]) {
      const W = W0 * (0.86 + 0.28 * r()), th = sp * 1.75, droop = W * (0.14 + 0.16 * r());
      const ax = x, ay = ty - th, bx = x + side * W * 0.52, by = ty - th * 0.3, cx = x + side * W, cy = ty + droop;
      g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(bx, by, cx, cy);
      const m = Math.max(2, Math.round(W / Math.max(2.5, sp * 0.75)));
      const bot = ty + sp * 0.3;
      for (let j = 1; j <= m; j++) {
        const u = j / m, px = cx - side * W * u, py = lerp(cy, bot, Math.pow(u, 0.75));
        g.lineTo(px + side * (W / m) * 0.45, py - sp * 0.12);
        g.lineTo(px, py + sp * (0.2 + 0.35 * r()) * (1 - u * 0.5));
      }
      g.lineTo(x, bot); g.closePath();
      g.fillStyle = side === ls ? lit : col;
      g.fill();
      if (snow > 0) { // 가지 윗면에 쌓인 눈: 가운데가 두툼하고 아래 가장자리가 울퉁불퉁
        const st = sp * 0.62 * snow, k = Math.max(4, Math.round(W / 3.5));
        g.beginPath();
        for (let j = 0; j <= k; j++) {
          const u = 0.08 + 0.86 * j / k, [px, py] = qpt(ax, ay, bx, by, cx, cy, u);
          g.lineTo(px, py - st * Math.pow(Math.sin(Math.PI * u), 0.6) * (0.75 + 0.4 * r()));
        }
        for (let j = k; j >= 0; j--) {
          const u = 0.08 + 0.86 * j / k, [px, py] = qpt(ax, ay, bx, by, cx, cy, u);
          g.lineTo(px, py + st * (0.15 + 0.45 * r()));
        }
        g.closePath();
        g.fillStyle = side === ls ? sc : ss;
        g.fill();
      }
    }
  }
  g.strokeStyle = col; g.lineWidth = Math.max(1, hgt * 0.007);
  g.beginPath(); g.moveTo(x, base - trunkH - crown * (n - 1) / n - sp); g.lineTo(x, base - hgt); g.stroke();
  if (snow > 0) { g.fillStyle = sc; g.beginPath(); g.ellipse(x, base - hgt + sp * 0.6, sp * 0.35, sp * 0.5 * snow + 0.5, 0, 0, TAU); g.fill(); }
}

// ───────── 활엽수(벚나무·단풍·겨울 맨가지) ─────────
/**
 * 줄기에서 가지가 갈래로 뻗고(끝으로 갈수록 가늘게), 가지 끝마다 잎(꽃) 덩이를 작은 점 여럿으로 찍는다.
 * 점은 빛 방향(왼쪽 위)과 높이에 따라 그늘·중간·밝음·반짝임 네 색으로 나눠 한꺼번에 칠한다.
 * o: rng, bark, barkLit, depth, spread, up(위로 당김), lean, trunk(줄기 길이 비율), width(줄기 굵기 비율),
 *    lightSide(−1 왼쪽 / 1 오른쪽에서 빛), leaves: { cols: [그늘, 중간, 밝음, 반짝임], size, radius, cover }  (없으면 맨가지)
 */
export function broadleaf(g, x, base, hgt, o = {}) {
  const r = o.rng || Math.random;
  const maxD = o.depth ?? (hgt > 260 ? 7 : hgt > 120 ? 6 : hgt > 50 ? 5 : 4);
  const segs = [], tips = [];
  const minLen = hgt * 0.02;
  const grow = (x0, y0, ang, len, wid, d) => {
    const x1 = x0 + Math.cos(ang) * len, y1 = y0 + Math.sin(ang) * len;
    const bend = (r() - 0.5) * len * 0.3;
    segs.push([x0, y0, (x0 + x1) / 2 - Math.sin(ang) * bend, (y0 + y1) / 2 + Math.cos(ang) * bend, x1, y1, wid, d]);
    if (d >= maxD || len < minLen) { tips.push([x1, y1, d]); return; }
    if (d >= maxD - 2 && r() < 0.5) tips.push([(x0 + x1) / 2, (y0 + y1) / 2, d]);
    const kids = d === 0 ? 2 + (r() < 0.6 ? 1 : 0) : 2 + (r() < 0.25 ? 1 : 0);
    const spread = o.spread ?? 0.55;
    for (let k = 0; k < kids; k++) {
      let a = ang + (k - (kids - 1) / 2) * spread * (0.7 + 0.6 * r()) + (r() - 0.5) * 0.35;
      a = lerp(a, -Math.PI / 2, o.up ?? 0.12);
      grow(x1, y1, a, len * (0.66 + 0.2 * r()), wid * ((o.taper ?? 0.64) + 0.08 * r()), d + 1);
    }
  };
  grow(x, base, -Math.PI / 2 + (o.lean || 0) + (r() - 0.5) * 0.1, hgt * (o.trunk ?? 0.32), hgt * (o.width ?? 0.045), 0);
  // 가지: 굵은 것부터
  g.lineCap = 'round'; g.lineJoin = 'round';
  const bark = o.bark || '#2a1d18';
  for (const [x0, y0, cx, cy, x1, y1, wid] of segs) {
    g.strokeStyle = bark; g.lineWidth = Math.max(0.6, wid);
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke();
  }
  if (o.barkLit) { // 줄기 빛 받는 쪽 한 줄
    g.strokeStyle = o.barkLit;
    for (const [x0, y0, cx, cy, x1, y1, wid, d] of segs) {
      if (d > 2 || wid < 3) continue;
      g.lineWidth = wid * 0.3;
      g.beginPath(); g.moveTo(x0 - wid * 0.25, y0); g.quadraticCurveTo(cx - wid * 0.25, cy, x1 - wid * 0.2, y1); g.stroke();
    }
  }
  const L = o.leaves;
  if (!L) return { tips };
  // 잎 덩이마다 네 색 경로를 만들어 바로 칠한다(경로 하나에 수만 개를 모으면 칠하기가 매우 느리다)
  const cols = L.cols;
  const cr = hgt * (L.radius ?? 0.075), sz0 = hgt * (L.size ?? 0.0085) + 0.5, cover = L.cover ?? 0.8;
  const per = Math.max(6, Math.round(cover * (cr * cr) / (sz0 * sz0)));
  const top = base - hgt, lx = o.lightSide ?? -1;
  for (const [tx, ty, d] of tips) {
    if (d < 2) continue;
    const paths = cols.map(() => new Path2D());
    const cnt = Math.round(per * (0.55 + 0.8 * r()));
    const cx = tx + (r() - 0.5) * cr * 0.4, cy = ty - cr * 0.15;
    for (let i = 0; i < cnt; i++) {
      const a = r() * TAU, rad = cr * Math.sqrt(r());
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad * 0.82;
      const litv = ((px - cx) * 0.55 * lx - (py - cy) * 0.83) / cr; // 빛 오는 쪽(기본 왼쪽) 위가 밝다
      const high = 1 - clamp01((py - top) / hgt) * 1.6;           // 위쪽일수록 밝다
      const k = litv * 0.8 + high * 0.55 + (r() - 0.5) * 0.9;
      const idx = k < -0.35 ? 0 : k < 0.2 ? 1 : k < 0.75 ? 2 : 3;
      const sz = sz0 * (0.55 + 0.9 * r());
      const p = paths[Math.min(idx, cols.length - 1)];
      p.moveTo(px + sz, py);
      p.ellipse(px, py, sz, sz * (L.flat ?? 0.72), r() * Math.PI, 0, TAU);
    }
    cols.forEach((c, i) => { g.fillStyle = c; g.fill(paths[i]); });
  }
  // 잎 사이로 보이는 잔가지 몇 개
  g.strokeStyle = bark; g.globalAlpha = 0.55;
  for (const [x0, y0, cx, cy, x1, y1, wid, d] of segs) {
    if (d < maxD - 2 || r() > 0.35) continue;
    g.lineWidth = Math.max(0.5, wid * 0.8);
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke();
  }
  g.globalAlpha = 1;
  return { tips };
}

// ───────── 바위·풀·고사리 ─────────
/** 둥근 바위(위가 밝고, moss면 윗면에 이끼) */
export function rock(g, x, y, rw, rh, o = {}) {
  const r = o.rng || Math.random;
  const k = 12, pts = [];
  for (let i = 0; i <= k; i++) {
    const a = Math.PI + (i / k) * Math.PI, rad = 0.86 + 0.26 * r();
    pts.push([x + Math.cos(a) * rw * rad, y + Math.sin(a) * rh * rad * (0.9 + 0.2 * Math.sin(i * 1.7))]);
  }
  const p = new Path2D();
  p.moveTo(pts[0][0], y);
  for (let i = 0; i < pts.length - 1; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; p.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2); }
  p.lineTo(pts[k][0], y);
  p.quadraticCurveTo(x, y + rh * 0.28, pts[0][0], y);
  const gr = g.createLinearGradient(x - rw * 0.4, y - rh, x + rw * 0.3, y + rh * 0.2);
  gr.addColorStop(0, o.light || '#8b8f86'); gr.addColorStop(0.55, o.color || '#5b5f58'); gr.addColorStop(1, o.dark || '#2c2f2b');
  g.fillStyle = gr; g.fill(p);
  if (o.moss) {
    g.save(); g.clip(p);
    for (let i = 0; i < 26; i++) {
      const mx = x + (r() - 0.5) * rw * 1.7, my = y - rh * (0.55 + 0.5 * r());
      g.fillStyle = o.moss[Math.floor(r() * o.moss.length)];
      g.globalAlpha = 0.5 + 0.4 * r();
      g.beginPath(); g.ellipse(mx, my, rw * (0.12 + 0.2 * r()), rh * (0.1 + 0.15 * r()), 0, 0, TAU); g.fill();
    }
    g.restore();
  }
  g.strokeStyle = o.rim || 'rgba(255,255,255,0.18)'; g.lineWidth = Math.max(0.8, rh * 0.06);
  g.beginPath(); g.ellipse(x, y, rw * 0.92, rh * 0.95, 0, Math.PI * 1.12, Math.PI * 1.55); g.stroke();
  return p;
}

/** 풀 한 포기(가는 잎 여럿) */
export function tuft(g, x, y, hgt, o = {}) {
  const r = o.rng || Math.random, n = o.n ?? 9, wdt = o.spread ?? hgt * 0.5;
  g.strokeStyle = o.color || '#3d5a2e'; g.lineWidth = o.width ?? Math.max(0.6, hgt * 0.04); g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const dx = (r() - 0.5) * wdt * 0.5, lean = (r() - 0.5) * wdt + (o.lean || 0) * hgt, hh = hgt * (0.5 + 0.5 * r());
    g.moveTo(x + dx, y);
    g.quadraticCurveTo(x + dx + lean * 0.2, y - hh * 0.6, x + dx + lean, y - hh);
  }
  g.stroke();
}

/** 고사리 잎 하나(줄기를 따라 작은 잎이 양쪽으로, 끝으로 갈수록 작게) */
export function fern(g, x, y, len, ang, o = {}) {
  const n = 16, curl = o.curl ?? 0.05;
  let px = x, py = y, a = ang;
  const path = new Path2D(), stem = new Path2D();
  stem.moveTo(px, py);
  for (let i = 1; i <= n; i++) {
    px += Math.cos(a) * len / n; py += Math.sin(a) * len / n; a += curl;
    stem.lineTo(px, py);
    const sz = len * 0.2 * Math.pow(1 - i / n, 0.7) * (i < 3 ? 0.6 : 1);
    for (const sd of [-1, 1]) {
      const la = a + sd * 1.05, lx = px + Math.cos(la) * sz, ly = py + Math.sin(la) * sz;
      path.moveTo(px, py);
      path.quadraticCurveTo(px + Math.cos(la - sd * 0.35) * sz * 0.6, py + Math.sin(la - sd * 0.35) * sz * 0.6, lx, ly);
      path.quadraticCurveTo(px + Math.cos(la + sd * 0.35) * sz * 0.5, py + Math.sin(la + sd * 0.35) * sz * 0.5, px + Math.cos(a) * sz * 0.25, py + Math.sin(a) * sz * 0.25);
    }
  }
  g.fillStyle = o.color || '#4f7a3a'; g.fill(path);
  g.strokeStyle = o.stem || o.color || '#3c5e2c'; g.lineWidth = Math.max(0.6, len * 0.012); g.stroke(stem);
}

// ───────── 눈 오는 밤의 집·선물·가로등 ─────────
/**
 * 눈 덮인 통나무 오두막(앞 박공벽과 왼쪽 옆벽이 보이게). x = 앞벽 가운데, size = 크기(100이면 앞벽 너비 약 74).
 * 돌려줌: chimney [x, y], windows [{x, y, w, h}], lights [[x, y]], lantern [x, y]
 */
export function cabin(g, x, ground, size, o = {}) {
  const r = o.rng || Math.random, u = size / 100;
  const fw = 74 * u, fh = 44 * u, gh = 32 * u, ov = 8 * u, st = 6 * u;
  const Dx = -80 * u, Dy = -20 * u;
  const x0 = x - fw / 2, x1 = x + fw / 2, top = ground - fh, ay = top - gh;
  const wall = o.wall || '#4a3328', wallSide = o.wallSide || '#2e201a', snow = o.snow || '#eef3fb', snowSide = o.snowSide || '#b7c4da', trim = '#1d1512';
  const P = (px, py, a) => [px + Dx * a, py + Dy * a];
  const poly = (pts, fill) => { g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fillStyle = fill; g.fill(); };
  const line = (a, b) => { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
  // 땅에 진 그늘
  g.fillStyle = 'rgba(40,52,90,0.28)';
  g.beginPath(); g.ellipse(x + Dx * 0.45, ground + Dy * 0.45 + 2 * u, fw * 0.62 + Math.abs(Dx) * 0.55, 10 * u, Math.atan2(Dy, Dx) + Math.PI, 0, TAU); g.fill();
  // 옆벽(통나무 줄)
  poly([[x0, ground], [x0, top], P(x0, top, 1), P(x0, ground, 1)], wallSide);
  g.strokeStyle = 'rgba(0,0,0,0.38)'; g.lineWidth = Math.max(0.6, 0.8 * u);
  for (let i = 1; i < 10; i++) { const yy = ground - fh * i / 10; line([x0, yy], P(x0, yy, 1)); }
  g.strokeStyle = 'rgba(255,200,150,0.06)';
  for (let i = 1; i < 10; i++) { const yy = ground - fh * i / 10 + 1.2 * u; line([x0, yy], P(x0, yy, 1)); }
  // 옆벽 창 둘
  const windows = [];
  for (const a of [0.3, 0.68]) {
    const a0 = a - 0.1, a1 = a + 0.1, y0 = ground - fh * 0.8, y1 = ground - fh * 0.38;
    poly([P(x0, y0 - 2 * u, a0 - 0.018), P(x0, y0 - 2 * u, a1 + 0.018), P(x0, y1 + 2 * u, a1 + 0.018), P(x0, y1 + 2 * u, a0 - 0.018)], trim);
    const q = [P(x0, y0, a0), P(x0, y0, a1), P(x0, y1, a1), P(x0, y1, a0)];
    const gr = g.createLinearGradient(0, q[0][1], 0, q[3][1]);
    gr.addColorStop(0, '#ffd27e'); gr.addColorStop(1, '#ff9b42');
    poly(q, gr);
    // 커튼 자락
    poly([q[0], P(x0, y0, a0 + 0.035), P(x0, y1, a0)], 'rgba(150,40,30,0.75)');
    poly([q[1], P(x0, y0, a1 - 0.035), P(x0, y1, a1)], 'rgba(150,40,30,0.75)');
    g.strokeStyle = trim; g.lineWidth = Math.max(0.8, 1.4 * u);
    line(P(x0, y0, a), P(x0, y1, a)); line(P(x0, (y0 + y1) / 2, a0), P(x0, (y0 + y1) / 2, a1));
    poly([P(x0, y1 + 1.5 * u, a0 - 0.03), P(x0, y1 + 1.5 * u, a1 + 0.03), P(x0, y1 + 4 * u, a1 + 0.03), P(x0, y1 + 4 * u, a0 - 0.03)], snow);
    const c = P(x0, (y0 + y1) / 2, a);
    windows.push({ x: c[0], y: c[1], w: Math.abs(Dx) * 0.2, h: y1 - y0 });
  }
  // 지붕 왼쪽 면(눈)
  const A = [x, ay], A2 = P(x, ay, 1), L = [x0 - ov, top + 2 * u], L2 = P(L[0], L[1], 1), Rr = [x1 + ov, top + 2 * u];
  const rg = g.createLinearGradient(A[0], A[1], L[0], L[1]);
  rg.addColorStop(0, snow); rg.addColorStop(1, mixc(snow, snowSide, 0.45));
  poly([A, L, L2, A2], rg);
  g.strokeStyle = 'rgba(150,165,200,0.25)'; g.lineWidth = Math.max(0.6, 0.7 * u);
  for (let i = 1; i < 6; i++) { const t = i / 6; line([lerp(A[0], L[0], t), lerp(A[1], L[1], t)], [lerp(A2[0], L2[0], t), lerp(A2[1], L2[1], t)]); }
  // 굴뚝(지붕 면 위, 뒤쪽)
  const B = [lerp(A[0], L[0], 0.3) + Dx * 0.62, lerp(A[1], L[1], 0.3) + Dy * 0.62], cw = 11 * u, ch = 22 * u;
  poly([[B[0] - cw / 2, B[1] + 3 * u], [B[0] - cw / 2, B[1] - ch], [B[0] - cw / 2 + Dx * 0.07, B[1] - ch + Dy * 0.07], [B[0] - cw / 2 + Dx * 0.07, B[1] + 3 * u + Dy * 0.07]], '#3a2a27');
  g.fillStyle = '#5b3d34'; g.fillRect(B[0] - cw / 2, B[1] - ch, cw, ch + 4 * u);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(0.5, 0.6 * u);
  for (let i = 1; i < 6; i++) { const yy = B[1] - ch + ch * i / 6; line([B[0] - cw / 2, yy], [B[0] + cw / 2, yy]); const xx = B[0] - cw / 2 + cw * (i % 2 ? 0.35 : 0.7); line([xx, yy - ch / 6], [xx, yy]); }
  g.fillStyle = snow; g.beginPath(); g.ellipse(B[0] - 1 * u, B[1] - ch, cw * 0.68, 3 * u, 0, Math.PI, 0); g.fill();
  g.beginPath(); g.ellipse(B[0] + 1 * u, B[1] + 3.5 * u, cw * 0.62, 2.2 * u, -0.25, 0, TAU); g.fill();
  // 앞 박공벽
  poly([[x0, ground], [x0, top], [A[0], A[1] + st], [x1, top], [x1, ground]], wall);
  g.save();
  g.beginPath(); g.moveTo(x0, ground); g.lineTo(x0, top); g.lineTo(A[0], A[1] + st); g.lineTo(x1, top); g.lineTo(x1, ground); g.closePath(); g.clip();
  g.strokeStyle = 'rgba(0,0,0,0.32)'; g.lineWidth = Math.max(0.6, 0.8 * u);
  for (let i = 1; i < 10; i++) { const yy = ground - fh * i / 10; line([x0, yy], [x1, yy]); }
  for (let i = 1; i < 9; i++) { const xx = x0 + fw * i / 9; line([xx, top], [xx, ay]); }
  const sh = g.createLinearGradient(0, ay, 0, ground); sh.addColorStop(0, 'rgba(0,0,0,0.25)'); sh.addColorStop(1, 'rgba(255,170,90,0.08)');
  g.fillStyle = sh; g.fillRect(x0, ay, fw, ground - ay);
  g.restore();
  // 모서리 통나무 끝
  g.fillStyle = '#6d4c3a';
  for (let i = 0; i < 10; i++) { g.beginPath(); g.ellipse(x0, ground - fh * (i + 0.5) / 10, 2.6 * u, fh / 20, 0, 0, TAU); g.fill(); }
  // 박공 가장자리: 눈 두께 + 처마 판
  poly([A, L, [L[0], L[1] + st], [A[0], A[1] + st]], mixc(snow, snowSide, 0.25));
  poly([A, Rr, [Rr[0], Rr[1] + st], [A[0], A[1] + st]], mixc(snow, snowSide, 0.15));
  poly([[L[0], L[1] + st], [A[0], A[1] + st], [A[0], A[1] + st + 2.5 * u], [L[0] + 2 * u, L[1] + st + 2.5 * u]], trim);
  poly([[Rr[0], Rr[1] + st], [A[0], A[1] + st], [A[0], A[1] + st + 2.5 * u], [Rr[0] - 2 * u, Rr[1] + st + 2.5 * u]], trim);
  // 처마(왼쪽 아래 가장자리) 눈 덩이와 고드름
  g.fillStyle = mixc(snow, snowSide, 0.12);
  g.beginPath(); g.moveTo(L[0] - 1.5 * u, L[1] - 2.2 * u); g.lineTo(L2[0] - 1.5 * u, L2[1] - 2.2 * u);
  for (let i = 24; i >= 0; i--) { const t = i / 24, px = lerp(L[0], L2[0], t), py = lerp(L[1], L2[1], t); g.lineTo(px, py + (2.2 + 1.3 * Math.sin(i * 2.3) ** 2) * u); }
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(220,235,255,0.85)';
  for (let i = 0; i < 14; i++) {
    const t = 0.04 + 0.92 * r(), px = lerp(L[0], L2[0], t), py = lerp(L[1], L2[1], t) + 3 * u, len = (3 + 9 * r()) * u;
    g.beginPath(); g.moveTo(px - 1.1 * u, py); g.lineTo(px + 1.1 * u, py); g.lineTo(px, py + len); g.closePath(); g.fill();
  }
  // 박공 둥근 창
  const gx = x, gy = top - gh * 0.38, gr2 = 5.5 * u;
  g.fillStyle = trim; g.beginPath(); g.arc(gx, gy, gr2 + 1.6 * u, 0, TAU); g.fill();
  g.fillStyle = '#ffc56c'; g.beginPath(); g.arc(gx, gy, gr2, 0, TAU); g.fill();
  g.strokeStyle = trim; g.lineWidth = Math.max(0.7, 1.2 * u);
  line([gx - gr2, gy], [gx + gr2, gy]); line([gx, gy - gr2], [gx, gy + gr2]);
  windows.push({ x: gx, y: gy, w: gr2 * 2, h: gr2 * 2 });
  // 문, 화환, 계단
  const dw = 17 * u, dh = 31 * u, dx0 = x - dw / 2;
  g.fillStyle = trim; g.fillRect(dx0 - 1.8 * u, ground - dh - 1.8 * u, dw + 3.6 * u, dh + 1.8 * u);
  const dgr = g.createLinearGradient(0, ground - dh, 0, ground); dgr.addColorStop(0, '#7a2f26'); dgr.addColorStop(1, '#4e1d18');
  g.fillStyle = dgr; g.fillRect(dx0, ground - dh, dw, dh);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(0.6, 0.8 * u);
  g.strokeRect(dx0 + 2.5 * u, ground - dh * 0.42, dw - 5 * u, dh * 0.34);
  g.fillStyle = '#ffcf80'; g.fillRect(dx0 + 3 * u, ground - dh + 3 * u, dw - 6 * u, dh * 0.2);
  g.fillStyle = '#e6be62'; g.beginPath(); g.arc(dx0 + dw - 3.2 * u, ground - dh * 0.48, 1.1 * u, 0, TAU); g.fill();
  const wx = x, wy = ground - dh * 0.62, wr = 5.2 * u;
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU + r() * 0.2, rr2 = wr + (r() - 0.5) * 1.6 * u;
    g.fillStyle = ['#1f4d2c', '#2c6a3a', '#163a22'][i % 3];
    g.beginPath(); g.ellipse(wx + Math.cos(a) * rr2, wy + Math.sin(a) * rr2, 1.8 * u, 1.1 * u, a, 0, TAU); g.fill();
  }
  g.fillStyle = '#c8302c';
  for (let i = 0; i < 6; i++) { const a = r() * TAU; g.beginPath(); g.arc(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, 0.8 * u, 0, TAU); g.fill(); }
  g.beginPath(); g.moveTo(wx, wy + wr); g.lineTo(wx - 3 * u, wy + wr - 2 * u); g.lineTo(wx - 3 * u, wy + wr + 2 * u); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(wx, wy + wr); g.lineTo(wx + 3 * u, wy + wr - 2 * u); g.lineTo(wx + 3 * u, wy + wr + 2 * u); g.closePath(); g.fill();
  g.fillStyle = snow; g.fillRect(dx0 - 5 * u, ground - 2.5 * u, dw + 10 * u, 2.5 * u);
  g.fillStyle = mixc(snow, snowSide, 0.6); g.fillRect(dx0 - 5 * u, ground - 0.5 * u, dw + 10 * u, 1.2 * u);
  // 문 옆 등
  const lantern = [x + dw / 2 + 7 * u, ground - dh * 0.78];
  g.fillStyle = '#1a1412'; g.fillRect(lantern[0] - 2.4 * u, lantern[1] - 4.5 * u, 4.8 * u, 1.4 * u);
  g.fillStyle = '#ffd89a'; g.fillRect(lantern[0] - 1.8 * u, lantern[1] - 3.2 * u, 3.6 * u, 5 * u);
  // 벽 밑 눈 더미
  g.fillStyle = mixc(snow, snowSide, 0.35);
  g.beginPath(); g.moveTo(x0, ground + 1);
  for (let i = 0; i <= 12; i++) { const t = i / 12; const [px, py] = P(x0, ground, t); g.lineTo(px, py - (2 + 3 * Math.sin(t * 9 + 1) ** 2) * u); }
  for (let i = 12; i >= 0; i--) { const t = i / 12; const [px, py] = P(x0, ground, t); g.lineTo(px - 2 * u, py + (1.5 + 1.5 * Math.sin(t * Math.PI)) * u); }
  g.closePath(); g.fill();
  for (const [a, b] of [[x0, dx0 - 5 * u], [dx0 + dw + 5 * u, x1]]) {
    g.beginPath(); g.moveTo(a, ground + 1);
    for (let i = 0; i <= 8; i++) { const t = i / 8; g.lineTo(lerp(a, b, t), ground - (1.5 + 2.5 * Math.sin(t * 7 + a) ** 2) * u); }
    g.lineTo(b, ground + 1); g.closePath(); g.fill();
  }
  // 전구 자리: 박공 가장자리 두 줄 + 옆 처마
  const lights = [];
  const string = (p, q, n, sag) => { for (let i = 0; i <= n; i++) { const t = i / n; lights.push([lerp(p[0], q[0], t), lerp(p[1], q[1], t) + Math.sin((t * n % 1) * Math.PI) * sag]); } };
  string([L[0] + 3 * u, L[1] + st + 4 * u], [A[0], A[1] + st + 4 * u], 9, 0);
  string([A[0], A[1] + st + 4 * u], [Rr[0] - 3 * u, Rr[1] + st + 4 * u], 9, 0);
  for (let i = 1; i <= 12; i++) { const t = i / 13; lights.push([lerp(L[0], L2[0], t), lerp(L[1], L2[1], t) + 5 * u + Math.sin(t * 13 * Math.PI) ** 2 * 2 * u]); }
  return { chimney: [B[0], B[1] - ch - 2 * u], windows, lights, lantern };
}

/** 선물 상자(앞면·왼쪽 옆면·윗면, 리본과 매듭) */
export function gift(g, x, y, bw, bh, col, rib, o = {}) {
  const d = bw * 0.38, ox = -d * 0.75, oy = -d * 0.42;
  const c = rgb(col);
  const poly = (pts, fill) => { g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fillStyle = fill; g.fill(); };
  const x0 = x - bw / 2, x1 = x + bw / 2, t = y - bh;
  poly([[x0, y], [x0, t], [x0 + ox, t + oy], [x0 + ox, y + oy]], css(mixa(c, [10, 14, 30], 0.45)));
  poly([[x0, t], [x1, t], [x1 + ox, t + oy], [x0 + ox, t + oy]], css(mixa(c, [255, 255, 255], 0.15)));
  const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, css(c)); gr.addColorStop(1, css(mixa(c, [0, 0, 0], 0.25)));
  g.fillStyle = gr; g.fillRect(x0, t, bw, bh);
  const rw = Math.max(1.2, bw * 0.12);
  g.fillStyle = rib;
  g.fillRect(x - rw / 2, t, rw, bh);
  poly([[x - rw / 2, t], [x + rw / 2, t], [x + rw / 2 + ox, t + oy], [x - rw / 2 + ox, t + oy]], rib);
  poly([[x0, y - bh * 0.5 - rw / 2], [x0, y - bh * 0.5 + rw / 2], [x0 + ox, y - bh * 0.5 + rw / 2 + oy], [x0 + ox, y - bh * 0.5 - rw / 2 + oy]], rib);
  const bx = x + ox / 2, by = t + oy / 2;
  g.beginPath(); g.ellipse(bx - rw * 1.3, by - rw * 0.6, rw * 1.5, rw * 0.9, -0.5, 0, TAU); g.ellipse(bx + rw * 1.3, by - rw * 0.6, rw * 1.5, rw * 0.9, 0.5, 0, TAU); g.fill();
  if (o.snow) { g.fillStyle = 'rgba(240,245,252,0.85)'; poly([[x0 + bw * 0.1, t], [x1 - bw * 0.05, t], [x1 + ox * 0.7, t + oy * 0.7], [x0 + ox * 0.6, t + oy * 0.6]], 'rgba(240,245,252,0.7)'); }
}

/** 옛날식 가로등. 돌려줌: 등 가운데 [x, y] */
export function lamppost(g, x, ground, hgt, o = {}) {
  const u = hgt / 100, iron = o.color || '#15161d';
  g.fillStyle = iron;
  g.fillRect(x - 3.2 * u, ground - 6 * u, 6.4 * u, 6 * u);
  g.fillRect(x - 2.2 * u, ground - 9 * u, 4.4 * u, 3 * u);
  g.fillRect(x - 1.1 * u, ground - 84 * u, 2.2 * u, 76 * u);
  g.fillRect(x - 2 * u, ground - 60 * u, 4 * u, 2 * u);
  const ly = ground - 90 * u;
  g.beginPath(); g.moveTo(x - 5.5 * u, ly - 6 * u); g.lineTo(x + 5.5 * u, ly - 6 * u); g.lineTo(x + 4 * u, ly + 6 * u); g.lineTo(x - 4 * u, ly + 6 * u); g.closePath();
  g.fillStyle = '#ffdca0'; g.fill();
  g.strokeStyle = iron; g.lineWidth = Math.max(0.8, 1.1 * u); g.stroke();
  g.beginPath(); g.moveTo(x, ly - 6 * u); g.lineTo(x, ly + 6 * u); g.stroke();
  g.fillStyle = iron;
  g.beginPath(); g.moveTo(x - 7.5 * u, ly - 6 * u); g.lineTo(x + 7.5 * u, ly - 6 * u); g.lineTo(x, ly - 13 * u); g.closePath(); g.fill();
  g.fillRect(x - 0.7 * u, ly - 17 * u, 1.4 * u, 4 * u);
  g.fillRect(x - 3 * u, ly + 6 * u, 6 * u, 2 * u);
  if (o.snow) { g.fillStyle = o.snow; g.beginPath(); g.moveTo(x - 7 * u, ly - 6.5 * u); g.quadraticCurveTo(x - 3 * u, ly - 12 * u, x, ly - 12.5 * u); g.quadraticCurveTo(x + 3 * u, ly - 12 * u, x + 7 * u, ly - 6.5 * u); g.closePath(); g.fill(); }
  return [x, ly];
}
