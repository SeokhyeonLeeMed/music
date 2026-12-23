// 재생 엔진: <audio> 하나 + Web Audio(이퀄라이저·페이드·볼륨·레벨 측정) + 재생 순서(셔플·반복·대기열)
import { store } from './store.js';
import { clamp, shuffle as shuffled, IS_IOS, wavBlob, silentUrl, kv } from './util.js';
import { backend, prefetch, privateFile } from './backend.js';
import { trim as trimPrivate } from './private.js';
import { analyze } from './spectro.js';

export const EQ_FREQS = [80, 250, 1000, 4000, 12000];

/** 직접 재생(화면이 꺼져도 재생): iOS는 화면이 꺼지면 Web Audio를 멈추므로, 음악을 <audio>로 바로 내고
 *  배경 소리·알림음도 <audio>로 튼다. 설정 audioMode: auto(iOS면 켬) / element(켬) / webaudio(끔). 바꾸면 새로 고침해야 적용 */
export function directMode() {
  const m = store.s.settings.audioMode || 'auto';
  return m === 'element' || (m === 'auto' && IS_IOS);
}
export const EQ_PRESETS = {
  flat: { name: '평탄', gains: [0, 0, 0, 0, 0] },
  warm: { name: '따뜻하게', gains: [3, 1.5, 0, -1.5, -3] },
  bright: { name: '선명하게', gains: [-1, 0, 0.5, 2.5, 4] },
  bass: { name: '저음 보강', gains: [5, 2.5, 0, 0, 0] },
  night: { name: '작게 들을 때', gains: [6, 2, 0, 1.5, 4] },
  piano: { name: '피아노', gains: [-0.5, 1, 1.5, 0.5, -1] },
};

class Player extends EventTarget {
  constructor() {
    super();
    // <audio> 둘: 하나가 지금 곡(audio), 하나가 다음 곡(alt). 다음 곡을 미리 받아 두었다가 지금 곡의 소리가 끝나는 순간
    // 바로 틀고 둘을 맞바꾼다 — 곡과 곡 사이가 비지 않게(handover)
    this.audio = new Audio();
    this.alt = new Audio();
    this.nextId = null;  // alt에 준비해 둔 곡
    this.rate = 1;       // 턴테이블의 피치(속도)
    this.lag = 0.06;     // play()를 부르고 소리가 날 때까지 걸리는 시간(잰 값으로 고쳐 나간다)
    this.ctx = null;
    this.playing = false;
    this.cur = null;
    this.errors = 0;
    this.fadeTok = 0;
    this.lastSave = 0;
    for (const a of [this.audio, this.alt]) this.listen(a);
    this.mediaSession();
  }

  listen(a) {
    a.preload = 'auto';
    a.preservesPitch = a.webkitPreservesPitch = false; // 피치를 올리면 음도 함께 오른다(턴테이블처럼)
    // alt(다음 곡, 또는 막 넘겨준 앞 곡)에서 나는 일은 지금 곡의 것이 아니다. priming: 내 곡을 풀기 전, 누른 순간에 튼 무음(아래 load) — 이 동안의 이벤트는 곡 것이 아니다
    const priming = () => a !== this.audio || (this.primeSrc && a.src === this.primeSrc);
    a.addEventListener('ended', () => { if (!priming()) this.onEnded(); });
    a.addEventListener('error', () => { if (a === this.alt) { if (this.nextId) { this.badNext = this.nextId; this.nextId = null; } } else if (!priming()) this.onError(a.error); });
    a.addEventListener('playing', () => { if (!priming()) { this.errors = 0; this.missing = 0; } });
    a.addEventListener('loadedmetadata', () => {
      if (a === this.alt) { const c = this.nextId && store.tracks.get(this.nextId)?.cut; if (c?.[0] > 0.05) a.currentTime = c[0]; return; }
      if (priming()) return;
      if (this.pendingSeek != null) {
        a.currentTime = clamp(this.pendingSeek, 0, Math.max(0, a.duration - 0.5));
        this.pendingSeek = null;
      }
      this.emit('time');
    });
    a.addEventListener('timeupdate', () => { if (!priming()) this.onTime(); });
    a.addEventListener('pause', () => { if (!priming() && this.playing && !a.ended && !this.pausingByFade) this.setPlaying(false); });
    a.addEventListener('play', () => { if (!priming() && !this.playing) this.setPlaying(true); });
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  on(type, fn) { this.addEventListener(type, (e) => fn(e.detail)); }
  get pb() { return store.s.playback; }
  get time() { return this.audio.currentTime || 0; }
  get duration() {
    const d = this.audio.duration;
    return isFinite(d) && d > 0 ? d : store.tracks.get(this.cur)?.duration || 0;
  }
  track() { return this.cur ? store.tracks.get(this.cur) : null; }

  // ── Web Audio 그래프 ──
  get direct() {
    if (this._direct === undefined) this._direct = directMode();
    return this._direct;
  }

  ensureGraph() {
    if (this.direct) return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.pre = ctx.createGain();
    this.filters = EQ_FREQS.map((f, i) => {
      const b = ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 0.9;
      b.gain.value = 0;
      return b;
    });
    this.fade = ctx.createGain();
    this.duck = ctx.createGain();
    this.master = ctx.createGain();
    this.post = ctx.createGain(); // 음악과 배경 소리가 함께 지나는 마지막 단(수면 타이머가 줄임)
    this.post.connect(ctx.destination);
    for (const a of [this.audio, this.alt]) ctx.createMediaElementSource(a).connect(this.pre);
    let node = this.pre;
    for (const f of this.filters) node = node.connect(f);
    node.connect(this.fade).connect(this.duck).connect(this.master).connect(this.post);
    const split = ctx.createChannelSplitter(2);
    this.duck.connect(split); // 소리 크기 조절 앞에서 잰다: 바늘은 곡의 L·R 세기를 보인다
    this.aL = ctx.createAnalyser();
    this.aR = ctx.createAnalyser();
    for (const a of [this.aL, this.aR]) { a.fftSize = 2048; a.smoothingTimeConstant = 0.5; }
    split.connect(this.aL, 0);
    split.connect(this.aR, 1);
    this.aS = ctx.createAnalyser();
    this.aS.fftSize = 1024;
    this.aS.smoothingTimeConstant = 0.78;
    this.master.connect(this.aS);
    this.buf = new Float32Array(2048);
    this.spec = new Uint8Array(this.aS.frequencyBinCount);
    this.applyEq();
    this.applyVolume(true);
    if (ctx.state === 'suspended') ctx.resume();
  }

  applyEq() {
    if (this.direct || !this.ctx) return;
    const eq = store.s.settings.eq;
    const gains = eq.on ? eq.gains : [0, 0, 0, 0, 0];
    const now = this.ctx.currentTime;
    gains.forEach((g, i) => this.filters[i].gain.setTargetAtTime(g, now, 0.04));
    const boost = Math.max(0, ...gains);
    this.pre.gain.setTargetAtTime(Math.pow(10, (-0.7 * boost) / 20), now, 0.04);
  }

  applyVolume(instant = false) {
    const v = store.s.muted ? 0 : Math.pow(store.s.volume, 2);
    if (this.direct) {
      for (const a of [this.audio, this.alt]) {
        a.muted = !!store.s.muted;
        try { a.volume = Math.pow(store.s.volume, 2); } catch { /* iOS는 기기 버튼으로만 */ }
      }
      return;
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (instant) this.master.gain.setValueAtTime(v, now);
    else this.master.gain.setTargetAtTime(v, now, 0.03);
  }

  setVolume(v) {
    store.s.volume = clamp(v, 0, 1);
    if (store.s.volume > 0) store.s.muted = false;
    this.applyVolume();
    store.save();
    this.emit('volume');
  }

  toggleMute() {
    store.s.muted = !store.s.muted;
    this.applyVolume();
    store.save();
    this.emit('volume');
  }

  /** 타이머용: 0~1로 소리를 줄이거나 되돌린다(seconds 동안) */
  duckTo(v, seconds = 1) {
    if (this.direct || !this.ctx) return;
    const g = this.duck.gain, now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(v, now + Math.max(0.02, seconds));
  }

  /** 수면 타이머용: 음악과 배경 소리를 함께 줄이거나 되돌린다 */
  postTo(v, seconds = 1) {
    if (this.direct || !this.ctx) return;
    const g = this.post.gain, now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(v, now + Math.max(0.02, seconds));
  }

  /** 직접 재생(iOS): 미리 계산해 둔 분석(spectro.js)에서 지금 재생 위치의 칸. 없으면 분석을 시작하고 null */
  offline(kind) {
    const src = this.audio.currentSrc || this.audio.src;
    const a = this.cur && this.ana?.id === this.cur && this.ana.src === src ? this.ana : null; // 곡을 바꾸는 사이 옛 주소를 분석하지 않게
    if (!a) { this.startAnalysis(); return null; }
    const d = a.data;
    if (!d) return null;
    const f = Math.max(0, Math.min(d.frames - 1, Math.floor(this.audio.currentTime * d.fps)));
    if (kind === 'rms') return { l: d.rmsL[f], r: d.rmsR[f] };
    if (!this.specOut) this.specOut = new Uint8Array(512); // AnalyserNode(fftSize 1024)와 같은 길이
    this.specOut.set(d.bins.subarray(f * d.binCount, (f + 1) * d.binCount));
    return this.specOut;
  }

  startAnalysis() {
    const id = this.cur, src = this.audio.currentSrc || this.audio.src;
    if (!id || !src) return;
    if (this.ana?.id === id && this.ana.src === src) return;
    const job = (this.ana = { id, src, data: null });
    analyze(src).then((d) => { if (this.ana === job) job.data = d; }, (e) => console.warn('소리 분석 실패', e));
  }

  /** analyzeDirect: 직접 재생에서 실제 세기를 쓸지(카세트 레벨미터) — 아니면 분석하지 않고 잔잔한 값 */
  levels(analyzeDirect = false) {
    if (this.direct) {  // 직접 재생: 미리 계산한 세기(카세트일 때만), 아직이면 재생 중 잔잔히 움직이는 값
      if (!this.playing) return { l: 0, r: 0 };
      const v = analyzeDirect ? this.offline('rms') : null;
      if (v != null) return v;
      const t = performance.now() / 1000;
      return { l: 0.05 + 0.03 * Math.sin(t * 2.3) + 0.02 * Math.sin(t * 7.1), r: 0.05 + 0.03 * Math.sin(t * 2.9 + 1) + 0.02 * Math.sin(t * 6.3) };
    }
    if (!this.ctx || !this.playing) return { l: 0, r: 0 };
    const rms = (a) => {
      a.getFloatTimeDomainData(this.buf);
      let s = 0;
      for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
      return Math.sqrt(s / this.buf.length);
    };
    const l = rms(this.aL);
    let r = rms(this.aR);
    if (r < 1e-6 && l > 1e-4) r = l; // 모노 파일
    return { l, r };
  }

  spectrum() {
    if (this.direct) return this.offline('bins');
    if (!this.ctx) return null;
    this.aS.getByteFrequencyData(this.spec);
    return this.spec;
  }

  /** spectrum()의 칸 하나가 차지하는 폭(Hz) */
  get binHz() { return this.direct ? 22050 / 512 : (this.ctx?.sampleRate || 48000) / 1024; }

  // ── 재생·일시정지 ──
  setPlaying(v) {
    this.playing = v;
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = v ? 'playing' : 'paused';
    this.emit('state');
  }

  play() {
    if (!this.cur) {
      const ids = store.libraryIds;
      if (ids.length) this.playList({ type: 'library', id: null }, ids, 0);
      return;
    }
    if (this.direct) {
      this.setPlaying(true);
      this.applyVolume();
      this.openAlt();
      this.audio.play().catch((err) => {
        if (err.name !== 'AbortError') this.logPlay('play-reject', { msg: `${err.name}: ${err.message}`.slice(0, 120) });
        if (err.name === 'NotAllowedError') { this.setPlaying(false); this.emit('needs-gesture'); }
        else if (err.name !== 'AbortError') console.warn(err);
      });
      return;
    }
    this.ensureGraph();
    this.setPlaying(true);
    const tok = ++this.fadeTok;
    const g = this.fade.gain, now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    if (store.s.settings.fadeOnPause) g.setValueAtTime(0.0001, now);
    else g.setValueAtTime(1, now);
    this.pausingByFade = false;
    this.audio.play().then(() => {
      if (tok !== this.fadeTok) return;
      g.setTargetAtTime(1, this.ctx.currentTime, 0.09);
      if (this.ctx.state === 'suspended') this.emit('needs-gesture');
    }).catch((err) => {
      if (err.name === 'NotAllowedError') { this.setPlaying(false); this.emit('needs-gesture'); }
      else if (err.name !== 'AbortError') console.warn(err);
    });
  }

  pause() {
    this.setPlaying(false);
    clearTimeout(this.handT); this.handT = 0;
    if (!this.nextId) this.alt.pause(); // 막 넘겨준 앞 곡의 꼬리
    const tok = ++this.fadeTok;
    this.savePos();
    if (this.ctx && store.s.settings.fadeOnPause && !this.audio.paused) {
      this.pausingByFade = true;
      this.fade.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
      setTimeout(() => {
        if (tok === this.fadeTok) this.audio.pause();
        this.pausingByFade = false;
      }, 280);
    } else this.audio.pause();
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  seek(t) {
    if (!this.cur) return;
    const d = this.duration;
    this.audio.currentTime = clamp(t, 0, d ? d - 0.05 : 0);
    clearTimeout(this.handT); this.handT = 0;
    this.emit('time');
    this.savePos();
  }

  seekBy(dt) { this.seek(this.time + dt); }

  // ── 곡 불러오기 ──
  load(id, { autoplay = false, startAt = 0 } = {}) {
    const t = store.tracks.get(id);
    this.cur = id;
    this.pb.current = id;
    this.pb.time = startAt;
    const from = this.nextId === id ? 0 : t?.cut?.[0] || 0;
    this.pendingSeek = startAt > 0 ? startAt : from > 0.4 ? from : null; // 앞이 비어 있으면 소리가 시작되는 자리부터
    clearTimeout(this.handT); this.handT = 0;
    this.retries = 0;
    this.resumes = 0;
    if (!t) { // 목록에 있지만 지금 없는 곡(예: 아직 열지 않은 내 폴더 곡): 조용히 건너뛴다
      this.emit('track', null);
      this.missing = (this.missing || 0) + 1;
      this.logPlay('missing', { id });
      if (autoplay && this.missing < Math.max(2, this.pb.list.length)) setTimeout(() => this.next({ auto: true, why: 'missing' }), 0);
      else { this.setPlaying(false); this.emit('error', null); }
      return;
    }
    const tok = (this.loadTok = (this.loadTok || 0) + 1);
    const go = (url) => {
      if (tok !== this.loadTok) return;
      this.audio.src = url;
      if (autoplay) this.play();
    };
    const swap = this.swapping && autoplay && this.nextId === id;
    if (!swap) { this.nextId = null; this.alt.pause(); }
    const u = swap ? null : backend.audioUrl(id);
    if (swap) this.swapIn(tok);
    else if (typeof u === 'string') go(u);
    else {
      // 내 곡은 받아서 풀어야 주소가 생긴다. iOS는 누른 순간이 지난 play()를 막으므로(그 <audio>를 누른 순간에 한 번도
      // 틀지 않았다면) 지금, 누른 순간 안에서 무음을 틀어 이 <audio>를 깨워 둔다 → 풀린 뒤의 play()가 허락된다.
      if (autoplay && this.direct) {
        this.primeSrc = silentUrl();
        this.audio.src = this.primeSrc;
        this.audio.play().catch(() => {});
      }
      u.then(go, (e) => {
        if (tok !== this.loadTok) return;
        this.logPlay('load-fail', { msg: String(e?.message || e).slice(0, 120) });
        this.onError();
      });
    }
    this.emit('track', t);
    this.updateMeta(t);
    this.warmNext();
    if (autoplay) {
      store.pushRecent(id);
      this.setPlaying(true);
    } else this.setPlaying(false);
    store.save();
  }

  /** ids 목록(보관함 보기, 플레이리스트 등)을 startIdx번째부터 재생 */
  playList(ctxDesc, ids, startIdx = 0, { shuffle = store.s.shuffle } = {}) {
    const pb = this.pb;
    pb.ctx = ctxDesc;
    pb.list = ids.slice();
    pb.fromQueue = false;
    if (!ids.length) return;
    if (shuffle && !store.s.shuffle) { store.s.shuffle = true; this.emit('modes'); }
    const start = startIdx < 0 ? Math.floor(Math.random() * ids.length) : startIdx;
    pb.order = this.buildOrder(ids.length, start, store.s.shuffle);
    pb.pos = store.s.shuffle ? 0 : start;
    this.load(this.ctxTrack(), { autoplay: true });
  }

  buildOrder(n, start, shuf) {
    const idx = [...Array(n).keys()];
    if (!shuf) return idx;
    const rest = shuffled(idx.filter((i) => i !== start));
    return start >= 0 && start < n ? [start, ...rest] : rest;
  }

  ctxTrack() {
    const pb = this.pb;
    return pb.list[pb.order[pb.pos]];
  }

  next({ auto = false, why = auto ? 'auto' : 'user' } = {}) {
    const pb = this.pb;
    this.logPlay(`next:${why}`, { at: Math.round(this.time) });
    const keepPlaying = auto || this.playing;
    if (pb.queue.length) {
      const id = pb.queue.shift();
      pb.fromQueue = true;
      this.load(id, { autoplay: keepPlaying });
      this.emit('queue');
      return;
    }
    if (!pb.list.length) { this.stop(); return; }
    let p = pb.pos + 1;
    if (p >= pb.order.length) {
      if (store.s.repeat === 'all') {
        if (store.s.shuffle) {
          const last = pb.order[pb.order.length - 1];
          let o = this.buildOrder(pb.list.length, -1, true);
          if (o.length > 1 && o[0] === last) o.push(o.shift());
          pb.order = o;
        }
        p = 0;
      } else {
        pb.pos = 0;
        pb.fromQueue = false;
        this.load(this.ctxTrack(), { autoplay: false });
        this.emit('ended-all');
        return;
      }
    }
    pb.pos = p;
    pb.fromQueue = false;
    this.load(this.ctxTrack(), { autoplay: keepPlaying });
  }

  prev() {
    const pb = this.pb;
    if (this.time - (this.track()?.cut?.[0] || 0) > 3 || !pb.list.length) { this.seek(0); return; }
    if (pb.fromQueue) {
      pb.fromQueue = false;
      if (pb.pos >= 0) { this.load(this.ctxTrack(), { autoplay: this.playing }); return; }
    }
    let p = pb.pos - 1;
    if (p < 0) {
      if (store.s.repeat === 'all') p = pb.order.length - 1;
      else { this.seek(0); return; }
    }
    pb.pos = p;
    this.load(this.ctxTrack(), { autoplay: this.playing });
  }

  /** 대기열/목록의 특정 위치로 바로 */
  jumpToPos(pos) {
    this.pb.pos = pos;
    this.pb.fromQueue = false;
    this.load(this.ctxTrack(), { autoplay: true });
  }

  playFromQueue(i) {
    const [id] = this.pb.queue.splice(i, 1);
    this.pb.fromQueue = true;
    this.load(id, { autoplay: true });
    this.emit('queue');
  }

  stop() {
    this.pause();
    this.seek(0);
  }

  // ── 곡 사이 이어 틀기 ──
  /** iOS: 누른 순간에 한 번 틀어 두어야 나중에 저절로 틀 수 있다 */
  openAlt() {
    if (this.altOpen || this.nextId) return;
    const a = this.alt; a.src = silentUrl();
    a.play().then(() => { this.altOpen = true; if (a === this.alt && !this.nextId) a.pause(); }, () => {});
  }

  /** 이 곡이 끝나면 나올 곡(섞어서 전체 반복의 마지막처럼 미리 알 수 없으면 null) */
  peekNext() {
    const pb = this.pb;
    let id = null;
    if (store.s.repeat === 'one') id = this.cur;
    else if (pb.queue.length) id = pb.queue[0];
    else if (pb.pos + 1 < pb.order.length) id = pb.list[pb.order[pb.pos + 1]];
    else if (store.s.repeat === 'all' && !store.s.shuffle) id = pb.list[pb.order[0]];
    return id && store.tracks.has(id) ? id : null;
  }

  /** 지금 곡의 소리가 끝나는 때(초) */
  get endAt() {
    const d = this.duration, c = this.track()?.cut;
    return c?.[1] > 0 && c[1] < d ? c[1] : d;
  }

  /** 지금 곡이 45초 남으면 다음 곡을 alt에 받아 두고, 끝나는 순간에 맞춰 넘긴다 */
  lookAhead() {
    if (!this.playing || this.stopAfterTrack || !this.duration || this.gapFails > 2) return;
    const left = (this.endAt - this.time) / this.rate, id = this.peekNext();
    if (left > 45 || !id || id === this.badNext) return;
    if (this.nextId !== id) {
      this.nextId = id;
      const put = (url) => { if (this.nextId !== id) return; const a = this.alt; a.src = url; a.defaultPlaybackRate = a.playbackRate = this.rate; a.load(); };
      const u = backend.audioUrl(id);
      if (typeof u === 'string') put(u); else u.then(put, () => { if (this.nextId === id) { this.badNext = id; this.nextId = null; } });
      return;
    }
    if (left < 1.5 && !this.handT) this.handT = setTimeout(() => { this.handT = 0; this.handover(); }, Math.max(0, (left - this.lag) * 1000));
  }

  handover() {
    const left = (this.endAt - this.time) / this.rate;
    if (!this.playing || this.stopAfterTrack || left > 0.8 || !this.nextId || this.nextId !== this.peekNext() || this.alt.readyState < 1) return; // 'ended'가 하던 대로 잇는다
    this.swapping = true;
    if (store.s.repeat === 'one') this.load(this.cur, { autoplay: true });
    else this.next({ auto: true, why: 'gapless' });
    this.swapping = false;
  }

  swapIn(tok) {
    const old = this.audio, a = this.alt, t0 = performance.now();
    this.audio = a; this.alt = old; this.nextId = null;
    if (this.ctx) { const g = this.fade.gain; g.cancelScheduledValues(this.ctx.currentTime); g.setValueAtTime(1, this.ctx.currentTime); }
    a.play().then(() => {
      this.lag = Math.min(0.4, this.lag * 0.6 + (performance.now() - t0) / 1000 * 0.4);
      setTimeout(() => { if (this.alt === old && !this.nextId) old.pause(); }, 500);
    }, (err) => {
      if (tok !== this.loadTok || err.name === 'AbortError') return;
      // 틀지 못하게 막히면(화면이 꺼진 iOS 등) 이미 허락된 앞 <audio>에 새 곡을 넣어 튼다
      this.gapFails = (this.gapFails || 0) + 1;
      this.logPlay('gapless-fail', { msg: `${err.name}`.slice(0, 40) });
      const url = a.src; this.audio = old; this.alt = a;
      old.src = url; this.play();
    });
  }

  /** 턴테이블의 피치: 1 = 제 속도 */
  setRate(r) {
    this.rate = clamp(r, 0.92, 1.08);
    for (const a of [this.audio, this.alt]) a.defaultPlaybackRate = a.playbackRate = this.rate;
    clearTimeout(this.handT); this.handT = 0;
  }

  onEnded() {
    if (this.stopAfterTrack) {
      this.stopAfterTrack = false;
      this.setPlaying(false);
      this.emit('sleep-done');
      this.next({ auto: false, why: 'sleep' });
      return;
    }
    // 끝까지 듣지 않았는데 끝났다고 하면(받던 파일이 끊긴 경우 등) 그 자리부터 다시 받는다
    const a = this.audio, at = a.currentTime || 0;
    const full = Math.max(isFinite(a.duration) ? a.duration : 0, store.tracks.get(this.cur)?.duration || 0);
    if (full > 20 && at < full - 5 && this.resumes < 2) {
      this.resumes++;
      this.logPlay('ended-early', { at: Math.round(at), dur: Math.round(full) });
      this.reloadAt(at);
      return;
    }
    const ready = this.nextId && this.nextId === this.peekNext() && this.alt.readyState >= 1; // 준비해 둔 다음 곡이 있으면 바로
    if (store.s.repeat === 'one' && !ready) { this.seek(this.track()?.cut?.[0] || 0); this.play(); return; }
    this.swapping = ready;
    if (store.s.repeat === 'one') this.load(this.cur, { autoplay: true });
    else this.next({ auto: true, why: 'ended' });
    this.swapping = false;
  }

  /** 같은 곡을 t초부터 다시 받아 이어서(잠깐 끊긴 연결·잘린 파일) */
  reloadAt(t) {
    const id = this.cur;
    if (!id) return;
    const tok = (this.loadTok = (this.loadTok || 0) + 1);
    const go = (url) => {
      if (tok !== this.loadTok || this.cur !== id) return;
      this.pendingSeek = t > 1 ? t : null;
      this.audio.src = /^https?:|^[^:]+$/.test(url) ? url + (url.includes('?') ? '&' : '?') + 'r=' + Date.now() : url;
      if (this.playing) this.play();
    };
    const u = backend.audioUrl(id);
    if (typeof u === 'string') go(u);
    else u.then(go, () => {});
  }

  onError(err) {
    const code = err?.code || 0;
    if (code === 1 || !this.cur) return; // 1 = 사용자가(곡을 바꾸느라) 받기를 멈춘 것
    if (code) this.logPlay('media-error', { code, msg: (err.message || '').slice(0, 120), src: this.audio.src.slice(0, 5) });
    const t = this.track(), at = this.audio.currentTime || 0;
    // 잠깐 끊긴 것일 수 있으니 같은 곡을 그 자리에서 두 번까지 다시 받아 본다
    if (t && this.retries < 2) {
      this.retries++;
      this.logPlay('retry', { code, at: Math.round(at) });
      const id = this.cur;
      setTimeout(() => { if (this.cur === id) this.reloadAt(at); }, 1500 * this.retries);
      return;
    }
    this.logPlay('error', { code, at: Math.round(at) });
    this.emit('error', t);
    this.errors++;
    if (this.errors < 5 && this.pb.list.length > 1) setTimeout(() => this.next({ auto: true, why: 'error' }), 600);
    else this.setPlaying(false);
  }

  /** 곡이 왜 바뀌었는지 최근 40개를 남긴다(설정 → 정보 → 재생 기록) */
  logPlay(kind, o = {}) {
    try {
      const L = kv.json('sp-playlog', []);
      L.push({ t: Date.now(), kind, title: this.track()?.title || '', ...o });
      kv.set('sp-playlog', JSON.stringify(L.slice(-40)));
    } catch { /* 저장 못 해도 됨 */ }
  }

  onTime() {
    this.lookAhead();
    const now = performance.now();
    if (now - this.lastSave > 4000) { this.lastSave = now; this.savePos(); }
    if ('mediaSession' in navigator && this.duration && now - (this.lastPos || 0) > 1000) {
      this.lastPos = now;
      try {
        navigator.mediaSession.setPositionState({ duration: this.duration, position: Math.min(this.time, this.duration), playbackRate: this.rate });
      } catch { /* 길이를 아직 모름 */ }
    }
  }

  savePos() {
    if (!this.cur) return;
    this.pb.time = this.time;
    store.save();
  }

  // ── 모드 ──
  setShuffle(on) {
    store.s.shuffle = on;
    const pb = this.pb;
    if (pb.list.length && pb.pos >= 0) {
      const curIdx = pb.order[pb.pos];
      if (on) { pb.order = this.buildOrder(pb.list.length, curIdx, true); pb.pos = 0; }
      else { pb.order = [...Array(pb.list.length).keys()]; pb.pos = curIdx; }
    }
    store.save();
    this.emit('modes');
    this.emit('queue');
  }

  cycleRepeat() {
    const m = { off: 'all', all: 'one', one: 'off' };
    store.s.repeat = m[store.s.repeat] || 'all';
    store.save();
    this.emit('modes');
  }

  enqueue(ids, { next = false } = {}) {
    if (next) this.pb.queue.unshift(...ids);
    else this.pb.queue.push(...ids);
    store.save();
    this.emit('queue');
  }

  /** 재생 중인 플레이리스트가 바뀌면 순서를 다시 맞춘다 */
  syncContext(ctxDesc, ids) {
    const pb = this.pb;
    if (!pb.ctx || pb.ctx.type !== ctxDesc.type || pb.ctx.id !== ctxDesc.id) return;
    const oldIdx = pb.order[pb.pos];
    const curId = pb.fromQueue ? pb.list[oldIdx] : this.cur;
    pb.list = ids.slice();
    const ni = ids.indexOf(curId);
    if (store.s.shuffle) {
      pb.order = this.buildOrder(ids.length, ni, true);
      pb.pos = ni >= 0 ? 0 : -1;
    } else {
      pb.order = [...Array(ids.length).keys()];
      pb.pos = ni >= 0 ? ni : Math.min(oldIdx ?? 0, ids.length) - 1;
    }
    store.save();
    this.emit('queue');
  }

  /** 앞으로 나올 곡(대기열 다음, 재생 목록에서) */
  /** 내 곡(암호문)은 다음 곡을 미리 받아 풀어 두고, 지금·다음 곡 말고는 놓는다 */
  warmNext() {
    const keep = new Set();
    const nx = [...this.pb.queue.slice(0, 1), ...this.upcoming(1).map((u) => u.id)];
    for (const id of [this.cur, ...nx]) {
      const f = privateFile(id);
      if (f) keep.add(f);
    }
    trimPrivate(keep);
    nx.forEach(prefetch);
  }

  upcoming(limit = 50) {
    const pb = this.pb, out = [];
    if (!pb.list.length) return out;
    const n = pb.order.length;
    const span = pb.pos >= 0 ? n - 1 : n; // 전체 반복이어도 지금 곡까지 돌아오지는 않게
    for (let k = 1; k <= span && out.length < limit; k++) {
      let p = pb.pos + k;
      if (p >= n) {
        if (store.s.repeat !== 'all' || k > n) break;
        p -= n;
      }
      if (p < 0 || p >= n) break;
      out.push({ pos: p, id: pb.list[pb.order[p]] });
    }
    return out;
  }

  // ── 시작할 때 지난 상태 되살리기 ──
  restore() {
    const pb = this.pb;
    if (pb.current && store.tracks.has(pb.current)) {
      this.load(pb.current, { autoplay: false, startAt: pb.time || 0 });
      if (store.s.settings.resumeOnStart) this.play();
    }
  }

  // ── 운영체제 미디어 키 ──
  mediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (a, f) => { try { ms.setActionHandler(a, f); } catch { /* 지원 안 함 */ } };
    set('play', () => this.play());
    set('pause', () => this.pause());
    set('previoustrack', () => this.prev());
    set('nexttrack', () => this.next({ why: 'remote' }));
    set('seekto', (d) => this.seek(d.seekTime));
    set('seekbackward', (d) => this.seekBy(-(d.seekOffset || 10)));
    set('seekforward', (d) => this.seekBy(d.seekOffset || 10));
  }

  updateMeta(t) {
    if (!('mediaSession' in navigator) || !t) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.composer || t.artist, album: t.album,
      artwork: t.hasArt && backend.artUrl(t.id) ? [{ src: backend.artUrl(t.id) }] : [{ src: 'icons/icon-512.png', type: 'image/png', sizes: '512x512' }, { src: 'icons/icon-192.png', type: 'image/png', sizes: '192x192' }],
    });
  }

  // ── 알림음(집중 타이머) ──
  /** 직접 재생용 알림음 <audio>: 사용자 동작 안에서 한 번 틀어 두면(iOS 허락) 나중에 저절로 울릴 수 있다 */
  unlockChime() {
    if (!this.direct || this.chimeEl) return;
    this.chimeEl = new Audio(silentUrl());
    this.chimeEl.play().catch(() => {});
  }

  async chimeDirect(kind, volume) {
    this.chimeUrls = this.chimeUrls || {};
    if (!this.chimeUrls[kind]) {
      const sr = 44100, oc = new OfflineAudioContext(2, sr * 3, sr);
      this.renderChime(oc, oc.destination, 0.02, kind, 1);
      const buf = await oc.startRendering();
      this.chimeUrls[kind] = URL.createObjectURL(wavBlob(buf.getChannelData(0), buf.getChannelData(1), sr));
    }
    const el = this.chimeEl || (this.chimeEl = new Audio());
    el.src = this.chimeUrls[kind];
    try { el.volume = volume; } catch { /* iOS */ }
    el.play().catch(() => {});
  }

  chime(kind = 'up', volume = 0.6) {
    if (this.direct) { this.chimeDirect(kind, volume); return; }
    this.ensureGraph();
    this.renderChime(this.ctx, this.ctx.destination, this.ctx.currentTime + 0.02, kind, volume);
  }

  renderChime(ctx, dest, t0, kind, volume) {
    const notes = kind === 'up' ? [783.99, 1174.66] : kind === 'down' ? [1174.66, 783.99] : [987.77, 987.77];
    const out = ctx.createGain();
    out.gain.value = volume * 0.5;
    out.connect(dest);
    notes.forEach((f, i) => {
      const st = t0 + i * 0.32;
      for (const [mult, amp] of [[1, 1], [2.76, 0.28], [5.4, 0.12]]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = f * mult;
        g.gain.setValueAtTime(0, st);
        g.gain.linearRampToValueAtTime(amp, st + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 1.6 / mult + 0.3);
        o.connect(g).connect(out);
        o.start(st);
        o.stop(st + 2.2);
      }
    });
  }
}

export const player = new Player();
