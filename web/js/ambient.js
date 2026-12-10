// 배경 소리(ASMR): 소음 3가지 + 자연의 소리 7가지를 섞어 듣는다. 음악과 따로 켜고 끈다.
// 마지막으로 쓴 묶음(settings.ambient.last)을 남겨, 풍경에서 ASMR을 고르면 그대로 다시 켠다.
//  - 빗소리·천둥 번개·파도·시냇물: 실제 녹음(web/ambient/*.mp3, 출처는 sounds.json). 끝을 앞에 겹쳐 이음매 없이 반복한다.
//  - 나머지: ambient-dsp.js(Web Worker)가 처음 켤 때 한 번 합성한다.
// 재생 방식
//  - 보통: Web Audio(소리마다 AudioBufferSourceNode + gain)
//  - 직접 재생(iOS, 화면이 꺼져도 재생): 켠 소리를 하나로 섞어 WAV로 만들어 <audio loop>로 튼다.
//    iOS는 화면이 꺼지면 Web Audio를 멈추지만 <audio>는 계속 재생한다. 그래서 반복 길이는 모두 120초의 약수.
//    <audio loop>는 끝에서 처음으로 돌아갈 때 잠깐 멈춘다(2026-12-03 사용자: "다시 시작될 때 끊긴다").
//    그래서 같은 섞음을 <audio> 둘(A·B)에 반 바퀴 어긋나게 건다. A가 소리를 혼자 다 내고, A가 되감기는 짧은 순간
//    (앞뒤 XF_QUIET + XF_FADE초, 1분에 한 번)에만 B가 같은 자리의 소리를 넘겨받는다. B는 그 밖에는 무음이다.
//    (2026-12-10 사용자: "ASMR 음원 두 개가 약간의 차이를 두고 재생된 것처럼, delay가 걸린 것처럼" — 예전에는
//    A·B가 늘 반씩 내고 B에는 0.45초 뒤의 소리를 담아 파도·장작불이 두 번씩 들렸고, B가 1초 안쪽으로 어긋나면
//    고르게 나야 할 소음이 되감기마다 커졌다 작아졌다.)
//    B가 무음인 동안에는 B의 자리를 마음대로 옮기고 빠르기(playbackRate)를 조금 바꿔 A에 맞춰도 들리지 않는다 →
//    1초 넘게 어긋나면 옮기고, 그 안쪽은 빠르기로 수 ms까지 맞춘다(iPad는 자리 옮기기가 부정확해 옮기기만으로는
//    못 맞췄다). 화면이 꺼져 스크립트가 멈추면 빠르기를 1로 되돌려 두고, 그동안은 두 쪽 되감김 틈 차이만큼만 어긋난다.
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
// 직접 재생 교차: A가 되감기는 자리 앞뒤 XF_QUIET초는 B만(되감김 틈이 여기 든다), 그 바깥 XF_FADE초 동안 A로 넘어온다.
const XF_QUIET = 0.25, XF_FADE = 0.4, XF_GAP = 0.06;
// 섞음 길이 최소값(초): 되감기(= 넘겨주기)가 1분에 한 번만 있게. 소음(12초 반복)도 60초로 이어 붙인다. 120의 약수
const MIX_MIN = 60;
// 새로 섞을 때 A를 이 자리(초)에서 시작한다: 되감기 교차에서 멀리, A 혼자 소리를 다 내는 곳
const START_AT = 2.0;
// B 맞추기: SYNC_FAR초 넘게 어긋나면 자리를 옮기고, SYNC_FINE초 넘으면 빠르기로 당긴다(SYNC_TAU초에 걸쳐, 최대 ±SYNC_RATE)
const SYNC_FAR = 1.0, SYNC_FINE = 0.008, SYNC_TAU = 1.5, SYNC_RATE = 0.25;
// B가 A보다 이만큼(초) 앞선 소리를 내게 맞춘다(교차 동안 둘이 서로 무관한 소리가 되게 — 위 교차 설명)
const SYNC_AHEAD = 0.025;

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
        // B 자리(홀수 번째)는 빠르기로 맞추므로 음높이 보정을 끈다(무음일 때만 바꾸니 들리지 않고, 계산이 가볍다)
        for (const el of [this.els[1], this.els[3]]) { el.preservesPitch = false; el.webkitPreservesPitch = false; }
        this.pair = 0;
        this.mixTok = 0;
        // 화면이 꺼지면 스크립트가 멈출 수 있다 → B 빠르기를 1로 돌려 둔다(바뀐 채 멈추면 계속 벌어진다)
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.rateB(1); });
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
    // 섞은 길이 = 켠 소리 중 가장 긴 반복, 적어도 MIX_MIN초(모두 120초의 약수라 서로 맞물린다)
    const secs = Math.max(MIX_MIN, ...act.map(([, v]) => Math.round(v.data.duration)));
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
    // 이어 듣던 자리(소리마다 반복 길이가 새 길이의 약수라 같은 자리에서 이어진다). A는 START_AT초에서 그 자리를 낸다
    const old = this.mixOn;
    const cont = old ? this.mixPos() : 0;
    const p0s = ((cont - START_AT) % secs + secs) % secs, p0 = Math.floor(p0s * sr) % n;
    const half = Math.floor(n / 2), quiet = Math.round(XF_QUIET * sr), fade = Math.round(XF_FADE * sr);
    // A 파일 자리 t(표본)에서 넘겨받기 정도 u(0~1): 되감기는 자리(t = 0 = n) 앞뒤 quiet 동안 0, fade 동안 1로, 나머지 1.
    // B 파일 자리 i는 A 파일 자리 (i + half)와 같은 소리를 담는다(B 시각 = A 시각 − half일 때 같은 소리, pairDrift).
    // 같은 세기 교차(A = sin, B = cos). B는 일부러 SYNC_AHEAD초(25 ms) 앞선 자리에 맞춘다: 딱 맞으면 같은 소리가 겹쳐
    // 교차 가운데서 +3 dB(갈색 소음처럼 낮은 소리는 몇 ms 어긋나도 그렇다), 25 ms면 서로 무관한 소리라 세기 합이 고르고
    // 메아리로 들리기엔 짧다(0.4초 교차 동안만). 실제 파일로 재 보니 되감기 앞뒤 0.1초 창 −0.8/+0.5 dB 안쪽(amb_direct_check.py)
    const uA = (t) => {
      const d = Math.min(t, n - t);
      return d < quiet ? 0 : d < quiet + fade ? (d - quiet) / fade : 1;
    };
    const xf = (u) => Math.sin(u * Math.PI / 2);
    const AL = new Float32Array(n), AR = new Float32Array(n), BL = new Float32Array(n), BR = new Float32Array(n);
    const edge = quiet + fade;
    for (let t = 0; t < n; t++) {
      const ca = (p0 + t) % n, ga = xf(uA(t));
      AL[t] = L[ca] * ga; AR[t] = R[ca] * ga;
    }
    // B는 A 자리 −edge ~ +edge(되감기 앞뒤)에 맞는 곳만 채운다. 나머지는 0(무음).
    // A는 되감길 때 잠깐 멈춰(Chrome 약 0.08초, iOS 수십 ms) 그 뒤로 그만큼 늦게 돈다 → B는 되감기 뒤쪽에서 XF_GAP초 늦게 빠진다
    const gap = Math.round(XF_GAP * sr);
    for (let k = -edge; k <= edge + gap; k++) {
      const i = (k - half + 2 * n) % n, t = (k + n) % n, u = k < 0 ? uA(t) : k < gap ? 0 : uA(k - gap);
      const gb = xf(1 - u), cb = (p0 + t) % n;
      BL[i] = L[cb] * gb; BR[i] = R[cb] * gb;
    }
    const urls = [URL.createObjectURL(wavBlob(AL, AR, sr)), URL.createObjectURL(wavBlob(BL, BR, sr))];
    const pair = old ? 1 - old.pair : this.pair;
    const A = els[pair * 2], B = els[pair * 2 + 1];
    A.loop = B.loop = true;
    A.src = urls[0]; B.src = urls[1];
    B.playbackRate = 1;
    const tok = ++this.mixTok;
    const hs = half / sr;
    const ready = (el) => new Promise((res) => {
      if (el.readyState >= 1) { res(); return; }
      el.addEventListener('loadedmetadata', res, { once: true });
      setTimeout(res, 4000);
    });
    // 재생 전에 A는 START_AT, B는 그와 같은 소리 자리(반 바퀴 뒤)로. B는 이때 무음이라 빗나가도 나중에 맞추면 된다
    const seekTo = (el, t) => new Promise((res) => {
      try { el.currentTime = t; } catch { res(); return; }
      if (!el.seeking) { res(); return; }
      el.addEventListener('seeked', () => res(), { once: true });
      setTimeout(res, 1500);
    });
    const bAt = (START_AT - hs + SYNC_AHEAD + secs) % secs;
    Promise.all([ready(A), ready(B)]).then(() => Promise.all([seekTo(A, START_AT), seekTo(B, bAt)])).then(() => {
      if (tok !== this.mixTok) { urls.forEach((u) => URL.revokeObjectURL(u)); return; }
      ambLog('start', { secs, a: r2(A.currentTime), b: r2(B.currentTime), want: r2(bAt) });
      A.play().catch((e) => ambLog('play-fail', { el: 'A', msg: String(e?.name || e) }));
      B.play().catch((e) => ambLog('play-fail', { el: 'B', msg: String(e?.name || e) }));
      this.mixOn = { A, B, urls, p0: p0s, secs, pair, hs };
      this.pair = pair;
      clearInterval(this.syncTimer);
      this.syncTimer = setInterval(() => this.syncPair(), 500);
      // 새 A가 돌기 시작하면(A 혼자 다 내는 자리) 옛 쌍을 멈춘다. iOS는 소리 크기를 못 바꿔 겹쳐 넘길 수 없다
      let done = !old, tries = 0, lastA = -1;
      const stopOld = () => {
        if (done) return;
        done = true;
        if (this.mixOn?.A !== old.A) { old.A.pause(); old.B.pause(); old.B.playbackRate = 1; }
        old.urls.forEach((u) => URL.revokeObjectURL(u));
      };
      const watch = () => {
        if (tok !== this.mixTok) { // 더 새 섞음이 그 자리를 넘겨받음
          if (!done) { done = true; old.urls.forEach((u) => URL.revokeObjectURL(u)); }
          return;
        }
        if (++tries > 60) { stopOld(); return; }
        // play()를 부르면 소리가 나기 전에 paused가 false가 된다 → A 시각이 실제로 흐르기 시작한 뒤에
        const a = A.currentTime, moving = lastA >= 0 && a !== lastA;
        lastA = a;
        if (!A.paused && moving && a > edge / sr && a < secs - edge / sr) {
          stopOld();
          ambLog('aligned', { a: r2(a), d: r2(this.pairDrift()) });
          return; // B는 무음인 동안 syncPair가 맞춘다
        }
        setTimeout(watch, 50);
      };
      setTimeout(watch, 50);
    });
  }

  /** 직접 재생: B가 맞출 자리(A와 같은 소리 + SYNC_AHEAD)보다 몇 초 앞인지(0이면 딱 맞음) */
  pairDrift() {
    const m = this.mixOn;
    if (!m) return 0;
    const n = m.secs, want = (m.A.currentTime - m.hs + SYNC_AHEAD + n) % n;
    let d = (((m.B.currentTime - want) % n) + n) % n;
    if (d > n / 2) d -= n;
    return d;
  }

  /** B 빠르기(무음일 때만 1이 아닌 값) */
  rateB(r) {
    const B = this.mixOn?.B;
    if (B && B.playbackRate !== r) { try { B.playbackRate = r; } catch { /* 못 바꾸는 기기 */ } }
  }

  /** 0.5초마다: B가 A와 같은 소리 자리에 있는지 본다. B는 A가 되감기는 앞뒤 짧은 동안만 소리를 내므로,
   *  그 밖(무음)에서는 자리를 옮기거나 빠르기를 바꿔도 들리지 않는다. 멈춘 쪽은 다시 튼다. */
  syncPair() {
    const m = this.mixOn;
    if (!m || m.A.paused && m.B.paused) return;
    if (m.A.paused) m.A.play().catch(() => {});
    if (m.B.paused) m.B.play().catch(() => {});
    const n = m.secs, a = m.A.currentTime, edge = XF_QUIET + XF_FADE;
    // B가 소리를 내는 자리(A 되감기 앞 edge + 여유 2초 ~ 뒤 edge + 0.3초), B 자신이 되감기는 자리(A가 반 바퀴) 근처는 건드리지 않는다
    if (a < edge + XF_GAP + 0.3 || a > n - edge - 2 || Math.abs(a - m.hs) < 0.4 || document.hidden) { this.rateB(1); return; }
    const d = this.pairDrift();
    if (Math.abs(d) > SYNC_FAR) {
      this.rateB(1);
      ambLog('seek-B', { d: r2(d) });
      try { m.B.currentTime = (a - m.hs + SYNC_AHEAD + 0.05 + n) % n; } catch { /* 아직 못 옮김 */ }
    } else if (Math.abs(d) > SYNC_FINE) {
      // B가 앞서면(d > 0) 느리게, 뒤지면 빠르게. SYNC_TAU초에 걸쳐 따라잡는다
      const r = 1 - Math.max(-SYNC_RATE, Math.min(SYNC_RATE, d / SYNC_TAU));
      if (Math.abs(d) > 0.05 && m.B.playbackRate === 1) ambLog('nudge-B', { d: r2(d) });
      this.rateB(Math.round(r * 1000) / 1000);
    } else this.rateB(1);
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
