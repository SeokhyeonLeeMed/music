// 직접 재생(iOS)용 소리 분석. iOS에서는 화면이 꺼져도 재생되게 <audio>를 Web Audio에 잇지 않아 AnalyserNode로 잴 수가 없다.
// 그래서 곡 파일을 한 번 받아 풀고(OfflineAudioContext — 소리를 내지 않아 iOS에서도 된다) 1/30초마다
// AnalyserNode와 같은 방식(Blackman 창, −100~−30 dB → 0~255)의 스펙트럼과 세기(RMS)를 미리 계산해 둔다.
// 화면은 재생 위치에 맞는 칸을 꺼내 쓴다(player.js의 offline).
const SR = 22050, FFT = 512, FPS = 30, BINS = 257; // 0~11 kHz 전부(모던 막대가 약 12 kHz까지 쓰므로 반만 두면 끝 막대 6개가 늘 0이었다)
const cache = new Map(); // src → Promise<data>  (최근 3곡)
let worker = null;

function decode(buf) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Ctx(1, SR, SR);
  return new Promise((res, rej) => {
    const p = ctx.decodeAudioData(buf, res, rej); // 옛 Safari는 콜백만
    if (p && p.then) p.then(res, rej);
  });
}

function runWorker(mono) {
  if (!worker) worker = new Worker(new URL('./spectro-worker.js', import.meta.url));
  return new Promise((res, rej) => {
    const id = Math.random();
    const on = (e) => {
      if (e.data.id !== id) return;
      worker.removeEventListener('message', on);
      e.data.error ? rej(new Error(e.data.error)) : res(e.data);
    };
    worker.addEventListener('message', on);
    worker.postMessage({ id, mono, sr: SR, fft: FFT, fps: FPS, bins: BINS }, [mono.buffer]);
  });
}

/** src(주소·blob 주소)를 분석 → { fps, frames, bins: Uint8Array(frames×257), rmsL·rmsR: Float32Array(frames) } */
export function analyze(src) {
  if (cache.has(src)) return cache.get(src);
  const job = (async () => {
    const buf = await (await fetch(src)).arrayBuffer();
    const ab = await decode(buf);
    const n = ab.length, ch = ab.numberOfChannels;
    const mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
      const d = ab.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / ch;
    }
    // 카세트의 L·R 바늘용 세기: 두 채널을 따로 잰다(모노 파일은 양쪽이 같다)
    const hop = SR / FPS, frames = Math.max(1, Math.floor(n / hop));
    const rms = [0, 1].map((c) => { const d = ab.getChannelData(Math.min(c, ch - 1)), o = new Float32Array(frames); for (let f = 0; f < frames; f++) { const a = Math.max(0, Math.floor(f * hop + hop / 2 - FFT / 2)), b = Math.min(n, a + FFT); let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; o[f] = Math.sqrt(s / Math.max(1, b - a)); } return o; });
    const r = await runWorker(mono);
    return { fps: FPS, frames: Math.min(frames, r.frames), bins: r.bins, rmsL: rms[0], rmsR: rms[1], binCount: BINS };
  })();
  cache.set(src, job);
  job.catch(() => cache.delete(src));
  while (cache.size > 3) cache.delete(cache.keys().next().value);
  return job;
}
