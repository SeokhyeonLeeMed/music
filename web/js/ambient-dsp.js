// 배경 소리 합성기(Web Worker). 녹음 파일 없이 소리를 계산해 이음매 없는 반복 버퍼를 만든다.
// 지금 여기서 만드는 것은 잡음(백색·핑크·브라운)뿐이다. 나머지는 모두 실제 녹음이다 — ambient.js, web/ambient/
// 받는 것: {id, sr, seconds}  돌려주는 것: {id, left, right, env, envRate, events}
//   env   : 소리 세기(0~1)를 초당 envRate번 적은 것 — 화면(파도 높이, 불빛 깜빡임)이 소리에 맞춰 움직이게
//   events: 천둥처럼 한 번씩 일어나는 일의 시각(초) — 번개를 천둥보다 조금 먼저 번쩍이게

const TAU = Math.PI * 2;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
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
  // 세 소음의 귀에 들리는 크기를 빗소리(−27 LUFS)와 같게(Zwicker 크기 ISO 532-1, −27 LUFS = 60 dB SPL로 보고 잼:
  // 셋 다 10.6 sone). 2026-12-10 사용자: "백색·분홍·갈색 소음의 소리 크기가 균일하지 않음" — 예전 값(0.22·0.6·0.55)은
  // 백색 −11.8·분홍 −16.2·갈색 −17.9 LUFS로 서로 6 dB, 빗소리보다 9~15 dB 컸다
  const amp = kind === 'white' ? 0.079 : kind === 'pink' ? 0.208 : 0.2576;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = g() * amp;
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
