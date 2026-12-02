// 배경 소리 합성기(Web Worker). 녹음 파일 없이 소리를 계산해 이음매 없는 반복 버퍼를 만든다.
// 받는 것: {id, sr, seconds}  돌려주는 것: {id, left, right, env, envRate, events}
//   env   : 소리 세기(0~1)를 초당 envRate번 적은 것 — 화면(파도 높이, 불빛 깜빡임)이 소리에 맞춰 움직이게
//   events: 천둥처럼 한 번씩 일어나는 일의 시각(초) — 번개를 천둥보다 조금 먼저 번쩍이게

const TAU = Math.PI * 2;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = this.x2 = this.y1 = this.y2 = 0; }
  set(type, f, q, sr, gainDb = 0) {
    const w = TAU * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; } // bp(0 dB 정점)
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

function pinkGen(r) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = r() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    return out * 0.11;
  };
}
function brownGen(r) {
  let last = 0;
  return () => { last = (last + 0.02 * (r() * 2 - 1)) / 1.02; return last * 3.5; };
}

/** 천천히 오르내리는 매끈한 무작위 곡선(0~1), rate = 초당 변화 횟수 */
function smoothRandom(r, n, sr, rate) {
  const step = Math.max(1, Math.floor(sr / rate));
  const pts = Math.ceil(n / step) + 3;
  const v = Array.from({ length: pts }, () => r());
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.floor(i / step), t = (i % step) / step, s = t * t * (3 - 2 * t);
    out[i] = v[k] + (v[k + 1] - v[k]) * s;
  }
  return out;
}

/** 버퍼 끝을 앞에 겹쳐 이음매 없이 만든다(같은 세기 교차) */
function loopify(ch, n, fade) {
  const out = new Float32Array(n);
  out.set(ch.subarray(0, n));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = ch[i] * Math.sin(t * Math.PI / 2) + ch[n + i] * Math.cos(t * Math.PI / 2);
  }
  return out;
}

function envelopeOf(chs, n, sr, rate) {
  const hop = Math.floor(sr / rate), m = Math.floor(n / hop), env = new Float32Array(m);
  let mx = 1e-9;
  for (let k = 0; k < m; k++) {
    let s = 0;
    for (const c of chs) for (let i = k * hop; i < (k + 1) * hop; i += 4) s += c[i] * c[i];
    env[k] = Math.sqrt(s / (hop / 4) / chs.length);
    mx = Math.max(mx, env[k]);
  }
  for (let k = 0; k < m; k++) env[k] /= mx;
  return env;
}

// ───────── 소리들 ─────────
function noiseColor(kind, n, seed) {
  const r = rng(seed);
  const g = kind === 'pink' ? pinkGen(r) : kind === 'brown' ? brownGen(r) : () => r() * 2 - 1;
  const amp = kind === 'white' ? 0.22 : kind === 'pink' ? 0.6 : 0.55;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = g() * amp;
  return out;
}

function rain(n, sr, seed, heavy) {
  const r = rng(seed), out = new Float32Array(n);
  const pink = pinkGen(r), brown = brownGen(r);
  const hp = new Biquad().set('hp', 500, 0.7, sr), lp = new Biquad().set('lp', 8500, 0.7, sr);
  const low = new Biquad().set('lp', 380, 0.7, sr);
  const wob = smoothRandom(r, n, sr, 0.3);
  const hiss = heavy ? 0.2 : 0.13, rum = heavy ? 0.16 : 0.07;
  for (let i = 0; i < n; i++) out[i] = lp.run(hp.run(pink())) * hiss * (0.8 + 0.4 * wob[i]) + low.run(brown()) * rum;
  // 빗방울: 짧은 째깍(넓은 대역)과 똑(감쇠 사인)
  const count = Math.floor((n / sr) * (heavy ? 230 : 95));
  for (let d = 0; d < count; d++) {
    const at = Math.floor(r() * n), amp = 0.02 + 0.22 * Math.pow(r(), 3.5);
    if (r() < 0.55) {
      const len = Math.floor(sr * (0.0015 + r() * 0.004)), tau = len / 3;
      let prev = 0;
      for (let k = 0; k < len && at + k < n; k++) {
        const w = r() * 2 - 1, hpv = w - prev; prev = w;
        out[at + k] += hpv * amp * 0.6 * Math.exp(-k / tau);
      }
    } else {
      const f = 1800 + r() * 3800, len = Math.floor(sr * (0.004 + r() * 0.008)), tau = len / 4;
      for (let k = 0; k < len && at + k < n; k++) out[at + k] += Math.sin(TAU * f * k / sr) * amp * 0.5 * Math.exp(-k / tau);
    }
  }
  return out;
}

function thunder(out, n, sr, r, at, strength) {
  const brown = brownGen(r), lp = new Biquad().set('lp', 160 + r() * 120, 0.8, sr), lp2 = new Biquad().set('lp', 240, 0.7, sr);
  const crackHp = new Biquad().set('hp', 900, 0.7, sr);
  const len = Math.floor(sr * (5 + r() * 3));
  const bumps = Array.from({ length: 5 + Math.floor(r() * 4) }, () => ({ t: r() * 3.2, a: 0.4 + r() * 0.6, d: 0.6 + r() * 1.6 }));
  for (let k = 0; k < len; k++) {
    const i = (at + k) % n, t = k / sr;
    let env = 0;
    for (const b of bumps) if (t >= b.t) env += b.a * Math.exp(-(t - b.t) / b.d) * Math.min(1, (t - b.t) / 0.08);
    const body = lp2.run(lp.run(brown())) * env * 0.9;
    const crack = t < 0.35 ? crackHp.run(r() * 2 - 1) * 0.25 * Math.exp(-t / 0.1) : 0;
    out[i] += (body + crack) * strength;
  }
}

function waves(n, sr, seed, delay) {
  const r = rng(seed), out = new Float32Array(n);
  const pink = pinkGen(r), brown = brownGen(r);
  // 파도마다 차오름(3~4초) → 부서짐 → 쓸려 나감
  const envRate = 200, m = Math.ceil(n / sr * envRate) + 1, env = new Float32Array(m), wash = new Float32Array(m);
  let t0 = r() * 2;
  const total = n / sr;
  const R = rng(seed ^ 77);
  while (t0 < total + 12) {
    const rise = 3 + R() * 1.5, decay = 2.2 + R() * 1.5, peak = 0.6 + R() * 0.4;
    for (let k = 0; k < m; k++) {
      const t = k / envRate + delay - t0;
      if (t < 0 || t > rise + decay * 5) continue;
      const v = t < rise ? peak * Math.pow(t / rise, 2.2) : peak * Math.exp(-(t - rise) / decay);
      env[k] = Math.max(env[k], v);
      const tw = t - rise - 0.3;
      if (tw > 0) wash[k] = Math.max(wash[k], peak * Math.exp(-tw / 1.6) * Math.min(1, tw / 0.4));
    }
    t0 += 7.5 + R() * 4;
  }
  let a1 = 0, a2 = 0;
  const hp = new Biquad().set('hp', 1800, 0.7, sr);
  for (let i = 0; i < n; i++) {
    const k = i / sr * envRate, k0 = Math.floor(k), f = k - k0;
    const e = env[k0] + (env[k0 + 1] - env[k0]) * f, w = wash[k0] + (wash[k0 + 1] - wash[k0]) * f;
    const fc = 180 + 2600 * Math.pow(e, 1.6);
    const c = Math.exp(-TAU * fc / sr);
    const x = brown() * 0.55 + pink() * 0.45;
    a1 = x + (a1 - x) * c; a2 = a1 + (a2 - a1) * c;
    out[i] = a2 * (0.06 + 0.42 * e) + hp.run(pink()) * 0.13 * w;
  }
  return out;
}

function fire(n, sr, seed) {
  const r = rng(seed), out = new Float32Array(n);
  const brown = brownGen(r), pink = pinkGen(r);
  const lp = new Biquad().set('lp', 170, 0.7, sr), hp = new Biquad().set('hp', 900, 0.7, sr), lp2 = new Biquad().set('lp', 3200, 0.7, sr);
  const fl = smoothRandom(r, n, sr, 4), fl2 = smoothRandom(r, n, sr, 1.2);
  for (let i = 0; i < n; i++) out[i] = lp.run(brown()) * 0.32 * (0.7 + 0.5 * fl[i]) + lp2.run(hp.run(pink())) * 0.05 * (0.4 + fl2[i]);
  // 탁탁 튀는 소리: 몰려서 생긴다
  const dur = n / sr;
  let t = 0;
  while (t < dur) {
    const burst = r() < 0.25;
    t += burst ? 0.02 + r() * 0.08 : -Math.log(1 - r()) / 5;
    if (t >= dur) break;
    const at = Math.floor(t * sr), amp = 0.04 + 0.5 * Math.pow(r(), 3);
    const clicks = 1 + Math.floor(r() * 3);
    for (let c = 0; c < clicks; c++) {
      const st = at + Math.floor(r() * sr * 0.008), len = Math.floor(sr * (0.0004 + r() * 0.0014));
      let prev = 0, prev2 = 0;
      for (let k = 0; k < len && st + k < n; k++) {
        const w = r() * 2 - 1, d1 = w - prev, d2 = d1 - prev2; prev = w; prev2 = d1;
        out[st + k] += d2 * amp * 0.35 * Math.exp(-k / (len / 3));
      }
    }
    if (r() < 0.06) { // 크게 터지는 소리
      const f = 280 + r() * 500, len = Math.floor(sr * 0.05);
      for (let k = 0; k < len && at + k < n; k++) out[at + k] += Math.sin(TAU * f * k / sr) * 0.25 * Math.exp(-k / (sr * 0.012));
    }
  }
  return out;
}

function wind(n, sr, seed) {
  const r = rng(seed), out = new Float32Array(n);
  const pink = pinkGen(r);
  const gust = smoothRandom(r, n, sr, 0.12), fast = smoothRandom(r, n, sr, 0.9);
  const bp = new Biquad(), wh = new Biquad();
  for (let i = 0; i < n; i++) {
    const g = Math.pow(gust[i] * 0.75 + fast[i] * 0.25, 1.3);
    if (i % 128 === 0) { bp.set('bp', 220 + 620 * g, 0.9, sr); wh.set('bp', 650 + 500 * g, 22, sr); }
    const x = pink();
    out[i] = bp.run(x) * (0.15 + 0.75 * g) + wh.run(r() * 2 - 1) * 0.06 * g * g;
  }
  return out;
}

function stream(n, sr, seed) {
  const r = rng(seed), out = new Float32Array(n);
  const pink = pinkGen(r);
  const hp = new Biquad().set('hp', 450, 0.7, sr), lp = new Biquad().set('lp', 4200, 0.7, sr);
  const fl = smoothRandom(r, n, sr, 7);
  for (let i = 0; i < n; i++) out[i] = lp.run(hp.run(pink())) * 0.09 * (0.75 + 0.5 * fl[i]);
  // 물방울(민나르트 거품): 위로 미끄러지는 짧은 사인
  const count = Math.floor(n / sr * 140);
  for (let b = 0; b < count; b++) {
    const at = Math.floor(r() * n), f0 = 450 * Math.pow(5, r()), len = Math.floor(sr * (0.006 + r() * 0.022));
    const amp = 0.006 + 0.08 * Math.pow(r(), 2.5), rise = 0.4 + r() * 0.9;
    let ph = 0;
    for (let k = 0; k < len && at + k < n; k++) {
      const t = k / len;
      ph += TAU * f0 * (1 + rise * t) / sr;
      out[at + k] += Math.sin(ph) * amp * Math.exp(-t * 4) * Math.min(1, k / 20);
    }
  }
  return out;
}

function night(n, sr, seed, side) {
  const r = rng(seed), out = new Float32Array(n);
  const pink = pinkGen(r), lp = new Biquad().set('lp', 700, 0.7, sr);
  for (let i = 0; i < n; i++) out[i] = lp.run(pink()) * 0.035;
  // 귀뚜라미 여러 마리: 3~4번 떠는 소리를 일정한 간격으로
  const R = rng(seed ^ 991);
  const crickets = Array.from({ length: 6 }, () => ({ f: 3900 + R() * 1300, every: 0.32 + R() * 0.5, pulses: 3 + Math.floor(R() * 2), amp: 0.012 + R() * 0.03, pan: R(), off: R() }));
  for (const c of crickets) {
    const g = side === 0 ? 1 - c.pan * 0.8 : 0.2 + c.pan * 0.8;
    const slow = smoothRandom(r, n, sr, 0.07);
    for (let t = c.off; t < n / sr; t += c.every * (0.95 + r() * 0.1)) {
      for (let p = 0; p < c.pulses; p++) {
        const st = Math.floor((t + p * 0.036) * sr), len = Math.floor(sr * 0.017);
        for (let k = 0; k < len && st + k < n; k++) {
          const w = Math.sin(Math.PI * k / len);
          out[st + k] += Math.sin(TAU * c.f * k / sr) * w * w * c.amp * g * (0.4 + 0.6 * slow[st + k]);
        }
      }
    }
  }
  return out;
}

function make(id, sr, seconds) {
  const fade = Math.floor(sr * 2);
  const n = Math.floor(sr * seconds), N = n + fade;
  let L, R;
  const events = [];
  switch (id) {
    case 'white': case 'pink': case 'brown':
      L = noiseColor(id, N, 11); R = noiseColor(id, N, 29); break;
    case 'rain':
      L = rain(N, sr, 3, false); R = rain(N, sr, 7, false); break;
    case 'storm': {
      L = rain(N, sr, 5, true); R = rain(N, sr, 9, true);
      const r = rng(2024);
      for (const t of [seconds * 0.15 + r() * 3, seconds * 0.62 + r() * 4]) {
        const at = Math.floor(t * sr);
        thunder(L, N, sr, rng(Math.floor(t * 1000)), at, 1);
        thunder(R, N, sr, rng(Math.floor(t * 1000)), at + Math.floor(sr * 0.012), 0.95);
        events.push(t);
      }
      break;
    }
    case 'waves':
      L = waves(N, sr, 13, 0); R = waves(N, sr, 13, 0.18); break;
    case 'fire':
      L = fire(N, sr, 17); R = fire(N, sr, 23); break;
    case 'wind':
      L = wind(N, sr, 31); R = wind(N, sr, 37); break;
    case 'stream':
      L = stream(N, sr, 41); R = stream(N, sr, 43); break;
    case 'night':
      L = night(N, sr, 51, 0); R = night(N, sr, 51, 1); break;
    default:
      throw new Error(`모르는 소리: ${id}`);
  }
  const left = loopify(L, n, fade), right = loopify(R, n, fade);
  const envRate = 30;
  return { id, left, right, env: envelopeOf([left, right], n, sr, envRate), envRate, events };
}

self.onmessage = (e) => {
  const { id, sr, seconds } = e.data;
  try {
    const res = make(id, sr, seconds);
    self.postMessage(res, [res.left.buffer, res.right.buffer, res.env.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
