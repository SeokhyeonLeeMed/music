// 배경 소리(ASMR): 소음 3가지 + 자연의 소리 7가지를 섞어 듣는다. 음악과 따로 켜고 끈다.
// 소리는 ambient-dsp.js(Web Worker)가 처음 켤 때 한 번 합성하고, 이음매 없이 반복한다.
import { player } from './player.js';
import { store } from './store.js';

export const SOUNDS = [
  { id: 'white', name: '백색 소음', group: 'noise', icon: 'noise', secs: 12 },
  { id: 'pink', name: '분홍 소음', group: 'noise', icon: 'noise', secs: 12 },
  { id: 'brown', name: '갈색 소음', group: 'noise', icon: 'noise', secs: 12 },
  { id: 'rain', name: '빗소리', group: 'nature', icon: 'rain', secs: 40 },
  { id: 'storm', name: '천둥 번개', group: 'nature', icon: 'storm', secs: 50 },
  { id: 'waves', name: '파도', group: 'nature', icon: 'wave', secs: 60 },
  { id: 'fire', name: '장작불', group: 'nature', icon: 'fire', secs: 40 },
  { id: 'wind', name: '바람', group: 'nature', icon: 'wind', secs: 50 },
  { id: 'stream', name: '시냇물', group: 'nature', icon: 'stream', secs: 30 },
  { id: 'night', name: '여름밤 풀벌레', group: 'nature', icon: 'moon', secs: 30 },
];
export const SOUND = Object.fromEntries(SOUNDS.map((s) => [s.id, s]));

class Ambient extends EventTarget {
  constructor() {
    super();
    this.cache = new Map();   // id → {buffer, env, envRate, events, duration}
    this.waiting = new Map(); // id → [resolve, reject][]
    this.voices = new Map();  // id → {src, g, t0, data}
    this.loading = new Set();
    this.order = [];          // 켠 차례(마지막 것이 풍경의 주인공)
    this.worker = null;
  }

  emit(type) { this.dispatchEvent(new CustomEvent(type)); }
  on(type, fn) { this.addEventListener(type, fn); }
  get cfg() { return store.s.settings.ambient; }
  vol(id) { return this.cfg.vol[id] ?? 0.6; }

  ensure() {
    player.ensureGraph();
    if (this.out) return;
    const ctx = player.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.cfg.master * this.cfg.master;
    const lim = ctx.createDynamicsCompressor(); // 여러 소리를 겹쳐도 찢어지지 않게
    lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.25;
    this.out.connect(lim).connect(player.post);
  }

  request(id) {
    if (this.cache.has(id)) return Promise.resolve(this.cache.get(id));
    return new Promise((res, rej) => {
      const list = this.waiting.get(id);
      if (list) { list.push([res, rej]); return; }
      this.waiting.set(id, [[res, rej]]);
      if (!this.worker) {
        this.worker = new Worker(new URL('./ambient-dsp.js', import.meta.url));
        this.worker.onmessage = (e) => this.onWorker(e.data);
      }
      this.worker.postMessage({ id, sr: player.ctx.sampleRate, seconds: SOUND[id].secs });
    });
  }

  onWorker(d) {
    const cbs = this.waiting.get(d.id) || [];
    this.waiting.delete(d.id);
    if (d.error) { cbs.forEach(([, rej]) => rej(new Error(d.error))); return; }
    const ctx = player.ctx;
    const buffer = ctx.createBuffer(2, d.left.length, ctx.sampleRate);
    buffer.copyToChannel(d.left, 0);
    buffer.copyToChannel(d.right, 1);
    const data = { buffer, env: d.env, envRate: d.envRate, events: d.events, duration: d.left.length / ctx.sampleRate };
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
    const ctx = player.ctx;
    const src = ctx.createBufferSource();
    src.buffer = data.buffer;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(g).connect(this.out);
    const offset = Math.random() * data.duration;
    src.start(0, offset);
    g.gain.setTargetAtTime(this.gainOf(id), ctx.currentTime, 0.6);
    this.voices.set(id, { src, g, t0: ctx.currentTime - offset, data });
    this.order = [...this.order.filter((x) => x !== id), id];
    this.emit('change');
  }

  stop(id) {
    this.loading.delete(id);
    const v = this.voices.get(id);
    if (v) {
      const now = player.ctx.currentTime;
      v.g.gain.cancelScheduledValues(now);
      v.g.gain.setTargetAtTime(0, now, 0.35);
      v.src.stop(now + 2);
      this.voices.delete(id);
    }
    this.emit('change');
  }

  stopAll() { for (const id of [...this.voices.keys(), ...this.loading]) this.stop(id); }

  gainOf(id) { const v = this.vol(id); return v * v * 1.6; }

  setVolume(id, v) {
    this.cfg.vol[id] = v;
    const voice = this.voices.get(id);
    if (voice) voice.g.gain.setTargetAtTime(this.gainOf(id), player.ctx.currentTime, 0.05);
    store.save();
  }

  setMaster(v) {
    this.cfg.master = v;
    if (this.out) this.out.gain.setTargetAtTime(v * v, player.ctx.currentTime, 0.05);
    store.save();
  }

  /** 지금 들리는 세기(0~1, 소리 모양만, 볼륨 무관) — 풍경 그림이 소리에 맞춰 움직이게 */
  level(id) {
    const v = this.voices.get(id);
    if (!v) return 0;
    const d = v.data, pos = ((player.ctx.currentTime - v.t0) % d.duration + d.duration) % d.duration;
    return d.env[Math.min(d.env.length - 1, Math.floor(pos * d.envRate))] || 0;
  }

  /** 반복 버퍼 안의 지금 위치와 일(천둥) 시각 */
  timeline(id) {
    const v = this.voices.get(id);
    if (!v) return null;
    const d = v.data;
    return { pos: ((player.ctx.currentTime - v.t0) % d.duration + d.duration) % d.duration, duration: d.duration, events: d.events };
  }
}

export const ambient = new Ambient();
