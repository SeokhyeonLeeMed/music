// 배경 소리(ASMR): 소음 3가지 + 자연의 소리 7가지를 섞어 듣는다. 음악과 따로 켜고 끈다.
// 마지막으로 쓴 묶음(settings.ambient.last)을 남겨, 풍경에서 ASMR을 고르면 그대로 다시 켠다.
//  - 빗소리·천둥 번개·파도·시냇물: 실제 녹음(web/ambient/*.mp3, 출처는 sounds.json). 끝을 앞에 겹쳐 이음매 없이 반복한다.
//  - 나머지: ambient-dsp.js(Web Worker)가 처음 켤 때 한 번 합성한다.
// 재생 방식
//  - 보통: Web Audio(소리마다 AudioBufferSourceNode + gain)
//  - 직접 재생(iOS, 화면이 꺼져도 재생): 켠 소리를 하나로 섞어 WAV로 만들어 <audio loop>로 튼다.
//    iOS는 화면이 꺼지면 Web Audio를 멈추지만 <audio>는 계속 재생한다. 그래서 반복 길이는 모두 120초의 약수.
//    <audio loop>는 끝에서 처음으로 돌아갈 때 잠깐 멈춘다(2026-12-03 사용자: "다시 시작될 때 끊긴다").
//    그래서 같은 섞음을 <audio> 둘(A·B)에 반 바퀴 어긋나게 건다. A가 소리를 혼자 다 내고, A가 되감기는 동안
//    (앞뒤 XF_QUIET + XF_FADE초, 1분에 한 번)에만 B가 넘겨받는다. B는 그 밖에는 무음이다.
//    B에는 같은 섞음의 XF_OFFSET(18)초 떨어진 부분을 담는다 — 넘겨주는 동안 A·B가 서로 다른 부분이라 같은 소리가 두 번
//    들리지 않고(메아리·딜레이 없음), 세기(제곱)를 곧게 넘겨 둘이 얼마나 어긋나든 세기 합이 거의 그대로다.
//    지난 방식들(모두 실제 기기에서 사용자 지적):
//    - 12-06: A·B가 늘 반씩 + B는 0.45초 뒤 소리 → 파도·장작불이 두 번씩(딜레이처럼) 들렸다(12-10 지적).
//    - 12-10: B에 같은 자리 소리를 담고 넘겨주기를 0.4초로 짧게 → 둘이 수 ms까지 맞아야 했다. 0.3초 어긋나면 −12 dB,
//      0.6초를 넘으면 1분마다 소리가 완전히 사라졌다(12-11 지적: 시냇물·빗소리·백색 소음). 화면이 꺼진 동안은 맞추지도 않아
//      되감김 틈 차이만큼 계속 벌어졌다. 흉내 확인은 ±0.08초만 봐서 놓쳤다.
//    B가 무음인 동안에는 B의 자리를 옮기거나 빠르기(playbackRate)를 바꿔도 들리지 않는다 → 1초 넘게 어긋나면 옮기고,
//    그 안쪽은 빠르기로 당긴다(iPad는 자리 옮기기가 0.3~0.6초 빗나간다). 화면이 꺼진 동안은 빠르기를 1로 두고
//    (스크립트가 멈추면 바뀐 빠르기가 남는다) 크게 어긋날 때만 옮긴다.
//  - 이어 틀기(2026-12-12부터 기본, 'stream'): 위 A·B 방식도 실제 iPad에서 B가 0초에 멈춘 채(멈춤 표시 없이 시각 0, 자리를 옮겨도
//    0으로 돌아옴) 다시 돌지 않아 1~2분마다 A의 무음 구간이 그대로 들렸다(12-12 사용자 기록). 원인이 B의 되감기·자리 옮기기·blob
//    읽기·빠르기 중 무엇이든 피하도록, 이제 되감기 자체를 없앤다: 섞은 한 바퀴를 서비스 워커(sw.js)에 넘기면 그 바퀴를 이어 붙인
//    약 3.4시간짜리 WAV를 amb/<id>.wav로 내주고, <audio> 하나가 처음부터 끝까지 그대로 돈다(자리 옮기기·빠르기 바꾸기 없음).
//    서비스 워커를 못 쓰면 A·B('pair'), A·B에서 B가 죽으면 한 바퀴 WAV 하나를 <audio loop>로('solo', 되감김 틈만 남음).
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
// 직접 재생 교차: A가 되감기는 자리 앞뒤 XF_QUIET초는 B만(되감김 틈이 여기 든다), 그 바깥 XF_FADE초 동안 세기(제곱)가
// 곧게 A로 넘어온다(A² + B² = 1). B가 d초 어긋나도 세기 합은 1 ± d/XF_FADE 안(1초 어긋나도 −2 dB 안쪽).
// XF_GAP: A가 되감길 때 멈추는 틈(Chrome 약 0.06초) — B는 되감기 뒤쪽에서 그만큼 늦게 빠진다.
const XF_QUIET = 0.3, XF_FADE = 2.5, XF_GAP = 0.06;
// B에 담는 소리는 A보다 XF_OFFSET초 뒤 부분. 넘겨주는 동안(2 × (XF_QUIET + XF_FADE) = 5.6초) A·B가 같은 소리를 내지 않으려면
// 소리마다 반복 길이(소음 12, 풀벌레 30, 나머지 60·120초)로 나눈 나머지가 양쪽으로 5.6초보다 멀어야 한다: 18 → 6·18·18·18초
const XF_OFFSET = 18;
// 섞음 길이 최소값(초): 되감기(= 넘겨주기)가 1분에 한 번만 있게. 소음(12초 반복)도 60초로 이어 붙인다. 120의 약수
const MIX_MIN = 60;
// 새로 섞을 때 A를 이 자리(초)에서 시작한다: 되감기 교차(앞뒤 2.8초)에서 멀리, A 혼자 소리를 다 내는 곳
const START_AT = 3.5;
// B 맞추기: SYNC_FAR초 넘게 어긋나면 자리를 옮기고, SYNC_FINE초 넘으면 빠르기로 당긴다(SYNC_TAU초에 걸쳐, 최대 ±SYNC_RATE).
// 화면이 꺼진 동안은 SYNC_HIDDEN초 넘게 어긋날 때만 옮긴다(빠르기는 1)
const SYNC_FAR = 1.0, SYNC_FINE = 0.02, SYNC_TAU = 1.5, SYNC_RATE = 0.25, SYNC_HIDDEN = 0.8;

/** 직접 재생 기록(설정 → 재생 → 배경 소리 기록): 틀기·자리 옮김·멈춤·끊김을 최근 150개. iPad에서 소리가 출렁일 때 원인 찾기용 */
export function ambLog(kind, o = {}) {
  try {
    const L = kv.json('sp-amblog', []);
    L.push({ t: Date.now(), kind, ...o });
    kv.set('sp-amblog', JSON.stringify(L.slice(-150)));
  } catch { /* 저장 못 해도 됨 */ }
}
const r2 = (x) => Math.round(x * 100) / 100;
const REC_DIR = new URL('../ambient/', import.meta.url);
const s16 = (x) => (x >= 1 ? 32767 : x <= -1 ? -32767 : Math.round(x * 32767));
const MODES = ['stream', 'pair', 'solo'];

/** 서비스 워커가 이 화면을 맡고 있는가(처음 등록한 직후면 맡을 때까지 잠깐 기다린다) */
async function swReady() {
  const sw = navigator.serviceWorker;
  if (!sw || !window.isSecureContext) return false;
  if (sw.controller) return true;
  const reg = await sw.getRegistration().catch(() => null);
  if (!reg) return false;
  return new Promise((res) => {
    const t = setTimeout(() => res(!!sw.controller), 2500);
    sw.addEventListener('controllerchange', () => { clearTimeout(t); res(true); }, { once: true });
  });
}
/** 섞은 한 바퀴(16비트 스테레오)를 서비스 워커에 넘긴다. 받았다는 답이 오면 true */
function swPut(id, sr, buf) {
  const c = navigator.serviceWorker?.controller;
  if (!c) return Promise.resolve(false);
  return new Promise((res) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => res(false), 4000);
    ch.port1.onmessage = (e) => { clearTimeout(t); res(!!e.data?.ok); };
    try { c.postMessage({ type: 'amb-put', id, sr, pcm: buf }, [ch.port2, buf]); } catch { clearTimeout(t); res(false); }
  });
}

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

  /** 시작할 때: 직접 재생이면 이어 틀기용 서비스 워커를 등록해 둔다(소리를 켜기 전에 이 화면을 맡도록) */
  prepare() {
    if (!this.direct || !('serviceWorker' in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register('sw.js').catch((e) => ambLog('sw-fail', { msg: String(e?.message || e).slice(0, 80) }));
  }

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
        // 화면이 꺼지면 스크립트가 멈출 수 있다 → B 빠르기를 1로 돌려 둔다(바뀐 채 멈추면 계속 벌어진다).
        // 다시 켜지면 바로 맞춘다(꺼진 동안 벌어진 만큼)
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.rateB(1); else this.syncPair(); });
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
    this.mixTimer = setTimeout(() => this.mixNow().catch((e) => ambLog('mix-fail', { msg: String(e?.message || e).slice(0, 80) })), now ? 0 : 350);
  }

  async mixNow() {
    const act = [...this.voices.entries()];
    const els = this.els;
    if (!els) return;
    if (!act.length) {
      this.mixTok++;
      clearInterval(this.syncTimer);
      const m = this.mixOn;
      this.mixOn = null; // 먼저 비워야 pause 처리기가 다시 틀지 않는다
      for (const el of els) el.pause();
      if (m) this.release(m);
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
    // 이어 듣던 자리(소리마다 반복 길이가 새 길이의 약수라 같은 자리에서 이어진다)
    const old = this.mixOn;
    const cont = old ? this.mixPos() : 0;
    const tok = ++this.mixTok;
    const forced = kv.get('sp-amb-mode'); // 시험용: stream·pair·solo
    let mode = MODES.includes(forced) ? forced : this.swBad ? (this.abSolo ? 'solo' : 'pair') : 'stream';
    if (mode === 'stream' && !(await swReady())) mode = this.abSolo ? 'solo' : 'pair';
    if (tok !== this.mixTok) return;
    if (mode === 'pair') this.startPair(L, R, secs, cont, old, tok);
    else await this.startSingle(mode, L, R, secs, cont, old, tok);
  }

  /** 다 쓴 섞음을 놓는다(blob 주소). 서비스 워커 쪽은 최근 3개만 남기므로 따로 지우지 않는다 */
  release(m) {
    if (m.released) return;
    m.released = true;
    (m.urls || []).forEach((u) => URL.revokeObjectURL(u));
  }

  /** 새 섞음이 소리를 내기 시작했을 때 옛 것을 멈춘다(새 것이 같은 <audio>를 쓰면 그대로) */
  retire(o) {
    const cur = this.mixOn;
    if (o.A !== cur?.A && o.A !== cur?.B) o.A.pause();
    if (o.B && o.B !== cur?.A && o.B !== cur?.B) { o.B.pause(); o.B.playbackRate = 1; }
    this.release(o);
  }

  /** <audio> 하나로: 'stream' = 서비스 워커의 긴 WAV(되감기 없음), 'solo' = 한 바퀴 WAV를 <audio loop>로(되감김 틈만).
   *  섞음은 지금 듣던 자리(cont)부터 시작하게 돌려 담아 자리 옮기기 없이 처음부터 튼다 */
  async startSingle(mode, L, R, secs, cont, old, tok) {
    const sr = DIRECT_SR, n = L.length, p0 = Math.floor(cont * sr) % n;
    let src, id = null;
    const urls = [];
    if (mode === 'stream') {
      const pcm = new Int16Array(n * 2);
      for (let t = 0, j = p0; t < n; t++, j++) {
        if (j >= n) j -= n;
        pcm[2 * t] = s16(L[j]);
        pcm[2 * t + 1] = s16(R[j]);
      }
      id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const ok = await swPut(id, sr, pcm.buffer);
      if (tok !== this.mixTok) return;
      if (!ok) {
        this.swBad = true;
        ambLog('stream-fail', { why: 'sw' });
        mode = this.abSolo ? 'solo' : 'pair';
        if (mode === 'pair') { this.startPair(L, R, secs, cont, old, tok); return; }
      } else src = `amb/${id}.wav`;
    }
    if (mode === 'solo') {
      const AL = new Float32Array(n), AR = new Float32Array(n);
      for (let t = 0, j = p0; t < n; t++, j++) { if (j >= n) j -= n; AL[t] = L[j]; AR[t] = R[j]; }
      src = URL.createObjectURL(wavBlob(AL, AR, sr));
      urls.push(src);
    }
    const pair = old ? 1 - old.pair : this.pair;
    const A = this.els[pair * 2];
    A.loop = true;
    A.playbackRate = 1;
    A.src = src;
    let playErr = '';
    A.play().catch((e) => { playErr = String(e?.name || e); ambLog('play-fail', { el: 'A', mode, msg: playErr }); });
    const m = { mode, A, B: null, urls, id, src, p0: cont, secs, pair, hs: 0 };
    this.mixOn = m;
    this.pair = pair;
    clearInterval(this.syncTimer);
    this.syncTimer = setInterval(() => this.watchOne(), 1000);
    // 새 <audio>의 시각이 실제로 흐르기 시작하면 옛 것을 멈춘다. 8초 안에 못 돌면(서비스 워커가 주소를 못 내줌 등)
    // 옛 것으로 돌아가 다음 방식으로 다시 섞는다. 재생 허락이 없어 막힌 것이면 방식은 그대로 두고 옛 것을 계속 튼다
    let tries = 0, lastA = -1;
    const watch = () => {
      if (tok !== this.mixTok) { if (old) this.release(old); return; } // 더 새 섞음이 넘겨받음
      const a = A.currentTime, moving = lastA >= 0 && a !== lastA;
      lastA = a;
      if (!A.paused && moving) {
        m.started = true;
        ambLog('start', { mode, secs, a: r2(a) });
        if (old) this.retire(old);
        return;
      }
      const failed = !!A.error || A.networkState === 3;
      if (!failed && ++tries <= 160) { setTimeout(watch, 50); return; }
      const blocked = !failed && playErr === 'NotAllowedError';
      ambLog(blocked ? 'blocked' : `${mode}-fail`, { err: A.error?.code || 0, ns: A.networkState, rs: A.readyState, play: playErr });
      this.mixOn = old && !old.released ? old : null;
      if (this.mixOn !== m) A.pause();
      this.release(m);
      if (!this.mixOn) clearInterval(this.syncTimer);
      else { clearInterval(this.syncTimer); this.syncTimer = setInterval(() => (this.mixOn?.mode === 'pair' ? this.syncPair() : this.watchOne()), this.mixOn.mode === 'pair' ? 500 : 1000); }
      if (blocked) return;
      if (mode === 'stream') this.swBad = true; else this.abSolo = false;
      this.mix(true);
    };
    setTimeout(watch, 50);
  }

  /** 하나로 틀 때 1초마다: 멈췄으면 다시 틀고, 멈춤 표시 없이 시각이 그대로면(끊김) 기록하고 다시 틀고,
   *  6초 넘게 그대로면 같은 자리에서 다시 받는다(5번까지) */
  watchOne() {
    const m = this.mixOn;
    if (!m || m.mode === 'pair' || !m.started) return; // 처음 틀 때는 startSingle이 지켜본다
    const A = m.A, now = performance.now(), a = A.currentTime;
    if (A.paused) { A.play().catch(() => {}); return; }
    const st = (m.st ||= { v: a, at: now, logged: false, reloads: 0 });
    if (a !== st.v) { st.v = a; st.at = now; st.logged = false; return; }
    const still = now - st.at;
    if (still > 2000 && !st.logged) {
      st.logged = true;
      ambLog('stuck', { el: 'A', mode: m.mode, at: r2(a), rs: A.readyState, ns: A.networkState, err: A.error?.code || 0, hidden: document.hidden ? 1 : 0 });
      A.play().catch(() => {});
    } else if (still > 6000 && st.reloads < 5) {
      st.reloads++;
      st.at = now;
      st.logged = false;
      ambLog('reload', { mode: m.mode, at: r2(a), n: st.reloads });
      A.addEventListener('loadedmetadata', () => { try { A.currentTime = a; } catch { /* 처음부터 */ } A.play().catch(() => {}); }, { once: true });
      if (m.mode === 'stream') A.src = `${m.src}?r=${st.reloads}`;
      else A.load();
      A.play().catch(() => {});
    }
  }

  /** A·B 두 재생기(서비스 워커를 못 쓸 때) */
  startPair(L, R, secs, cont, old, tok) {
    const els = this.els, sr = DIRECT_SR, n = L.length;
    const p0s = ((cont - START_AT) % secs + secs) % secs, p0 = Math.floor(p0s * sr) % n;
    const half = Math.floor(n / 2), quiet = Math.round(XF_QUIET * sr), fade = Math.round(XF_FADE * sr);
    // A 파일 자리 t(표본)에서 A가 내는 세기 몫 u(0~1, 제곱 기준): 되감기는 자리(t = 0 = n) 앞뒤 quiet 동안 0, fade 동안 곧게 1로.
    // B는 나머지 몫(1 − u)을 낸다. B 파일 자리 i는 A 파일 자리 (i + half)에 맞춰 돌고(pairDrift),
    // 거기에 섞음의 XF_OFFSET초 뒤 부분을 담는다 — 둘은 서로 무관한 소리라 세기가 그대로 더해지고(A² + B² = 1), 같은 소리가
    // 겹치지 않으니 메아리도 없다. 세기를 곧게 넘기면 어긋남 d초에서 합이 1 ± d/XF_FADE를 넘지 않는다(가장 덜 민감한 곡선)
    const uA = (t) => {
      const d = Math.min(t, n - t);
      return d < quiet ? 0 : d < quiet + fade ? (d - quiet) / fade : 1;
    };
    const AL = new Float32Array(n), AR = new Float32Array(n), BL = new Float32Array(n), BR = new Float32Array(n);
    const edge = quiet + fade, shift = Math.round(XF_OFFSET * sr) % n;
    for (let t = 0; t < n; t++) {
      const ca = (p0 + t) % n, ga = Math.sqrt(uA(t));
      AL[t] = L[ca] * ga; AR[t] = R[ca] * ga;
    }
    // B는 A 자리 −edge ~ +edge(되감기 앞뒤)에 맞는 곳만 채운다. 나머지는 0(무음).
    // A는 되감길 때 잠깐 멈춰(Chrome 약 0.06초, iOS 수십 ms) 그 뒤로 그만큼 늦게 돈다 → B는 되감기 뒤쪽에서 XF_GAP초 늦게 빠진다
    const gap = Math.round(XF_GAP * sr);
    for (let k = -edge; k <= edge + gap; k++) {
      const i = (k - half + 2 * n) % n, t = (k + n) % n, u = k < 0 ? uA(t) : k < gap ? 0 : uA(k - gap);
      const gb = Math.sqrt(1 - u), cb = (p0 + t + shift) % n;
      BL[i] = L[cb] * gb; BR[i] = R[cb] * gb;
    }
    const urls = [URL.createObjectURL(wavBlob(AL, AR, sr)), URL.createObjectURL(wavBlob(BL, BR, sr))];
    const pair = old ? 1 - old.pair : this.pair;
    const A = els[pair * 2], B = els[pair * 2 + 1];
    A.loop = B.loop = true;
    A.src = urls[0]; B.src = urls[1];
    B.playbackRate = 1;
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
    const bAt = (START_AT - hs + secs) % secs;
    Promise.all([ready(A), ready(B)]).then(() => Promise.all([seekTo(A, START_AT), seekTo(B, bAt)])).then(() => {
      if (tok !== this.mixTok) { urls.forEach((u) => URL.revokeObjectURL(u)); return; }
      ambLog('start', { mode: 'pair', secs, a: r2(A.currentTime), b: r2(B.currentTime), want: r2(bAt) });
      A.play().catch((e) => ambLog('play-fail', { el: 'A', msg: String(e?.name || e) }));
      B.play().catch((e) => ambLog('play-fail', { el: 'B', msg: String(e?.name || e) }));
      this.mixOn = { mode: 'pair', A, B, urls, p0: p0s, secs, pair, hs };
      this.pair = pair;
      clearInterval(this.syncTimer);
      this.syncTimer = setInterval(() => this.syncPair(), 500);
      // 새 A가 돌기 시작하면(A 혼자 다 내는 자리) 옛 쌍을 멈춘다. iOS는 소리 크기를 못 바꿔 겹쳐 넘길 수 없다
      let done = !old, tries = 0, lastA = -1;
      const stopOld = () => {
        if (done) return;
        done = true;
        this.retire(old);
      };
      const watch = () => {
        if (tok !== this.mixTok) { // 더 새 섞음이 그 자리를 넘겨받음
          if (!done) { done = true; this.release(old); }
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

  /** 직접 재생: B가 맞출 자리(A 자리 − 반 바퀴)보다 몇 초 앞인지(0이면 딱 맞음) */
  pairDrift() {
    const m = this.mixOn;
    if (!m || !m.B) return 0;
    const n = m.secs, want = (m.A.currentTime - m.hs + n) % n;
    let d = (((m.B.currentTime - want) % n) + n) % n;
    if (d > n / 2) d -= n;
    return d;
  }

  /** B 빠르기(무음일 때만 1이 아닌 값) */
  rateB(r) {
    const B = this.mixOn?.B;
    if (B && B.playbackRate !== r) { try { B.playbackRate = r; } catch { /* 못 바꾸는 기기 */ } }
  }

  /** 0.5초마다: B가 A 자리 − 반 바퀴에 있는지 본다. B는 A가 되감기는 앞뒤 동안만 소리를 내므로,
   *  그 밖(무음)에서는 자리를 옮기거나 빠르기를 바꿔도 들리지 않는다. 멈춘 쪽은 다시 튼다. */
  syncPair() {
    const m = this.mixOn;
    if (!m || m.mode !== 'pair' || m.A.paused && m.B.paused) return;
    if (m.A.paused) m.A.play().catch(() => {});
    if (m.B.paused) m.B.play().catch(() => {});
    const n = m.secs, a = m.A.currentTime, b = m.B.currentTime, edge = XF_QUIET + XF_FADE, now = performance.now();
    // 멈춘 표시 없이 시각이 그대로인 쪽(끊김)을 기록하고 다시 튼다 — 실제 기기에서 소리가 빠질 때 원인 찾기용
    for (const [el, k, v] of [[m.A, 'A', a], [m.B, 'B', b]]) {
      const st = (m.stuck ||= {})[k] ||= { v: -1, at: now, logged: false };
      if (v !== st.v || el.paused) { st.v = v; st.at = now; st.logged = false; }
      else if (now - st.at > 1500 && !st.logged) { st.logged = true; ambLog('stuck', { el: k, at: r2(v), rs: el.readyState, ns: el.networkState, hidden: document.hidden ? 1 : 0 }); el.play().catch(() => {}); }
      else if (k === 'B' && now - st.at > 5000) { this.bDead(m, 'stuck', v); return; }
    }
    // 건드려도 되는 때: A가 혼자 다 내는 자리(되감기 앞 edge + 2초 ~ 뒤 edge + 0.3초 바깥)이면서 B 자신도 무음인 자리.
    // B 자신이 되감기는 자리(A가 반 바퀴) 근처도 건드리지 않는다
    const bEq = (b + m.hs) % n, bLoud = Math.min(bEq, n - bEq) < edge + XF_GAP + 0.2;
    if (a < edge + XF_GAP + 0.3 || a > n - edge - 2 || Math.abs(a - m.hs) < 0.4 || bLoud) { this.rateB(1); return; }
    const d = this.pairDrift();
    // 화면이 꺼진 동안은 스크립트가 언제 멈출지 몰라 빠르기를 1로 두고, 크게 어긋났을 때만 옮긴다.
    // 옮겨도 4번 내리 그대로면 B가 죽은 것(12-12 iPad: 시각 0에서 안 움직임) → 하나로 튼다
    const far = document.hidden ? SYNC_HIDDEN : SYNC_FAR;
    if (Math.abs(d) > far) {
      this.rateB(1);
      m.seekN = (m.seekN || 0) + 1;
      if (m.seekN >= 4) { this.bDead(m, 'seek', b, d); return; }
      if (m.seekN === 1) ambLog('seek-B', { d: r2(d), ...(document.hidden ? { hidden: 1 } : {}) });
      try { m.B.currentTime = (a - m.hs + 0.05 + n) % n; } catch { /* 아직 못 옮김 */ }
      return;
    }
    m.seekN = 0;
    if (document.hidden) { this.rateB(1); return; }
    if (Math.abs(d) > SYNC_FINE) {
      // B가 앞서면(d > 0) 느리게, 뒤지면 빠르게. SYNC_TAU초에 걸쳐 따라잡는다
      const r = 1 - Math.max(-SYNC_RATE, Math.min(SYNC_RATE, d / SYNC_TAU));
      if (Math.abs(d) > 0.05 && m.B.playbackRate === 1) ambLog('nudge-B', { d: r2(d) });
      this.rateB(Math.round(r * 1000) / 1000);
    } else this.rateB(1);
  }

  /** A·B에서 B가 돌지 않는다: A의 무음 구간이 1분마다 그대로 들리므로 한 바퀴 WAV 하나(되감김 틈만 남음)로 바꾼다 */
  bDead(m, why, b, d) {
    if (m.dead) return;
    m.dead = true;
    ambLog('B-dead', { why, at: r2(b), ...(d != null ? { d: r2(d) } : {}), rs: m.B.readyState, ns: m.B.networkState });
    this.abSolo = true;
    this.mix(true);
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
