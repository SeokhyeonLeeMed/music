// 순공 시간(2026-12-12 사용자 요청). 따로 스톱워치를 두지 않고 집중 타이머를 쓴다: 집중 단계가 도는 동안을 공부한 시간으로 적는다
// (휴식·일시정지는 빼고). 엄격하게 가리지 않는다 — 사용자는 iPad의 다른 앱으로 공부하므로 화면이 꺼지거나 다른 앱으로 가도 센다.
//  - 기록 단위는 구간 {s 시작, e 끝, sub 과목 id|null, m 고친 시각, src 'timer'|'manual', del 지움}. 날짜는 새벽 5시에 바뀐다(dayOf).
//    밤을 넘긴 구간은 나누지 않고 보여 줄 때 하루 경계에서 자른다.
//  - 과목(cfg.subjects)·하루 목표(cfg.goal, 분, 0이면 없음)도 기록과 함께 둔다. 과목 없이도 쓸 수 있다(sub = null).
//    과목을 "빼도" 지난 기록의 이름·색이 남도록 지우지 않고 hidden으로 둔다. 색 칸(slot 0~7)은 한 번 정하면 바뀌지 않는다.
//  - 저장: 이 기기(localStorage sp-study) + 서버(루틴 점검 사이트와 같은 Supabase user_files, 그 사이트 저장 계정의 study/log.json).
//    계정 정보는 music/p/s.bin에 비밀번호로 잠겨 있다(tools/study/build_store.py). 모든 기기의 기록이 하나로 합쳐진다:
//    구간은 id마다 늦게 고친 쪽(m), 설정은 upd가 늦은 쪽. 루틴 점검 보고서(routine/_tools/report.mjs)도 이 줄을 읽는다.
//  - 무대 표시(켜고 끄기·크기)는 기기마다(store.s.settings.study).
import { kv, uid } from './util.js';

export const DAY_START_H = 5;
const LS = 'sp-study';
const AUTHK = 'sp-study-auth';
const p2 = (x) => String(x).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const parts = (key) => { const [y, m, d] = key.split('-').map(Number); return [y, m - 1, d]; };
/** 공부 날짜(새벽 5시 전은 전날) */
export const dayOf = (ms) => ymd(new Date(ms - DAY_START_H * 3600e3));
/** 그날이 시작하는 시각(그날 05:00) */
export const dayStart = (key) => { const [y, m, d] = parts(key); return new Date(y, m, d, DAY_START_H).getTime(); };
export const addDays = (key, n) => { const [y, m, d] = parts(key); return ymd(new Date(y, m, d + n)); };
export const weekday = (key) => { const [y, m, d] = parts(key); return new Date(y, m, d).getDay(); };
/** 그 주 월요일 */
export const weekOf = (key) => addDays(key, -((weekday(key) + 6) % 7));
export const today = () => dayOf(Date.now());

/** 2:05 (시:분), secs면 2:05:09 */
export function hm(ms, secs = false) {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60);
  return secs ? `${h}:${p2(m)}:${p2(t % 60)}` : `${h}:${p2(m)}`;
}
/** 말로: 2시간 5분 · 45분 · 0분 */
export function hmText(ms) {
  const m = Math.round(Math.max(0, ms) / 60000), h = Math.floor(m / 60);
  return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
}

// 과목 색: 차례가 정해진 8칸(dataviz 기본 범주 색 — 바로 옆끼리 색각 이상에서도 구별되게 검사한 차례). 9번째부터는 회색.
// 앱 바탕이 밝으면 light, 어두우면 dark(어두운 바탕 #0f1012·#16120e에서도 검사 통과)
export const SLOT_COLORS = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
};

const empty = () => ({ segs: {}, cfg: { subjects: [], goal: 0, upd: 0 } });

/** 두 기록 합치기: 구간은 id마다 m이 늦은 쪽(같으면 서버 쪽), 설정은 upd가 더 늦은 쪽 */
export function mergeData(local, remote) {
  const segs = { ...(remote.segs || {}) };
  let changed = false;
  for (const [id, x] of Object.entries(local.segs || {})) {
    const y = segs[id];
    if (!y || (x.m || 0) > (y.m || 0)) { segs[id] = x; changed = true; }
  }
  const lc = local.cfg || empty().cfg, rc = remote.cfg || empty().cfg;
  const cfg = (lc.upd || 0) > (rc.upd || 0) ? lc : rc;
  if (cfg !== rc) changed = true;
  return { segs, cfg, changed };
}

class Study extends EventTarget {
  constructor() {
    super();
    const d = kv.json(LS, null);
    this.d = d && d.segs ? d : empty();
    this.d.cfg ||= empty().cfg;
    this.rev = 0;
    this.memo = new Map();
    this.live = null;   // timer.js가 넣는다: () => 지금 재는 구간 {s, sub} | null
    this.remote = null; // {url, anon, email, password, uid, path}
    this.sy = { state: 'local', last: kv.json('sp-study-last', 0) || 0, busy: false, again: false, err: '', timer: 0 };
  }

  emit(type) { this.dispatchEvent(new CustomEvent(type)); }
  on(type, fn) { this.addEventListener(type, fn); }
  get cfg() { return this.d.cfg; }

  save() { kv.set(LS, JSON.stringify(this.d)); }
  changed() {
    this.rev++;
    this.memo.clear();
    this.save();
    this.emit('change');
    this.schedule();
  }

  // ── 구간 ──
  /** 구간을 더한다(10초 안 되는 것은 버림). 더한 id */
  addSeg(s, e, sub, src = 'timer') {
    s = Math.round(s); e = Math.round(e);
    if (!(e - s >= 10000)) return null;
    const id = uid();
    this.d.segs[id] = { s, e, sub: sub || null, m: Date.now(), src };
    this.changed();
    return id;
  }
  editSeg(id, patch) {
    const x = this.d.segs[id];
    if (!x) return;
    Object.assign(x, patch, { m: Date.now() });
    this.changed();
  }
  delSeg(id) { this.editSeg(id, { del: 1 }); }

  /** 지운 것을 빼고 모든 구간(+ 지금 재는 구간, e = 지금) */
  all(withLive = true) {
    const out = [];
    for (const [id, x] of Object.entries(this.d.segs)) if (!x.del && x.e > x.s) out.push({ id, ...x });
    const l = withLive && this.live?.();
    if (l) out.push({ id: '_live', s: l.s, e: Math.max(l.s, Date.now()), sub: l.sub || null, live: true });
    return out;
  }
  /** 그날 안에 든 부분: [{…구간, cs, ce(그날 경계에서 자른 시작·끝)}], 시작 순 */
  onDay(day, withLive = true) {
    const a = dayStart(day), b = dayStart(addDays(day, 1));
    return this.all(withLive).filter((x) => x.e > a && x.s < b)
      .map((x) => ({ ...x, cs: Math.max(x.s, a), ce: Math.min(x.e, b) }))
      .sort((p, q) => p.cs - q.cs);
  }
  /** 그날 합계(ms). 끝난 구간은 기억해 두고 지금 재는 구간만 매번 더한다 */
  total(day) {
    let closed = this.memo.get(day);
    if (closed == null) {
      closed = this.onDay(day, false).reduce((t, x) => t + x.ce - x.cs, 0);
      this.memo.set(day, closed);
    }
    const l = this.live?.();
    if (!l) return closed;
    const a = dayStart(day), b = dayStart(addDays(day, 1)), e = Date.now();
    return closed + Math.max(0, Math.min(e, b) - Math.max(l.s, a));
  }
  /** 과목별 합계(ms) — days: 날짜 목록 */
  bySubject(days) {
    const m = new Map();
    for (const day of days) for (const x of this.onDay(day)) m.set(x.sub, (m.get(x.sub) || 0) + x.ce - x.cs);
    return m;
  }
  /** 기록이 있는 첫날 */
  firstDay() {
    let s = Infinity;
    for (const x of this.all(false)) s = Math.min(s, x.s);
    return s === Infinity ? null : dayOf(s);
  }

  // ── 과목·목표 ──
  subjects(all = false) { return (this.cfg.subjects || []).filter((x) => all || !x.hidden); }
  subject(id) { return (this.cfg.subjects || []).find((x) => x.id === id) || null; }
  freeSlot(except) {
    const used = new Set(this.subjects().filter((x) => x.id !== except).map((x) => x.slot));
    for (let i = 0; i < 8; i++) if (!used.has(i)) return i;
    return -1;
  }
  touchCfg() { this.cfg.upd = Date.now(); this.changed(); }
  addSubject(name) {
    name = String(name || '').trim();
    if (!name) return null;
    const old = this.subjects(true).find((x) => x.name === name);
    if (old) { if (old.hidden) this.hideSubject(old.id, false); return old; }
    const x = { id: uid(), name, slot: this.freeSlot() };
    (this.cfg.subjects ||= []).push(x);
    this.touchCfg();
    return x;
  }
  renameSubject(id, name) {
    const x = this.subject(id);
    name = String(name || '').trim();
    if (!x || !name || x.name === name) return;
    x.name = name;
    this.touchCfg();
  }
  hideSubject(id, hidden = true) {
    const x = this.subject(id);
    if (!x) return;
    if (hidden) x.hidden = true;
    else {
      delete x.hidden;
      if (x.slot < 0 || this.subjects().some((y) => y.id !== id && y.slot === x.slot)) x.slot = this.freeSlot(id);
    }
    this.touchCfg();
  }
  /** 하루 목표(분, 0 = 없음) */
  get goal() { return Math.max(0, Number(this.cfg.goal) || 0); }
  setGoal(min) { this.cfg.goal = Math.max(0, Math.round(Number(min) || 0)); this.touchCfg(); }

  /** 과목 색(지금 바탕이 어두운지에 따라). null = 과목 없음 */
  color(sub, dark) {
    const x = sub ? this.subject(sub) : null;
    if (!x) return sub ? (dark ? '#8a8a8a' : '#9a9a9a') : null;
    return x.slot >= 0 ? SLOT_COLORS[dark ? 'dark' : 'light'][x.slot] : (dark ? '#8a8a8a' : '#9a9a9a');
  }
  name(sub) { return sub ? this.subject(sub)?.name || '지운 과목' : '과목 없음'; }

  // ── 서버 ──
  /** private.js가 비밀번호로 푼 저장 계정을 넣는다 → 바로 맞추고, 화면으로 돌아올 때·5분마다 다시 */
  setRemote(c) {
    if (!c || !c.url || this.remote) return;
    this.remote = c;
    this.sy.state = 'ok';
    this.syncNow();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.syncNow(); });
    setInterval(() => { if (!document.hidden) this.syncNow(); }, 5 * 60 * 1000);
  }
  schedule() {
    if (!this.remote) return;
    clearTimeout(this.sy.timer);
    this.sy.timer = setTimeout(() => this.syncNow(), 1500);
  }
  async token(force) {
    const R = this.remote;
    let a = kv.json(AUTHK, null);
    const post = async (q, body) => {
      const r = await fetch(`${R.url}/auth/v1/token?grant_type=${q}`, { method: 'POST', headers: { apikey: R.anon, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) throw new Error('로그인 실패');
      a = { at: j.access_token, rt: j.refresh_token, exp: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600) };
      kv.set(AUTHK, JSON.stringify(a));
      return a.at;
    };
    const login = () => post('password', { email: R.email, password: R.password });
    if (!force && a && a.exp > Date.now() / 1000 + 90) return a.at;
    if (a?.rt) return post('refresh_token', { refresh_token: a.rt }).catch(login);
    return login();
  }
  async rest(method, q, body, retried) {
    const R = this.remote, at = await this.token(retried);
    const r = await fetch(`${R.url}/rest/v1/${q}`, { method, headers: { apikey: R.anon, Authorization: `Bearer ${at}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && !retried) { kv.set(AUTHK, ''); return this.rest(method, q, body, true); }
    if (r.status === 409) return { conflict: true };
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 100)}`);
    return r.status === 204 ? [] : r.json();
  }
  rowQ() { return `user_files?user_id=eq.${this.remote.uid}&path=eq.${encodeURIComponent(this.remote.path || 'study/log.json')}`; }
  async readRow() { const rows = await this.rest('GET', `${this.rowQ()}&select=data,ver`); return rows && rows[0] ? rows[0] : null; }
  async writeRow(data, ver) {
    if (ver == null) { const r = await this.rest('POST', 'user_files', { user_id: this.remote.uid, path: this.remote.path || 'study/log.json', data, ver: 1 }); return r && r.conflict ? null : 1; }
    const rows = await this.rest('PATCH', `${this.rowQ()}&ver=eq.${ver}`, { data, ver: ver + 1 });
    return rows && rows.length ? ver + 1 : null;
  }
  setSync(state, err = '') { this.sy.state = state; this.sy.err = err; this.emit('sync'); }
  /** 서버와 맞추기: 받아 합치고, 이 기기에만 있던 것이 있으면 올린다(판 ver로 동시에 쓰기를 막음) */
  async syncNow() {
    if (!this.remote) return;
    if (this.sy.busy) { this.sy.again = true; return; }
    this.sy.busy = true;
    this.setSync('busy');
    const before = JSON.stringify(this.d);
    try {
      for (let tries = 0; ; tries++) {
        const row = await this.readRow();
        const remote = row?.data || empty();
        const mg = mergeData(this.d, remote);
        this.d = { segs: mg.segs, cfg: mg.cfg };
        if (row && !mg.changed) break;
        const v = await this.writeRow({ v: 1, segs: mg.segs, cfg: mg.cfg, upd: Date.now() }, row ? row.ver : null);
        if (v != null) break;
        if (tries >= 3) throw new Error('다른 기기와 동시에 저장하는 중입니다');
      }
      this.save();
      this.sy.last = Date.now();
      kv.set('sp-study-last', String(this.sy.last));
      this.setSync('ok');
      if (JSON.stringify(this.d) !== before) { this.rev++; this.memo.clear(); this.emit('change'); }
    } catch (e) {
      this.setSync('err', String(e?.message || e));
      clearTimeout(this.sy.timer);
      this.sy.timer = setTimeout(() => this.syncNow(), 30000);
    } finally {
      this.sy.busy = false;
      if (this.sy.again) { this.sy.again = false; this.syncNow(); }
    }
  }
}

export const study = new Study();
