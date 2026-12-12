// 상태: 보관함(서버가 준 곡 목록) + 사용자 상태(플레이리스트·설정 등, data/state.json에 저장)
import { debounce, uid } from './util.js';
import { backend } from './backend.js';

/** 2026-12-03에 더한 잔잔한 곡(히사이시 조 결의 퍼블릭 도메인 곡) — 이미 있는 "잔잔한 곡" 플레이리스트에 넣어 준다 */
const CALM_2026_12_03 = new Set([
  'satie-gymnopedies-no-1-lent-et-douloureux-01', 'debussy-deux-arabesques-l-66-no-1-in-e-major-01',
  'debussy-preludes-book-1-l-117-no-8-la-fille-aux-cheveux-de-l-01', 'ravel-pavane-pour-une-infante-defunte-m-19-01',
  'schumann-kinderszenen-op-15-no-7-traumerei-01', 'elgar-salut-d-amour-op-12-01', 'massenet-thais-meditation-01',
  'saint-saens-le-carnaval-des-animaux-no-13-le-cygne-01',
]);

/** 분류(왼쪽 "분류" 아래, 플레이리스트보다 밑에 나온다) */
export const CATEGORIES = [
  ['piano', '피아노 독주'], ['orchestra', '관현악'], ['concerto', '협주곡'], ['chamber', '실내악'],
  ['solo', '기악 독주'], ['vocal', '성악'], ['jazz', '재즈'], ['christmas', '크리스마스 캐롤'],
  ['kpop', '가요'], ['jpop', 'J-pop'], ['game', '게임 음악'], ['lofi', 'Lo-fi'], ['other', '기타'],
];
export const CATEGORY_NAME = Object.fromEntries(CATEGORIES);

export const DEFAULT_STATE = {
  v: 1,
  settings: {
    theme: 'turntable',
    turntable: { wood: 'walnut', vinyl: 'black' },
    cassette: { shell: 'smoke', display: 'cyan' },
    modern: { mode: 'system', accent: '#2f5bea', spectrum: true },
    font: 'plex',
    reduceMotion: false,
    fadeOnPause: true,
    audioMode: 'auto',
    resumeOnStart: false,
    eq: { on: false, preset: 'flat', gains: [0, 0, 0, 0, 0] },
    pomodoro: { focus: 25, short: 5, long: 15, every: 4, breakMusic: 'pause', autoNext: true, chime: true, chimeVolume: 0.6 },
    ambient: { vol: {}, master: 0.8, autoScene: true, last: [] },
    scene: { view: 'live', prevView: 'live', asmrKind: 'asmr', noiseColor: true, hud: { clock: true, date: true, weather: true, sun: true } },
    study: { hud: true, size: 1 }, // 무대 위 순공 시간 보이기·크기(기기마다)
  },
  ui: { focus: false, pomoVisible: false, sideOpen: false, themeBeforeScene: null },
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'all',
  playlists: [],
  favorites: [],
  recent: [],
  view: { type: 'library', id: null },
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
    this.pruneBuiltin();
    if (this.firstRun) this.seed();
    else this.addNewCalm();
    this.seedGroups();
  }

  /** 기본 플레이리스트(2026-12-08 사용자 요청): Classical = 기본 곡 중 클래식 전부, Casual = 내 곡 중 group "casual"
   *  (새로 받은 앨범 중 가사 있는 곡과 RADWIMPS — 가사 없는 곡은 2026-12-10부터 뺌), Jazz = 재즈 전부. 이름이 같은 플레이리스트가 있으면 거기에 더한다.
   *  `groupSeen[이름]` = 이미 넣어 준 곡 — 나중에 곡이 늘면 새 곡만 더하고, 사용자가 뺀 곡은 다시 넣지 않는다.
   *  기기마다(localStorage) 따로라 내 곡 목록이 풀린 뒤에 한다. */
  seedGroups() {
    const all = this.lib.tracks;
    if (!all.some((t) => t.source === 'private')) return;
    const CLASSICAL = new Set(['piano', 'orchestra', 'concerto', 'chamber', 'solo', 'vocal']);
    const defs = [
      ['Classical', (t) => t.source === 'builtin' && CLASSICAL.has(t.category)],
      ['Casual', (t) => t.source === 'private' && t.group === 'casual'],
      ['Jazz', (t) => t.source !== 'local' && t.category === 'jazz'],
    ];
    const seen = (this.s.groupSeen ||= {});
    const out = (this.s.groupOut ||= {});
    let dirty = false;
    for (const [name, pick] of defs) {
      const prev = new Set(seen[name] || []);
      // 예전에 넣어 준 곡 중 이제 조건에 안 맞는 곡(2026-12-10 사용자: "Casual에는 가사가 없는 곡은 포함하지 말 것" —
      // 가사 없는 곡은 group이 casual이 아니게 됨)을 한 번만 뺀다. groupOut에 적어 두어 사용자가 다시 넣은 곡은 그대로 둔다.
      const done = new Set(out[name] || []);
      const gone = [...prev].filter((id) => { const t = this.tracks.get(id); return t && !pick(t) && !done.has(id); });
      if (gone.length) {
        const g = new Set(gone);
        const p = this.s.playlists.find((x) => x.name === name);
        if (p && p.trackIds.some((id) => g.has(id))) {
          p.trackIds = p.trackIds.filter((id) => !g.has(id));
          p.updated = Date.now();
          this.emit('change', { what: 'playlists', id: p.id });
        }
        out[name] = [...done, ...gone];
        dirty = true;
      }
      const fresh = all.filter(pick).map((t) => t.id).filter((id) => !prev.has(id));
      if (!fresh.length) continue;
      let p = this.s.playlists.find((x) => x.name === name);
      if (!p) p = this.createPlaylist(name, []);
      const have = new Set(p.trackIds);
      p.trackIds.push(...fresh.filter((id) => !have.has(id)));
      p.updated = Date.now();
      seen[name] = [...prev, ...fresh];
      this.changed('playlists', p.id);
    }
    if (dirty) this.save();
  }

  /** 나중에 더한 잔잔한 기본 곡을 이미 만들어 둔 "잔잔한 곡" 플레이리스트에 한 번만 넣는다.
   *  `calmSeen` = 이미 넣어 준(또는 처음부터 있던) 곡 — 사용자가 뺀 곡은 다시 넣지 않는다. */
  addNewCalm() {
    const calm = this.lib.tracks.filter((t) => t.source === 'builtin' && t.calm).map((t) => t.id);
    if (!calm.length) return;
    const bare = (id) => id.replace(/^pd-/, '');
    if (!Array.isArray(this.s.calmSeen)) this.s.calmSeen = calm.filter((id) => !CALM_2026_12_03.has(bare(id)));
    const fresh = calm.filter((id) => !this.s.calmSeen.includes(id));
    if (!fresh.length) return;
    const p = this.s.playlists.find((x) => x.name === '잔잔한 곡');
    if (p) {
      const add = fresh.filter((id) => !p.trackIds.includes(id));
      let at = 0; // 기본 곡 다음, 내 폴더 곡 앞(처음 만들 때와 같은 차례)
      p.trackIds.forEach((id, i) => { if (this.tracks.get(id)?.source === 'builtin') at = i + 1; });
      p.trackIds.splice(at, 0, ...add);
      p.updated = Date.now();
      this.changed('playlists', p.id);
    }
    this.s.calmSeen.push(...fresh);
    this.save();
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

  /** 브라우저 판: 처음엔 폴더가 없어 곡이 없다가 나중에 생기므로 그때 기본 플레이리스트를 만든다 */
  seedIfEmpty() {
    if (!this.s.seeded && !this.s.playlists.length && this.lib.tracks.length) { this.seed(); }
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

  /** 처음 켰을 때: 기본 앨범에서 잔잔한 곡만 모은 플레이리스트를 하나 만들어 둔다 */
  seed() {
    const calm = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 13, 15, 16, 24];
    const builtin = this.lib.tracks.filter((t) => t.source === 'builtin' && t.calm).map((t) => t.id);
    const local = this.lib.tracks
      .filter((t) => t.album === 'The Best of Classical Piano' && calm.includes(t.trackNo))
      .sort((a, b) => a.trackNo - b.trackNo)
      .map((t) => t.id);
    const ids = [...builtin, ...local];
    if (ids.length) { this.createPlaylist('잔잔한 곡', ids); this.s.seeded = true; }
    this.s.calmSeen = builtin;
    this.save();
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
    if (this.s.view.type === 'playlist' && this.s.view.id === id) this.s.view = { type: 'library', id: null };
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
