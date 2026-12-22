// 구름(2D 무대와 3D 하늘이 함께 쓴다). 높은 데 얇게 깔린 구름(고르게 흐르는 결)과 뭉게구름(바닥이 평평한 한 덩어리) 두 가지를 그린다.
import { clamp, lerp, smooth, rng } from './flat.js';
import { f2, mx, canvas } from './flat-land.js';

/** 뭉게구름 하나를 이루는 공들. 폭 w, 바닥 y=0(위가 +). 큰 봉우리들을 서로 겹치게 세우고 겉에 작은 봉우리를 두 번 더 붙인다 */
function heapBalls(R, w, tall) {
  const B = [], add = (x, y, z, r) => B.push([x, y, z, r]), n = 5 + Math.floor(R() * 3), pk = 0.32 + R() * 0.36, H = w * tall;
  const lobes = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5 + (R() - 0.5) * 0.35) / n, d = t < pk ? (pk - t) / pk : (t - pk) / (1 - pk);
    const top = H * (0.24 + 0.76 * Math.pow(Math.cos(d * Math.PI / 2 * 0.96), 1.25)) * (0.84 + R() * 0.3) * lerp(0.42, 1, smooth(0.02, 0.34, Math.min(t, 1 - t))), r = Math.max(w / n * 0.62, top * 0.44);
    lobes.push([(t - 0.5) * w * 0.8, Math.max(r * 0.3, top - r), (R() - 0.5) * w * 0.1, r]);
  }
  for (const e of [-1, 1]) lobes.push([e * w * (0.44 + R() * 0.04), w * 0.03, 0, w * (0.05 + R() * 0.02)]);
  for (const [x, y, z, r] of lobes) {
    for (let q = y; ; q -= r * 0.7) { add(x, Math.max(q, r * 0.25), z, r); if (q <= r * 0.25) break; }
    const m = 17;
    for (let i = 0; i < m; i++) {
      const front = i > 10, a = (front ? R() : (i + R() * 0.8) / 11) * Math.PI * 1.16 - 0.25, f = front ? 0.8 + R() * 0.18 : R() * 0.8, c = Math.sqrt(1 - f * f), px = x + Math.cos(a) * c * r * 0.86, py = y + Math.sin(a) * c * r * 0.86, pz = z + f * r * 0.86, pr = r * (0.27 + R() * 0.23);
      if (py < pr * 0.2) continue;
      add(px, py, pz, pr);
      for (let j = 0; j < 6; j++) { const b = a + (R() - 0.5) * 2.6, e = R() * 0.9, k = Math.sqrt(1 - e * e), qr = pr * (0.3 + R() * 0.25), qy = py + Math.sin(b) * k * pr * 0.88; if (qy > qr * 0.3) add(px + Math.cos(b) * k * pr * 0.88, qy, pz + e * pr * 0.88, qr); }
    }
  }
  return B;
}
/** 공들을 깊이 그림으로 바꿔 빛을 먹인다. 결과: 밝기 s, 가림 a (폭 bw × 높이 bh, 바닥은 아래에서 pad째 줄) */
function heapField(B, w, L) {
  let x0 = 0, x1 = 0, top = 0; for (const [x, y, , r] of B) { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); top = Math.max(top, y + r); }
  const pad = Math.ceil(w * 0.05) + 2, bw = Math.ceil(x1 - x0) + pad * 2, bh = Math.ceil(top) + pad * 2, N = bw * bh, Z = new Float32Array(N), W = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N), nz = new Float32Array(N), D = new Float32Array(N), kz = w * 0.014, ox = pad - x0, oy = bh - pad;
  for (const [x, y, z, r] of B) {
    const cx = x + ox, cy = oy - y;
    for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(bh - 1, cy + r); j++) for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(bw - 1, cx + r); i++) {
      const dx = (i - cx) / r, dy = (cy - j) / r, q = 1 - dx * dx - dy * dy; if (q <= 0) continue;
      const s = Math.sqrt(q), k = j * bw + i, e = Math.exp((z + s * r - w * 0.2) / kz); W[k] += e; Z[k] += e * (z + s * r); nx[k] += e * dx; ny[k] += e * dy; nz[k] += e * s; if (q > D[k]) D[k] = q;
    }
  }
  for (let k = 0; k < N; k++) Z[k] = W[k] ? Z[k] / W[k] : -w * 0.05;
  // 봉우리 사이 골: 둘레보다 깊으면 어둡다
  const rad = Math.max(2, Math.round(w * 0.03)), T = new Float32Array(N), A = new Float32Array(N), sp = rad * 2 + 1;
  for (let j = 0; j < bh; j++) { let s = 0; for (let i = -rad; i < bw; i++) { s += Z[j * bw + Math.min(bw - 1, i + rad)]; if (i > -rad) s -= Z[j * bw + Math.max(0, i - rad - 1)]; else s += 0; if (i >= 0) T[j * bw + i] = s / sp; } }
  for (let i = 0; i < bw; i++) for (let j = 0; j < bh; j++) { let s = 0; for (let q = -2; q <= 2; q++) s += T[clamp(j + Math.round(q * rad / 2), 0, bh - 1) * bw + i]; A[j * bw + i] = s / 5; }
  const S = new Float32Array(N), hw = (x1 - x0) / 2, mid = pad + hw;
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
    const k = j * bw + i; if (!W[k]) continue; const l = Math.hypot(nx[k], ny[k], nz[k]) || 1, hy = clamp((oy - j) / top), gx = (i - mid) / hw, gy = hy * 1.5 - 0.5, gl = Math.hypot(gx, gy, 0.7);
    const fine = (nx[k] * L[0] + ny[k] * L[1] + nz[k] * L[2]) / l, big = (gx * L[0] + gy * L[1] + 0.7 * L[2]) / gl;
    S[k] = clamp(0.4 + fine * 0.34 + big * 0.24 + (hy - 0.35) * 0.42 - clamp((A[k] - Z[k]) / (w * 0.035), 0, 1) * 0.22);
  }
  return { S, D, bw, bh, oy, ox, top };
}

/** 구름 전체. o: cover(깔린 구름 0..1), heap(뭉게구름 0..1), sun [x,y]|null, lit·mid·dark·haze 색, seed, t(흐름 0..1), alpha, res(그릴 가로 화소) */
export function* clouds(g, V, o) {
  const W = Math.round(Math.min(o.res || 760, o.res ? V.W : V.W * 0.62)), k = V.W / W, h = Math.ceil(V.hz / k) + 1, c = canvas(W, h), q = c.getContext('2d'), im = q.createImageData(W, h), P = im.data, sx = o.sun ? o.sun[0] : V.W * 0.3, sy = o.sun ? o.sun[1] : -V.H * 0.4, S = o.seed || 1, flow = o.t || 0;
  const put = (i, col, a) => { const A = P[i + 3] / 255, n = a + A * (1 - a); if (n <= 0) return; for (let z = 0; z < 3; z++) P[i + z] = (col[z] * a + P[i + z] * A * (1 - a)) / n; P[i + 3] = n * 255; };
  const tone = (s) => (s < 0.5 ? mx(o.dark, o.mid, s * 2) : mx(o.mid, o.lit, s * 2 - 1));
  // 깔린 구름: 맑을수록 얇은 결(새털), 흐릴수록 이어진 층
  const full = smooth(0.45, 0.95, o.cover), th = lerp(0.64, 0.2, Math.pow(o.cover, 0.95)), soft = lerp(0.3, 0.2, full), st = lerp(0.34, 1, full);
  for (let y = 0; y < h; y++) {
    const e = (V.hz - y * k) / V.f;
    if (e > 0.012) { const D = 1 / (e + 0.07), v = D * lerp(2.1, 1.5, full) + S, low = smooth(0.012, 0.1, e), hz = smooth(0.2, 0.02, e) * 0.8;
      for (let x = 0; x < W; x++) {
        const u = (x * k - V.W / 2) / V.f * D * st + S * 3.7 + flow, wx = f2(u * 0.8 + 9, v * 0.6, 2) - 0.5, n = f2(u + wx * 0.9, v + wx * 0.8, 5), a = smooth(th, th + soft, n) * low; if (a < 0.01) continue;
        let s = 0.75, near = 0; const dx = sx - x * k, dy = sy - y * k, l = Math.hypot(dx, dy) || 1; if (o.sun) near = Math.exp(-l / (V.H * 0.3));
        const thick = smooth(th, th + 0.36, n); if (full > 0.02) s = lerp(s, clamp(0.66 + (n - f2(u + wx * 0.9 + dx / l * 0.17, v + wx * 0.8 + dy / l * 0.2, 4)) * 2.4 - thick * 0.42), full);
        put((y * W + x) * 4, mx(mx(tone(s), o.lit, near * (1 - thick) * 0.7), o.haze, hz), a * lerp(0.32, 0.55 + 0.4 * thick, full));
      } }
    if (y % 14 === 13) yield;
  }
  // 뭉게구름: 먼 줄(작고 흐림)부터 앞줄까지. 한 줄 안에서는 자리를 나눠 서로 엉키지 않게
  if (o.heap > 0.02) {
    const R = rng(S * 97 + 5), lx = sx - V.W / 2, ly = V.hz * 0.55 - sy, lz = V.H * 0.5, lm = Math.hypot(lx, ly, lz), L = [lx / lm, Math.max(0.25, ly / lm), lz / lm], wide = V.W / V.f, sky = V.hz / V.f;
    for (let r = 0; r < 3; r++) {
      const size = [0.17, 0.32, 0.56][r], n = Math.max(r === 2 ? 0 : 1, Math.round(wide / size * [0.62, 0.42, 0.36][r] * (0.35 + o.heap))), hzk = [0.55, 0.26, 0.05][r], off = R();
      for (let i = 0; i < n; i++) {
        const w = V.f * size * (0.7 + R() * 0.6) / k, tall = [0.26, 0.34, 0.4][r] + R() * 0.13, e = Math.min([0.035, 0.12, 0.23][r] + R() * [0.025, 0.05, 0.07][r], sky - tall * size * 0.95); if (e < [0.02, 0.07, 0.15][r]) continue; 
        const slot = ((i + 0.5 + (R() - 0.5) * 0.5) / n + off + flow * 0.25 * (r + 1) / 3) % 1, cx = (slot * 1.2 - 0.1) * W, by = (V.hz - V.f * e) / k, F = heapField(heapBalls(R, w, tall), w, L); yield;
        const { bw, bh, oy, ox, top } = F, fq = 7 / w, X0 = Math.round(cx - ox), Y0 = Math.round(by - oy), sd = i * 13 + r * 31 + S;
        for (let j = 0; j < bh; j++) { const y = Y0 + j; if (y < 0 || y >= h) continue; for (let m = 0; m < bw; m++) {
          const x = X0 + m; if (x < 0 || x >= W) continue;
          const n1 = f2(m * fq * 1.5 + sd, j * fq * 1.5, 4) - 0.47, n2 = f2(m * fq * 1.5 + 50, j * fq * 1.5 + sd, 4) - 0.47, a1 = clamp(Math.round(m + n1 * w * 0.05), 0, bw - 1), a2 = clamp(Math.round(j + n2 * w * 0.05), 0, bh - 1), id = a2 * bw + a1, d = F.D[id]; if (d <= 0) continue;
          const up = oy - j + n1 * w * 0.05, a = smooth(0, 0.3, d) * smooth(-w * 0.012, w * 0.035, up); if (a < 0.01) continue;
          const l = Math.hypot(sx - x * k, sy - y * k), rim = o.sun ? Math.exp(-l / (V.H * 0.22)) * smooth(0.4, 0, d) : 0, s = clamp(F.S[id] + n2 * 0.12 - smooth(top * 0.2, 0, up) * 0.12);
          put((y * W + x) * 4, mx(mx(tone(s), o.lit, rim), o.haze, clamp(hzk + smooth(top * 0.3, 0, up) * 0.12)), a);
        } if (j % 40 === 39) yield; }
        yield;
      }
    }
  }
  q.putImageData(im, 0, 0); g.save(); g.globalAlpha = o.alpha ?? 1; g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, V.W, h * k); g.restore();
}
