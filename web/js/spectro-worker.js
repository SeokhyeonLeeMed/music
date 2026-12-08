// spectro.js의 계산: 1/fps초마다 fft점 스펙트럼(AnalyserNode 방식)과 RMS
function fftMag(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

self.onmessage = (e) => {
  const { id, mono, sr, fft, fps, bins } = e.data;
  try {
    const hop = sr / fps;
    const frames = Math.max(1, Math.floor(mono.length / hop));
    const out = new Uint8Array(frames * bins);
    const rms = new Float32Array(frames);
    const win = new Float32Array(fft);
    for (let i = 0; i < fft; i++) win[i] = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / fft) + 0.08 * Math.cos((4 * Math.PI * i) / fft); // Blackman
    const re = new Float32Array(fft), im = new Float32Array(fft), smooth = new Float32Array(bins);
    const K = 0.6; // AnalyserNode smoothingTimeConstant 0.78을 60 fps에서 쓰던 것 ≈ 30 fps에서 0.6
    for (let f = 0; f < frames; f++) {
      const c = Math.floor(f * hop + hop / 2), s0 = c - fft / 2;
      let sq = 0;
      for (let i = 0; i < fft; i++) {
        const v = s0 + i >= 0 && s0 + i < mono.length ? mono[s0 + i] : 0;
        re[i] = v * win[i]; im[i] = 0; sq += v * v;
      }
      rms[f] = Math.sqrt(sq / fft);
      fftMag(re, im);
      for (let k = 0; k < bins; k++) {
        const mag = Math.hypot(re[k], im[k]) / fft;
        smooth[k] = K * smooth[k] + (1 - K) * mag;
        const db = 20 * Math.log10(smooth[k] + 1e-12);
        out[f * bins + k] = Math.max(0, Math.min(255, Math.round(((db + 100) / 70) * 255)));
      }
    }
    self.postMessage({ id, frames, bins: out, rms }, [out.buffer, rms.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
