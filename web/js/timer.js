// 집중 타이머(뽀모도로식 집중/휴식)와 수면 타이머.
// 순공 시간(study.js): 집중 단계가 도는 동안을 구간으로 적는다 — 시작·계속 때 열고(p.seg), 일시정지·끝·건너뛰기·처음으로 때 닫는다.
// 앱을 닫았다 열면 열린 구간이 이어지고, 그새 집중 시간이 끝났으면 끝 시각(endsAt)에서 닫는다.
import { store } from './store.js';
import { player } from './player.js';
import { todayKey } from './util.js';
import { ambient } from './ambient.js';
import { study } from './study.js';

export const PHASE_NAME = { idle: '대기', focus: '집중', short: '짧은 휴식', long: '긴 휴식' };

class Timers extends EventTarget {
  constructor() {
    super();
    this.sleep = { mode: 'off', endsAt: 0, fading: false };
    this.pausedByTimer = false;
    this.ducked = false;
    this.ready = false; // restore() 전에는 돌지 않는다(저장된 상태를 읽은 뒤 restore 전에 tick이 끝난 집중을 "방금 끝남"으로 처리해 휴식을 시작하던 것)
    setInterval(() => this.tick(), 250);
  }

  emit(type) { this.dispatchEvent(new CustomEvent(type)); }
  on(type, fn) { this.addEventListener(type, fn); }
  get p() { return store.s.pomodoro; }
  get cfg() { return store.s.settings.pomodoro; }

  len(phase) {
    const c = this.cfg;
    const m = phase === 'short' ? c.short : phase === 'long' ? c.long : c.focus;
    return Math.max(1, Number(m) || 1) * 60000;
  }

  remaining() {
    const p = this.p;
    if (p.phase === 'idle') return this.len('focus');
    return p.running ? Math.max(0, p.endsAt - Date.now()) : p.remaining;
  }

  progress() {
    const p = this.p;
    if (p.phase === 'idle') return 0;
    return 1 - this.remaining() / this.len(p.phase);
  }

  /** 앱을 다시 켰을 때: 시간이 지나 버린 단계는 처음 상태로(그새 끝난 집중은 끝 시각까지 순공으로) */
  restore() {
    const p = this.p;
    if (p.running && p.endsAt < Date.now()) {
      if (p.phase === 'focus') this.closeSeg(p.endsAt);
      Object.assign(p, { phase: 'idle', running: false, remaining: 0, fresh: false });
    }
    if (!(p.running && p.phase === 'focus')) p.seg = null;
    this.rollDay();
    study.live = () => { const q = this.p; return q.running && q.phase === 'focus' && q.seg ? q.seg : null; };
    this.ready = true;
  }

  // ── 순공 구간 ──
  openSeg() {
    const p = this.p;
    if (!p.seg) p.seg = { s: Date.now(), sub: p.subject || null };
  }
  closeSeg(end = Date.now()) {
    const p = this.p, g = p.seg;
    if (!g) return;
    p.seg = null;
    study.addSeg(g.s, Math.min(end, Date.now()), g.sub);
  }
  /** 과목 바꾸기(집중 중이면 여기서 구간을 끊고 새 과목으로 잇는다). null = 과목 없음 */
  setSubject(id) {
    const p = this.p;
    if ((p.subject || null) === (id || null)) return;
    const open = !!p.seg;
    if (open) this.closeSeg();
    p.subject = id || null;
    if (open) this.openSeg();
    this.changed();
  }

  rollDay() {
    const d = todayKey();
    if (this.p.day !== d) { this.p.day = d; this.p.today = 0; }
  }

  start() {
    player.unlockChime(); // 직접 재생(iOS): 누른 순간 알림음 재생 허락을 받아 둔다
    const p = this.p;
    if (p.phase === 'idle') { this.enter('focus', true); return; }
    if (p.running) return;
    p.running = true;
    p.endsAt = Date.now() + p.remaining;
    if (p.phase === 'focus') this.openSeg();
    if (p.fresh) { p.fresh = false; this.hooks(p.phase); }
    this.changed();
  }

  pause() {
    const p = this.p;
    if (!p.running) return;
    p.remaining = this.remaining();
    p.running = false;
    if (p.phase === 'focus') this.closeSeg();
    this.changed();
  }

  toggle() { this.p.running ? this.pause() : this.start(); }

  reset() {
    this.closeSeg();
    Object.assign(this.p, { phase: 'idle', running: false, remaining: 0, done: 0, fresh: false });
    this.restoreMusic(false);
    this.changed();
  }

  skip() {
    if (this.p.phase === 'idle') return;
    this.finish(true);
  }

  enter(phase, run) {
    const p = this.p;
    p.phase = phase;
    p.remaining = this.len(phase);
    p.running = run;
    p.fresh = !run;
    if (run) {
      p.endsAt = Date.now() + p.remaining;
      if (phase === 'focus') this.openSeg();
      this.hooks(phase);
    }
    this.changed();
  }

  /** 단계가 실제로 시작될 때 음악 처리. 타이머를 시작해도 음악을 새로 틀지 않는다(2026-12-03 사용자 요구).
   *  휴식 때 타이머가 멈춘 음악만 다음 집중 때 이어 튼다 */
  hooks(phase) {
    if (phase === 'focus') this.restoreMusic(true);
    else {
      const how = this.cfg.breakMusic;
      if (how === 'pause' && player.playing) { player.pause(); this.pausedByTimer = true; }
      else if (how === 'quiet') { player.duckTo(0.25, 2.5); this.ducked = true; }
    }
  }

  restoreMusic(startPlaying) {
    if (this.ducked) { player.duckTo(1, 2); this.ducked = false; }
    if (startPlaying && this.pausedByTimer && !player.playing) player.play();
    this.pausedByTimer = false;
  }

  finish(skipped = false) {
    const p = this.p, c = this.cfg;
    this.rollDay();
    if (p.phase === 'focus') {
      this.closeSeg(skipped ? Date.now() : p.endsAt); // 화면이 꺼져 늦게 알았어도 끝 시각까지만
      if (!skipped) { p.done += 1; p.today += 1; }
      const every = Math.max(2, Number(c.every) || 4);
      const next = p.done > 0 && p.done % every === 0 ? 'long' : 'short';
      if (c.chime) player.chime('down', c.chimeVolume);
      this.enter(next, true);
      this.emit('phase');
    } else {
      if (c.chime) player.chime('up', c.chimeVolume);
      this.enter('focus', !!c.autoNext);
      this.emit('phase');
    }
  }

  // ── 수면 타이머 ──
  setSleep(mode, minutes = 0) {
    if (this.sleep.fading) player.postTo(1, 0.3);
    this.sleep = { mode, endsAt: mode === 'time' ? Date.now() + minutes * 60000 : 0, fading: false, minutes };
    player.stopAfterTrack = mode === 'track';
    this.emit('sleep');
  }

  sleepRemaining() { return this.sleep.mode === 'time' ? Math.max(0, this.sleep.endsAt - Date.now()) : 0; }

  tick() {
    if (!this.ready) return;
    const p = this.p;
    if (p.running && Date.now() >= p.endsAt) this.finish(false);
    if (p.running) this.emit('tick');
    const s = this.sleep;
    if (s.mode === 'time') {
      const left = s.endsAt - Date.now();
      if (left <= 8000 && !s.fading) { s.fading = true; player.postTo(0, Math.max(0.5, left / 1000)); }
      if (left <= 0) {
        player.pause();
        ambient.stopAll();
        setTimeout(() => player.postTo(1, 0.05), 2500);
        this.sleep = { mode: 'off', endsAt: 0, fading: false };
        this.emit('sleep');
        this.emit('sleep-done');
      } else this.emit('sleep-tick');
    }
  }

  changed() {
    store.save();
    this.emit('change');
  }
}

export const timers = new Timers();
// 휴식 중에 사용자가 직접 음악을 틀면 그 뒤로는 사용자 몫(다시 멈췄으면 집중 때 저절로 틀지 않는다)
player.on('state', () => { if (player.playing) timers.pausedByTimer = false; });
player.on('sleep-done', () => {
  timers.sleep = { mode: 'off', endsAt: 0, fading: false };
  timers.emit('sleep');
  timers.emit('sleep-done');
});
