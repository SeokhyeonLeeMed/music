// 상태: 보관함(서버가 준 곡 목록) + 사용자 상태(플레이리스트·설정 등, data/state.json에 저장)
import { debounce, uid } from './util.js';
import { backend } from './backend.js';

/** 곡마다 하나씩 붙은 분류. 화면에는 믹스(MIXES)와 클래식 안의 거르개로만 나온다 */
export const CATEGORIES = [
  ['piano', '피아노 독주'], ['orchestra', '관현악'], ['concerto', '협주곡'], ['chamber', '실내악'],
  ['solo', '기악 독주'], ['vocal', '성악'], ['jazz', '재즈'], ['christmas', '크리스마스 캐롤'],
  ['kpop', '가요'], ['jpop', 'J-pop'], ['game', '게임 음악'], ['lofi', 'Lo-fi'], ['other', '기타'],
];
export const CATEGORY_NAME = Object.fromEntries(CATEGORIES);

const CLASSICAL = new Set(['piano', 'orchestra', 'concerto', 'chamber', 'solo', 'vocal']);
/** 내 폴더의 피아노 앨범에서 잔잔한 곡(트랙 번호) */
const CALM_LOCAL = new Set([1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 13, 15, 16, 24]);
const isCalm = (t) => !!t.calm || (t.album === 'The Best of Classical Piano' && CALM_LOCAL.has(t.trackNo));
const isPop = (t) => t.source === 'private' && (t.category === 'jpop' || t.category === 'kpop');
/** 믹스: 보관함에서 그때그때 골라 만드는 목록. 곡이 늘면 저절로 들어간다(고칠 수 없음, 플레이리스트로 떠낼 수는 있음).
 *  한 곡이 어느 믹스에도 들지 않는 일이 없게 한다(시험 e2e가 확인). */
export const MIXES = [
  { id: 'calm', name: '잔잔하게', pick: isCalm },
  { id: 'focus', name: '가사 없이', pick: (t) => isCalm(t) || t.category === 'lofi' || t.category === 'game' || (isPop(t) && t.group !== 'casual' && !t.yt) },
  { id: 'song', name: '노래', pick: (t) => isPop(t) && (t.group === 'casual' || !!t.yt) },
  { id: 'ost', name: 'OST와 연주곡', pick: (t) => isPop(t) && t.group !== 'casual' && !t.yt },
  { id: 'classical', name: '클래식', pick: (t) => CLASSICAL.has(t.category) },
  { id: 'jazz', name: '재즈', pick: (t) => t.category === 'jazz' },
  { id: 'lofi', name: 'Lo-fi와 게임', pick: (t) => t.category === 'lofi' || t.category === 'game' },
  { id: 'carol', name: '캐롤', pick: (t) => t.category === 'christmas' },
  { id: 'etc', name: '그 밖의 곡', pick: (t) => !t.category || t.category === 'other' || (!isPop(t) && (t.category === 'jpop' || t.category === 'kpop')) },
];
export const MIX = Object.fromEntries(MIXES.map((m) => [m.id, m]));

export const DEFAULT_STATE = {
  v: 1,
  settings: {
    theme: 'scene', // 'scene'(풍경) | 'turntable' | 'cassette' | 'cover'
    graphics: '3d', // 풍경 그림: '3d' | '2d'
    deckGraphics: '2d', // 턴테이블과 카세트 그림: '3d' | '2d'
    appearance: 'dark', // 'dark' | 'light' | 'system'
    cover: { spectrum: true },
    font: 'plex',
    reduceMotion: false,
    fadeOnPause: true,
    audioMode: 'auto',
    resumeOnStart: false,
    eq: { on: false, preset: 'flat', gains: [0, 0, 0, 0, 0] },
    pomodoro: { focus: 25, short: 5, long: 15, every: 4, breakMusic: 'pause', autoNext: true, chime: true, chimeVolume: 0.6, notify: true },
    ambient: { vol: {}, master: 0.8, autoScene: true, last: [] },
    scene: { view: 'live', prevView: 'live', noiseColor: true, face: 'auto', hud: { clock: true, date: true, weather: true, sun: true } },
    study: { hud: true, size: 1 }, // 무대 위 순공 시간 보이기·크기(기기마다)
  },
  ui: { focus: false, pomoVisible: true, tab: 'music', themeBeforeScene: null },
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'all',
  playlists: [],
  favorites: [],
  recent: [],
  view: { type: 'home', id: null },
  retired: {}, // 믹스로 바뀐 옛 기본 플레이리스트(되돌릴 때를 위한 사본)
  sort: { library: 'album' },
  playback: { ctx: null, list: [], order: [], pos: -1, queue: [], current: null, fromQueue: false, time: 0 },
  pomodoro: { phase: 'idle', running: false, endsAt: 0, remaining: 0, done: 0, day: '', today: 0, seg: null, subject: null },
};

function merge(def, val) {
  if (Array.isArray(def)) return Array.isArray(val) ? val : def.slice();
  if (def && typeof def === 'object') {
    const out = {};
    for (const k of Object.keys(def)) out[k] = merge(def[k], val?.[k]);
    for (const k of Object.keys(val || {})) if (!(k in out)) out[k] = val[k];
    return out;
  }
  return val === undefined || val === null ? def : val;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

class Store extends EventTarget {
  constructor() {
    super();
    this.s = clone(DEFAULT_STATE);
    this.tracks = new Map();
    this.libraryIds = [];
    this.lib = { tracks: [], folders: [] };
    this.firstRun = false;
    this.save = debounce(() => backend.saveState(this.s).catch((e) => console.warn('저장 실패', e)), 700);
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  on(type, fn) { this.addEventListener(type, (e) => fn(e.detail)); }

  async load() {
    const [lib, st] = await Promise.all([backend.loadLibrary(), backend.loadState()]);
    this.setLibrary(lib);
    this.firstRun = !st || !st.v;
    this.s = merge(DEFAULT_STATE, st || {});
    this.migrateLook(st);
    this.pruneBuiltin();
    this.retireSeeds();
  }

  /** 옛 설정(테마 다섯 가지 옵션)을 지금 모양으로 */
  migrateLook(old) {
    const st = this.s.settings, was = old?.settings;
    if (st.theme === 'modern') { st.theme = 'cover'; if (!was?.appearance && was?.modern?.mode) st.appearance = was.modern.mode; }
    if (!['scene', 'turntable', 'cassette', 'cover'].includes(st.theme)) st.theme = 'scene';
    if (this.s.ui.themeBeforeScene === 'modern') this.s.ui.themeBeforeScene = 'cover';
    for (const k of ['turntable', 'cassette', 'modern']) delete st[k];
  }

  /** 예전에 앱이 만들어 준 플레이리스트(잔잔한 곡·Classical·Casual·Jazz)는 이제 믹스가 맡는다.
   *  앱이 넣어 준 그대로면 치우고(사본은 retired), 사용자가 곡을 넣거나 뺐으면 플레이리스트로 남긴다. */
  retireSeeds() {
    const all = this.lib.tracks, priv = all.some((t) => t.source === 'private'), s = this.s, map = {};
    const same = (p, want) => { const have = p.trackIds.filter((id) => this.tracks.has(id)); return have.length === want.size && have.every((id) => want.has(id)); };
    const wantOf = { '잔잔한 곡': () => new Set(all.filter(isCalm).map((t) => t.id)), Classical: () => new Set(all.filter((t) => t.source === 'builtin' && CLASSICAL.has(t.category)).map((t) => t.id)),
      Casual: () => new Set(all.filter((t) => t.source === 'private' && t.group === 'casual').map((t) => t.id)), Jazz: () => new Set(all.filter((t) => t.source !== 'local' && t.category === 'jazz').map((t) => t.id)) };
    const mixOf = { '잔잔한 곡': 'calm', Classical: 'classical', Casual: 'song', Jazz: 'jazz' };
    for (const name of Object.keys(wantOf)) {
      if (s.retired[name] || ((name === 'Casual' || name === 'Jazz') && !priv)) continue;
      const p = s.playlists.find((x) => x.name === name);
      if (!p) continue;
      const want = wantOf[name](), seen = name === '잔잔한 곡' ? s.calmSeen : s.groupSeen?.[name];
      // 앱이 마지막으로 넣어 준 뒤에 늘어난 곡은 빼고 견준다
      if (Array.isArray(seen)) for (const id of [...want]) if (!seen.includes(id) && !p.trackIds.includes(id)) want.delete(id);
      if (!same(p, want)) continue;
      s.retired[name] = { ...p }; map[p.id] = mixOf[name];
    }
    if (!Object.keys(map).length) return;
    s.playlists = s.playlists.filter((p) => !map[p.id]);
    for (const v of [s.view, s.playback.ctx]) if (v?.type === 'playlist' && map[v.id]) { v.type = 'mix'; v.id = map[v.id]; }
    this.save();
  }

  /** 믹스의 곡(보관함 차례) */
  mixIds(id) { const m = MIX[id]; return m ? this.libraryIds.filter((x) => m.pick(this.tracks.get(x))) : []; }
  /** 곡이 있는 믹스. 캐롤은 11~12월에만 앞에 */
  mixes(now = new Date()) {
    const L = MIXES.map((m) => ({ ...m, ids: this.mixIds(m.id) })).filter((m) => m.ids.length);
    if (now.getMonth() >= 10) { const i = L.findIndex((m) => m.id === 'carol'); if (i > 2) L.splice(2, 0, ...L.splice(i, 1)); }
    return L;
  }

  /** 기본 곡 목록에서 빠진 곡(예: Goldberg 변주 30곡)을 플레이리스트·즐겨찾기·대기열에서 지운다.
   *  내 폴더 곡은 폴더를 아직 안 열었을 수도 있으니 건드리지 않는다. */
  pruneBuiltin() {
    if (![...this.tracks.values()].some((t) => t.source === 'builtin')) return; // 목록을 못 읽었으면 그대로
    const mine = [...this.tracks.values()].some((t) => t.source === 'private'); // 내 곡 목록을 풀었을 때만 그쪽도 정리
    const gone = (id) => typeof id === 'string' && (id.startsWith('pd-') || (mine && id.startsWith('pv-'))) && !this.tracks.has(id);
    let n = 0;
    const keep = (ids) => ids.filter((id) => (gone(id) ? (n++, false) : true));
    for (const p of this.s.playlists) p.trackIds = keep(p.trackIds);
    this.s.favorites = keep(this.s.favorites);
    this.s.recent = this.s.recent.filter((r) => !gone(r.id));
    const pb = this.s.playback;
    pb.queue = keep(pb.queue);
    if (pb.list.some(gone)) {
      const cur = pb.list[pb.order[pb.pos]];
      pb.list = pb.list.filter((id) => !gone(id));
      pb.order = [...pb.list.keys()];
      pb.pos = Math.max(-1, pb.list.indexOf(cur));
    }
    if (gone(pb.current)) { pb.current = null; pb.time = 0; }
    if (n) this.save();
  }

  setLibrary(lib) {
    this.lib = lib;
    this.tracks = new Map(lib.tracks.map((t) => [t.id, t]));
    this.libraryIds = lib.tracks.map((t) => t.id);
    this.emit('library');
  }

  upsertTrack(t) {
    this.libRev = (this.libRev || 0) + 1; // 앨범 묶음(list.js albums) 다시 세기
    const isNew = !this.tracks.has(t.id);
    this.tracks.set(t.id, t);
    if (isNew) this.libraryIds.push(t.id);
    else {
      const i = this.lib.tracks.findIndex((x) => x.id === t.id);
      if (i >= 0) this.lib.tracks[i] = t;
    }
    if (isNew) this.lib.tracks.push(t);
    this.emit('library');
  }

  // ── 플레이리스트 ──
  playlist(id) { return this.s.playlists.find((p) => p.id === id); }

  createPlaylist(name, ids = []) {
    const base = name || '새 플레이리스트';
    let nm = base, k = 2;
    while (this.s.playlists.some((p) => p.name === nm)) nm = `${base} ${k++}`;
    const p = { id: uid(), name: nm, trackIds: [...ids], created: Date.now(), updated: Date.now() };
    this.s.playlists.push(p);
    this.changed('playlists', p.id);
    return p;
  }

  renamePlaylist(id, name) {
    const p = this.playlist(id);
    if (!p || !name.trim()) return;
    p.name = name.trim();
    p.updated = Date.now();
    this.changed('playlists', id);
  }

  deletePlaylist(id) {
    this.s.playlists = this.s.playlists.filter((p) => p.id !== id);
    if (this.s.view.type === 'playlist' && this.s.view.id === id) this.s.view = { type: 'home', id: null };
    this.changed('playlists', id);
  }

  duplicatePlaylist(id) {
    const p = this.playlist(id);
    return p ? this.createPlaylist(`${p.name} 사본`, p.trackIds) : null;
  }

  addToPlaylist(id, ids) {
    const p = this.playlist(id);
    if (!p) return { added: 0, skipped: 0 };
    const have = new Set(p.trackIds);
    let added = 0, skipped = 0;
    for (const t of ids) {
      if (have.has(t)) { skipped++; continue; }
      p.trackIds.push(t);
      have.add(t);
      added++;
    }
    p.updated = Date.now();
    this.changed('playlist-items', id);
    return { added, skipped };
  }

  removeFromPlaylist(id, indices) {
    const p = this.playlist(id);
    if (!p) return;
    const drop = new Set(indices);
    p.trackIds = p.trackIds.filter((_, i) => !drop.has(i));
    p.updated = Date.now();
    this.changed('playlist-items', id);
  }

  /** 여러 줄을 한꺼번에 to 위치(원래 목록 기준 인덱스) 앞으로 옮긴다 */
  moveInPlaylist(id, indices, to) {
    const p = this.playlist(id);
    if (!p) return;
    const pick = new Set(indices);
    const moving = p.trackIds.filter((_, i) => pick.has(i));
    const before = indices.filter((i) => i < to).length;
    const rest = p.trackIds.filter((_, i) => !pick.has(i));
    rest.splice(to - before, 0, ...moving);
    p.trackIds = rest;
    p.updated = Date.now();
    this.changed('playlist-items', id);
    return { start: to - before, count: moving.length };
  }

  sortPlaylist(id, key) {
    const p = this.playlist(id);
    if (!p) return;
    const cmp = sorter(key, this.tracks);
    p.trackIds = [...p.trackIds].sort((a, b) => cmp(a, b));
    p.updated = Date.now();
    this.changed('playlist-items', id);
  }

  // ── 즐겨찾기·최근 ──
  isFav(id) { return this.s.favorites.includes(id); }

  toggleFav(id) {
    const f = this.s.favorites;
    const i = f.indexOf(id);
    if (i >= 0) f.splice(i, 1); else f.push(id);
    this.changed('favorites', id);
    return i < 0;
  }

  pushRecent(id) {
    this.s.recent = [{ id, t: Date.now() }, ...this.s.recent.filter((r) => r.id !== id)].slice(0, 100);
    this.changed('recent');
  }

  // ── 되돌리기용 ──
  snapshot() { return clone({ playlists: this.s.playlists, favorites: this.s.favorites, view: this.s.view }); }
  restore(snap) {
    Object.assign(this.s, clone(snap));
    this.changed('playlists');
    this.changed('playlist-items');
    this.changed('favorites');
  }

  changed(what, id) {
    this.save();
    this.emit('change', { what, id });
  }
}

export function sorter(key, tracks) {
  const g = (id) => tracks.get(id) || { title: '', composer: '', duration: 0, album: '', trackNo: 0, added: 0 };
  const s = (a, b) => a.localeCompare(b, 'ko', { sensitivity: 'base', numeric: true });
  switch (key) {
    case 'title': return (a, b) => s(g(a).title, g(b).title);
    case 'composer': return (a, b) => s(g(a).composer, g(b).composer) || s(g(a).title, g(b).title);
    case 'duration': return (a, b) => g(a).duration - g(b).duration;
    case 'duration-desc': return (a, b) => g(b).duration - g(a).duration;
    case 'added': return (a, b) => g(b).added - g(a).added;
    default: {
      // 기본 곡은 정해 둔 차례(작곡가 시대순), 그다음 내 폴더 곡은 앨범·트랙 번호 순
      const key = (id) => { const t = g(id); return t.sortKey || `1-${t.album}-${String(t.trackNo || 9999).padStart(5, '0')}-${t.title}`; };
      return (a, b) => s(key(a), key(b));
    }
  }
}

export const store = new Store();
