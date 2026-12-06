// 배경 소리(ASMR): 소음 3가지 + 자연의 소리 7가지를 섞어 듣는다. 음악과 따로 켜고 끈다.
// 마지막으로 쓴 묶음(settings.ambient.last)을 남겨, 풍경에서 ASMR을 고르면 그대로 다시 켠다.
//  - 빗소리·천둥 번개·파도·시냇물: 실제 녹음(web/ambient/*.mp3, 출처는 sounds.json). 끝을 앞에 겹쳐 이음매 없이 반복한다.
//  - 나머지: ambient-dsp.js(Web Worker)가 처음 켤 때 한 번 합성한다.
// 재생 방식
//  - 보통: Web Audio(소리마다 AudioBufferSourceNode + gain)
//  - 직접 재생(iOS, 화면이 꺼져도 재생): 켠 소리를 하나로 섞어 WAV로 만들어 <audio loop>로 튼다.
//    iOS는 화면이 꺼지면 Web Audio를 멈추지만 <audio>는 계속 재생한다. 그래서 반복 길이는 모두 120초의 약수.
//    <audio loop>는 끝에서 처음으로 돌아갈 때 잠깐 멈춘다(2026-12-03 사용자: "다시 시작될 때 끊긴다").
//    그래서 같은 섞음을 <audio> 둘(A·B)에 반 바퀴 어긋나게 걸고, 각자 되감기는 자리 앞뒤에서는 소리를 0으로,
//    그동안 다른 쪽이 소리를 맡도록 세기를 미리 곱해 둔다(같은 세기 교차). 화면이 꺼져 스크립트가 멈춰도 이어진다.
//    B에는 A와 똑같은 자리가 아니라 XF_SHIFT초 뒤의 소리를 담는다: 같은 소리 둘을 겹치면 딱 맞을 때 +3 dB,
//    수십 ms 어긋나면 서로 깎여(귀뚜라미처럼 음이 또렷한 소리일수록) "작아졌다 커지는" 구간이 됐다(2026-12-03 사용자).
//    평소에는 A·B가 소리를 반씩(세기 ½씩) 내고, 각자 되감기는 짧은 순간에만 다른 쪽이 혼자 맡는다(2026-12-06 사용자:
//    "fade out 됐다가 fade in, 소리가 아예 없어진다"). 예전처럼 A가 다 내고 B는 A의 되감기 앞뒤 6초만 메우게 하면,
//    B가 멈추거나 2~3초 어긋날 때(화면이 꺼져 맞추는 스크립트가 멈춘 동안 등) 1분마다 소리가 0까지 빠졌다.
//    지금은 얼마나 어긋나도 −3 dB 안쪽이고, 한쪽이 아예 멈춰도 0.3초쯤 짧게 빌 뿐이다.
import { player } from './player.js';
import { store } from './store.js';
import { wavBlob, silentUrl, kv } from './util.js';

export const SOUNDS = [
  { id: 'white', name: '백색 소음', group: 'noise', icon: 'noise', secs: 12 },
  { id: 'pink', name: '분홍 소음', group: 'noise', icon: 'noise', secs: 12 },
  { id: 'brown', name: '갈색 소음', group: 'noise', icon: 'noise', secs: 12 },
  { id: 'rain', name: '빗소리', group: 'nature', icon: 'rain', rec: true },
  { id: 'storm', name: '천둥 번개', group: 'nature', icon: 'storm', rec: true },
  { id: 'waves', name: '파도', group: 'nature', icon: 'wave', rec: true },
  { id: 'fire', name: '장작불', group: 'nature', icon: 'fire', secs: 60 },
  { id: 'wind', name: '바람', group: 'nature', icon: 'wind', secs: 60 },
  { id: 'stream', name: '시냇물', group: 'nature', icon: 'stream', rec: true },
  { id: 'night', name: '여름밤 풀벌레', group: 'nature', icon: 'moon', secs: 30 },
];
export const SOUND = Object.fromEntries(SOUNDS.map((s) => [s.id, s]));
const DIRECT_SR = 44100;
// 직접 재생 교차: 평소 A·B 세기 ½씩. A가 되감기는 자리 앞뒤 XF_QUIET초는 B만, 그 바깥 XF_FADE초 동안 ½로 돌아온다(B 되감기 자리는 반대).
// 짧을수록 한쪽이 멈췄을 때 비는 시간이 짧다. B 내용은 XF_SHIFT초 다른 자리(어긋나도 서로 무관한 소리로 남아 세기 합이 고르다)
const XF_QUIET = 0.15, XF_FADE = 0.35, XF_SHIFT = 0.45;
// 이만큼(초) 넘게 어긋날 때만 B를 옮긴다. 옮기면 그 <audio>가 잠깐 멈춰 소리가 반쯤 확 빠진다. iPad는 옮긴 자리도
// 부정확해 0.25초 문턱이면 1초마다 다시 옮기며 "확확" 출렁였다(2026-12-06 사용자, iPad 빗소리만).
// 1초 어긋남은 되감기 순간(30초에 한 번, 0.5초)만 −3 dB 안쪽이라 옮기는 것보다 덜 들린다
const SYNC_FAR = 1.0;

/** 직접 재생 기록(설정 → 재생 → 배경 소리 기록): 자리 옮김·멈춤·끊김을 최근 80개. iPad에서 소리가 출렁일 때 원인 찾기용 */
export function ambLog(kind, o = {}) {
  try {
    const L = kv.json('sp-amblog', []);
    L.push({ t: Date.now(), kind, ...o });
    kv.set('sp-amblog', JSON.stringify(L.slice(-80)));
  } catch { /* 저장 못 해도 됨 */ }
}
const r2 = (x) => Math.round(x * 100) / 100;
const REC_DIR = new URL('../ambient/', import.meta.url);

/** 끝(fade만큼)을 앞에 같은 세기로 겹쳐 이음매 없는 n개짜리 반복을 만든다 */
function loopify(ch, off, n, fade) {
  const out = new Float32Array(n);
  out.set(ch.subarray(off, off + n));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = ch[off + i] * Math.sin(t * Math.PI / 2) + ch[off + n + i] * Math.cos(t * Math.PI / 2);
  }
  return out;
}

/** 소리 세기(0~1)를 초당 rate번: 화면(파도 높이, 비 굵기)이 소리를 따라가게. smooth초로 부드럽게 */
function envelope(chs, sr, rate, smooth) {
  const n = chs[0].length, hop = Math.floor(sr / rate), m = Math.floor(n / hop), env = new Float32Array(m);
  for (let k = 0; k < m; k++) {
    let sum = 0;
    for (const c of chs) for (let i = k * hop; i < (k + 1) * hop; i += 4) sum += c[i] * c[i];
    env[k] = Math.sqrt(sum / (hop / 4) / chs.length);
  }
  const w = Math.max(1, Math.round(smooth * rate)), out = new Float32Array(m);
  for (let k = 0; k < m; k++) { // 앞뒤로 이어 붙여(반복이니까) 평균
    let sum = 0;
    for (let j = -w; j <= w; j++) sum += env[(k + j + m) % m];
    out[k] = sum / (2 * w + 1);
  }
  const sorted = Array.from(out).sort((a, b) => a - b);
  const lo = sorted[Math.floor(m * 0.05)], hi = sorted[Math.floor(m * 0.98)] || 1;
  for (let k = 0; k < m; k++) out[k] = Math.max(0, Math.min(1, (out[k] - lo) / Math.max(1e-6, hi - lo)));
  return out;
}

function decode(ctx, buf) {
  return new Promise((res, rej) => {
    const p = ctx.decodeAudioData(buf, res, rej); // 옛 Safari는 콜백만
    if (p && p.then) p.then(res, rej);
  });
}

class Ambient extends EventTarget {
  constructor() {
    super();
    this.cache = new Map();   // id → {left, right, env, envRate, events, duration, buffer?}
    this.waiting = new Map(); // id → [resolve, reject][]
    this.voices = new Map();  // id → {data, src?, g?, t0?, off}
    this.loading = new Set();
    this.order = [];          // 켠 차례(마지막 것이 풍경의 주인공)
    this.worker = null;
    this.mixTimer = 0;
  }

  emit(type) { this.dispatchEvent(new CustomEvent(type)); }
  on(type, fn) { this.addEventListener(type, fn); }
  get cfg() { return store.s.settings.ambient; }
  get direct() { return player.direct; }
  vol(id) { return this.cfg.vol[id] ?? 0.6; }
  gainOf(id) { const v = this.vol(id); return v * v * 1.6; }

  ensure() {
    if (this.direct) {
      if (!this.els) {
        // A·B 두 쌍: 다시 섞을 때 새 쌍이 소리를 낸 뒤 옛 쌍을 멈춘다(바꾸는 순간 끊기지 않게).
        // 사용자 동작(이 함수를 부른 누름) 안에서 한 번씩 틀어 iOS 재생 허락을 받아 둔다
        const silent = silentUrl();
        this.els = Array.from({ length: 4 }, () => {
          const el = new Audio();
          el.loop = true;
          el.src = silent;
          el.play().then(() => { if (el.src === silent) el.pause(); }, () => {});
          // 지금 쌍이 저절로 멈추면(iOS가 다른 소리 때문에 멈추는 등) 바로 다시 튼다 — 한쪽만 돌면 되감길 때마다 빈다
          const which = () => { const m = this.mixOn; return m && (el === m.A ? 'A' : el === m.B ? 'B' : null); };
          el.addEventListener('pause', () => {
            const m = this.mixOn, w = which();
            if (!w) return;
            ambLog('pause', { el: w, at: r2(el.currentTime) });
            if (!el.seeking) setTimeout(() => { if (this.mixOn === m && el.paused) el.play().catch(() => {}); }, 100);
          });
          for (const ev of ['waiting', 'stalled']) el.addEventListener(ev, () => { const w = which(); if (w) ambLog(ev, { el: w, at: r2(el.currentTime) }); });
          return el;
        });
        this.pair = 0;
        this.mixTok = 0;
        this.seekLag = 0.05; // 자리를 옮긴 <audio>가 다시 돌기까지 멈추는 시간(초) — 옮긴 뒤 남은 어긋남으로 배운다
        this.lastSeek = null;
      }
      return;
    }
    player.ensureGraph();
    if (this.out) return;
    const ctx = player.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.cfg.master * this.cfg.master;
    const lim = ctx.createDynamicsCompressor(); // 여러 소리를 겹쳐도 찢어지지 않게
    lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.25;
    this.out.connect(lim).connect(player.post);
  }

  get sr() { return this.direct ? DIRECT_SR : player.ctx.sampleRate; }

  /** 녹음 목록(sounds.json): 파일, 반복 길이, 겹침, 천둥 시각, 출처 */
  meta() {
    if (!this.metaP) {
      this.metaP = fetch(new URL('sounds.json', REC_DIR)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`sounds.json ${r.status}`))));
      this.metaP.catch(() => { this.metaP = null; });
    }
    return this.metaP;
  }

  async loadRecording(id) {
    const m = (await this.meta())[id];
    if (!m) throw new Error(`녹음 없음: ${id}`);
    const r = await fetch(new URL(m.file, REC_DIR));
    if (!r.ok) throw new Error(`${m.file} ${r.status}`);
    const buf = await r.arrayBuffer();
    const sr = this.sr;
    // 직접 재생은 44.1 kHz로 섞으니 그 빈도로 풀고, Web Audio는 재생 장치 빈도로 푼다
    const ctx = this.direct ? new OfflineAudioContext(2, 1, sr) : player.ctx;
    const ab = await decode(ctx, buf);
    const n = Math.round(m.loop * sr), off = Math.round(m.pre * sr);
    const fade = Math.max(0, Math.min(Math.round(m.xfade * sr), ab.length - off - n));
    const ch = (i) => ab.getChannelData(Math.min(i, ab.numberOfChannels - 1));
    const left = loopify(ch(0), off, n, fade), right = loopify(ch(1), off, n, fade);
    const envRate = 30;
    return { left, right, env: envelope([left, right], sr, envRate, m.smooth ?? 0.15), envRate, events: m.events || [], duration: n / sr };
  }

  request(id) {
    if (this.cache.has(id)) return Promise.resolve(this.cache.get(id));
    if (SOUND[id].rec) {
      const key = `rec:${id}`;
      if (!this.waiting.has(key)) {
        const p = this.loadRecording(id).then((d) => { this.cache.set(id, d); return d; }).finally(() => this.waiting.delete(key));
        this.waiting.set(key, p);
      }
      return this.waiting.get(key);
    }
    return new Promise((res, rej) => {
      const list = this.waiting.get(id);
      if (list) { list.push([res, rej]); return; }
      this.waiting.set(id, [[res, rej]]);
      if (!this.worker) {
        this.worker = new Worker(new URL('./ambient-dsp.js', import.meta.url));
        this.worker.onmessage = (e) => this.onWorker(e.data);
      }
      this.worker.postMessage({ id, sr: this.sr, seconds: SOUND[id].secs });
    });
  }

  onWorker(d) {
    const cbs = this.waiting.get(d.id) || [];
    this.waiting.delete(d.id);
    if (d.error) { cbs.forEach(([, rej]) => rej(new Error(d.error))); return; }
    const data = { left: d.left, right: d.right, env: d.env, envRate: d.envRate, events: d.events, duration: d.left.length / this.sr };
    this.cache.set(d.id, data);
    cbs.forEach(([res]) => res(data));
  }

  isOn(id) { return this.voices.has(id); }
  isLoading(id) { return this.loading.has(id); }
  active() { return this.order.filter((id) => this.voices.has(id)); }
  primary() { const a = this.active(); return a[a.length - 1] || null; }

  toggle(id) {
    if (this.isOn(id) || this.isLoading(id)) { this.stop(id); return Promise.resolve(); }
    return this.start(id);
  }

  async start(id) {
    this.ensure();
    this.loading.add(id);
    this.emit('change');
    let data;
    try { data = await this.request(id); }
    catch (e) { this.loading.delete(id); this.emit('change'); throw e; }
    if (!this.loading.has(id)) return; // 그새 껐다
    this.loading.delete(id);
    const off = Math.random() * data.duration;
    if (this.direct) {
      this.voices.set(id, { data, off });
    } else {
      const ctx = player.ctx;
      if (!data.buffer) {
        data.buffer = ctx.createBuffer(2, data.left.length, ctx.sampleRate);
        data.buffer.copyToChannel(data.left, 0);
        data.buffer.copyToChannel(data.right, 1);
      }
      const src = ctx.createBufferSource();
      src.buffer = data.buffer;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.out);
      src.start(0, off);
      g.gain.setTargetAtTime(this.gainOf(id), ctx.currentTime, 0.6);
      this.voices.set(id, { src, g, t0: ctx.currentTime - off, data, off });
    }
    this.order = [...this.order.filter((x) => x !== id), id];
    if (this.direct) this.mix(true);
    this.remember(true);
    this.emit('change');
  }

  /** 마지막으로 쓴 묶음을 남긴다. 켤 때는 바로, 몇 개만 끌 때는 남은 묶음이 20초 넘게 이어질 때만
   *  (하나씩 끄다 다 끈 경우 끄기 전 묶음이 남도록) */
  remember(now) {
    clearTimeout(this.lastTimer);
    if (!this.active().length) return;
    const set = () => { if (this.active().length) { this.cfg.last = this.active(); store.save(); } };
    if (now) set();
    else this.lastTimer = setTimeout(set, 20000);
  }

  /** 마지막 묶음 다시 켜기(없으면 빗소리). 사용자 누름 안에서 불러야 iOS에서 소리가 난다 */
  async startLast() {
    const ids = (this.cfg.last || []).filter((id) => SOUND[id]);
    const want = ids.length ? ids : ['rain'];
    await Promise.all(want.map((id) => (this.isOn(id) || this.isLoading(id) ? null : this.start(id))));
    // 불러온 차례가 아니라 원래 켠 차례로(가장 나중 것이 풍경의 주인공)
    this.order = [...this.order.filter((x) => !want.includes(x)), ...want];
    this.remember(true);
    this.emit('change');
  }

  stop(id) {
    this.loading.delete(id);
    const v = this.voices.get(id);
    if (v) {
      if (!this.direct) {
        const now = player.ctx.currentTime;
        v.g.gain.cancelScheduledValues(now);
        v.g.gain.setTargetAtTime(0, now, 0.35);
        v.src.stop(now + 2);
      }
      this.voices.delete(id);
      if (this.direct) this.mix(true);
      this.remember(false);
    }
    this.emit('change');
  }

  stopAll() { for (const id of [...this.voices.keys(), ...this.loading]) this.stop(id); }

  setVolume(id, v) {
    this.cfg.vol[id] = v;
    const voice = this.voices.get(id);
    if (voice && this.direct) this.mix(false);
    else if (voice) voice.g.gain.setTargetAtTime(this.gainOf(id), player.ctx.currentTime, 0.05);
    store.save();
  }

  setMaster(v) {
    this.cfg.master = v;
    if (this.direct) this.mix(false);
    else if (this.out) this.out.gain.setTargetAtTime(v * v, player.ctx.currentTime, 0.05);
    store.save();
  }

  /** 직접 재생: 켠 소리를 하나로 섞어 <audio loop>에 건다(크기를 바꿀 때는 손을 뗀 뒤 한 번만) */
  mix(now) {
    clearTimeout(this.mixTimer);
    this.mixTimer = setTimeout(() => this.mixNow(), now ? 0 : 350);
  }

  mixNow() {
    const act = [...this.voices.entries()];
    const els = this.els;
    if (!els) return;
    if (!act.length) {
      this.mixTok++;
      clearInterval(this.syncTimer);
      const m = this.mixOn;
      this.mixOn = null; // 먼저 비워야 pause 처리기가 다시 틀지 않는다
      for (const el of els) el.pause();
      if (m) m.urls.forEach((u) => URL.revokeObjectURL(u));
      return;
    }
    // 섞은 길이 = 켠 소리 중 가장 긴 반복(모두 120초의 약수라 서로 맞물린다)
    const secs = Math.max(...act.map(([, v]) => Math.round(v.data.duration)));
    const sr = DIRECT_SR, n = secs * sr, L = new Float32Array(n), R = new Float32Array(n);
    const master = this.cfg.master * this.cfg.master;
    for (const [id, v] of act) {
      const g = this.gainOf(id) * master, d = v.data, len = d.left.length, off = Math.floor(v.off * sr) % len;
      for (let i = 0, j = off; i < n; i++, j++) {
        if (j >= len) j -= len;
        L[i] += d.left[j] * g;
        R[i] += d.right[j] * g;
      }
    }
    for (let i = 0; i < n; i++) { L[i] = Math.tanh(L[i]); R[i] = Math.tanh(R[i]); } // 여럿 겹쳐도 찢어지지 않게
    // 이어 듣던 자리(소리마다 반복 길이가 새 길이의 약수라 같은 자리에서 이어진다). A는 거기서 시작해 거기서 되감긴다
    const old = this.mixOn;
    const p0 = Math.floor((((old ? this.mixPos() : 0) % secs) + secs) % secs * sr) % n;
    const half = Math.floor(n / 2), quiet = Math.round(XF_QUIET * sr), fade = Math.round(XF_FADE * sr), shift = Math.round(XF_SHIFT * sr);
    // 섞음 자리 c에서 A의 세기(power): 평소 ½. A가 되감기는 자리(p0) 앞뒤 quiet 동안 0, fade 동안 ½로.
    // B가 되감기는 자리(p0 + half) 앞뒤에서는 반대로 1까지. B 세기 = 1 − A라 둘을 더하면 늘 같은 세기
    // (B 내용은 shift만큼 다른 자리 → A와 서로 무관한 소리라 세기가 그대로 더해진다)
    const ramp = (d) => (d < quiet ? 0 : d < quiet + fade ? Math.sin(((d - quiet) / fade) * Math.PI / 2) ** 2 : 1);
    const dist = (c, at) => { const d0 = (c - at + n) % n; return Math.min(d0, n - d0); };
    const powA = (c) => {
      const da = dist(c, p0), db = dist(c, (p0 + half) % n);
      return da < quiet + fade ? 0.5 * ramp(da) : db < quiet + fade ? 1 - 0.5 * ramp(db) : 0.5;
    };
    const AL = new Float32Array(n), AR = new Float32Array(n), BL = new Float32Array(n), BR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const ca = (p0 + i) % n, ga = Math.sqrt(powA(ca));
      AL[i] = L[ca] * ga; AR[i] = R[ca] * ga;
      const cb = (p0 + half + i) % n, gb = Math.sqrt(Math.max(0, 1 - powA(cb))), cs = (cb + shift) % n;
      BL[i] = L[cs] * gb; BR[i] = R[cs] * gb;
    }
    const urls = [URL.createObjectURL(wavBlob(AL, AR, sr)), URL.createObjectURL(wavBlob(BL, BR, sr))];
    const pair = old ? 1 - old.pair : this.pair;
    const A = els[pair * 2], B = els[pair * 2 + 1];
    A.loop = B.loop = true;
    A.src = urls[0]; B.src = urls[1];
    const tok = ++this.mixTok;
    const ready = (el) => new Promise((res) => {
      if (el.readyState >= 1) { res(); return; }
      el.addEventListener('loadedmetadata', res, { once: true });
      setTimeout(res, 4000);
    });
    // 재생 전에 B를 반 바퀴 자리에 두고, 실제로 옮겨졌는지(seeked) 본 뒤 튼다 — 튼 뒤 옮기면 그동안 B가 끊긴다
    const seekTo = (el, t) => new Promise((res) => {
      try { el.currentTime = t; } catch { res(); return; }
      if (!el.seeking) { res(); return; }
      el.addEventListener('seeked', () => res(), { once: true });
      setTimeout(res, 1500);
    });
    Promise.all([ready(A), ready(B)]).then(() => Promise.all([seekTo(A, 0), seekTo(B, half / sr)])).then(() => {
      if (tok !== this.mixTok) { urls.forEach((u) => URL.revokeObjectURL(u)); return; }
      ambLog('start', { secs, b: r2(B.currentTime), want: r2(half / sr) });
      A.play().catch((e) => ambLog('play-fail', { el: 'A', msg: String(e?.name || e) }));
      B.play().catch((e) => ambLog('play-fail', { el: 'B', msg: String(e?.name || e) }));
      this.mixOn = { A, B, urls, p0: p0 / sr, secs, pair };
      this.pair = pair;
      clearInterval(this.syncTimer);
      this.syncTimer = setInterval(() => this.syncPair(), 1000);
      // 둘이 돌기 시작하면 옛 쌍을 멈춘다(새 쌍만으로 늘 소리가 다 난다 — 어긋나도 −3 dB 안쪽).
      // 시작할 때 잔 어긋남은 맞추지 않는다: <audio>는 자리를 옮길 때마다 잠깐 멈춰, 여러 번 옮기면 소리가
      // 1초에 두어 번 출렁였다(2026-12-06 사용자: "처음 틀면 1초에 두 번 정도씩 커졌다 작아졌다"). 0.1초 어긋남은 1 dB 안쪽.
      // B가 아예 엉뚱한 자리일 때만(iOS가 재생 전 자리 옮기기를 무시 → 두 쪽 되감기가 겹침) B를 한 번 옮긴다.
      let done = !old, tries = 0, lastA = -1, lastB = -1;
      const stopOld = () => {
        if (done) return;
        done = true;
        if (this.mixOn?.A !== old.A) { old.A.pause(); old.B.pause(); }
        old.urls.forEach((u) => URL.revokeObjectURL(u));
      };
      const align = () => {
        if (tok !== this.mixTok) { // 더 새 섞음이 그 자리를 넘겨받음
          if (!done) { done = true; old.urls.forEach((u) => URL.revokeObjectURL(u)); }
          return;
        }
        if (++tries > 60) { stopOld(); return; }
        // play()를 부르면 소리가 나기 전에 paused가 false가 된다 → 두 쪽 시각이 실제로 흐르기 시작한 뒤에 잰다
        const a = A.currentTime, bt = B.currentTime, moving = a !== lastA && bt !== lastB && lastA >= 0;
        lastA = a; lastB = bt;
        if (!A.paused && !B.paused && moving && a > 0.03) {
          stopOld();
          const d = this.pairDrift();
          ambLog('aligned', { d: r2(d) });
          if (Math.abs(d) > SYNC_FAR) this.resyncB(d);
          return; // 나머지는 1초 점검이 둘 다 절반씩 내는 구간에서 맞춘다
        }
        setTimeout(align, 50);
      };
      setTimeout(align, 50);
    });
  }

  /** 직접 재생: B가 A보다 반 바퀴 앞인지(초, 0이면 딱 맞음) */
  pairDrift() {
    const m = this.mixOn;
    if (!m) return 0;
    const n = m.secs, want = (m.A.currentTime + n / 2) % n;
    let d = (((m.B.currentTime - want) % n) + n) % n;
    if (d > n / 2) d -= n;
    return d;
  }
  resyncB(d) {
    const m = this.mixOn;
    if (!m) return;
    ambLog('seek-B', { d: r2(d ?? this.pairDrift()), lag: r2(this.seekLag) });
    try { m.B.currentTime = (m.A.currentTime + m.secs / 2 + this.seekLag) % m.secs; this.lastSeek = 'B'; this.lastSeekAt = m.A.currentTime; } catch { /* 아직 못 옮김 */ }
  }
  /** 옮긴 뒤 처음 잰 어긋남 d로 seekLag를 고친다(A를 옮겼는데 d>0 = A가 더 늦음 → 더 보탬, B를 옮겼는데 d<0 = B가 더 늦음 → 더 보탬) */
  learnSeek(d) {
    if (!this.lastSeek) return;
    // 그사이 A나 B가 되감겼으면(되감김 틈이 섞여 있음) 배우지 않는다. B는 A가 반 바퀴 자리를 지날 때 되감긴다
    const m = this.mixOn, h = m.secs / 2, a = m.A.currentTime, at = this.lastSeekAt;
    const wrapped = a < at || (at < h) !== (a < h);
    if (!wrapped && Math.abs(d) < 0.3) this.seekLag = Math.min(0.3, Math.max(0, this.seekLag + (this.lastSeek === 'A' ? d : -d)));
    this.lastSeek = null;
  }

  /** 1초마다: A·B가 반 바퀴 어긋남을 지키는지 본다. 되감을 때마다 생기는 틈이 쌓이거나 처음 자리 옮기기가 먹지 않으면
   *  되감기 앞뒤에서 넘겨받는 쪽이 제때 커지지 않아 잠깐 −3 dB까지 작아진다. 어긋났으면 둘 다 절반씩 내는 구간에서
   *  B를 옮겨 맞춘다(옮기는 동안 B가 잠깐 멈춰도 A가 절반을 낸다). 멈춘 쪽은 다시 튼다. */
  syncPair() {
    const m = this.mixOn;
    if (!m || m.A.paused && m.B.paused) return;
    if (m.A.paused) m.A.play().catch(() => {});
    if (m.B.paused) m.B.play().catch(() => {});
    // 둘 다 절반씩 내는 구간(어느 쪽 되감기 자리에서도 교차 구간 + 0.5초 넘게 떨어짐)에서만 옮긴다
    const n = m.secs, a = m.A.currentTime, edge = XF_QUIET + XF_FADE + 0.5;
    if (Math.min(a, n - a) <= edge || Math.abs(a - n / 2) <= edge) return;
    const d = this.pairDrift();
    this.learnSeek(d);
    if (Math.abs(d) > SYNC_FAR) this.resyncB(d);
  }

  /** 직접 재생: 지금 섞음 안에서 듣고 있는 자리(초) */
  mixPos() {
    const m = this.mixOn;
    if (!m) return 0;
    return (m.p0 + (m.A.currentTime || 0)) % m.secs;
  }

  /** 반복 버퍼 안의 지금 위치(초) */
  pos(v) {
    const d = v.data;
    const t = this.direct ? this.mixPos() + v.off : player.ctx.currentTime - v.t0;
    return ((t % d.duration) + d.duration) % d.duration;
  }

  /** 지금 들리는 세기(0~1, 소리 모양만, 볼륨 무관) — 풍경 그림이 소리에 맞춰 움직이게 */
  level(id) {
    const v = this.voices.get(id);
    if (!v) return 0;
    const d = v.data;
    return d.env[Math.min(d.env.length - 1, Math.floor(this.pos(v) * d.envRate))] || 0;
  }

  /** 반복 버퍼 안의 지금 위치와 일(천둥) 시각 */
  timeline(id) {
    const v = this.voices.get(id);
    if (!v) return null;
    return { pos: this.pos(v), duration: v.data.duration, events: v.data.events };
  }
}

export const ambient = new Ambient();
