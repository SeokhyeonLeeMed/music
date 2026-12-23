// 두 가지 실행 방식을 같은 화면 코드로 돌리기 위한 층.
//  - server  : 로컬 앱(server.py). 보관함 폴더 읽기·태그 쓰기·탐색기 열기까지 된다.
//  - browser : GitHub Pages 같은 정적 사이트. 사용자가 고른 음악 폴더를 브라우저가 직접 읽는다.
//              음악 파일은 어디에도 올라가지 않는다. 상태는 이 브라우저(localStorage)에만 저장된다(막혀 있으면 이번 방문 동안만 — util.js의 kv).
import { api, kv } from './util.js';
import { readTags } from './tags.js';
import { priv, fileUrl, loadFile, artUrl as privArtUrl, swUrl, swWarm } from './private.js';

const AUDIO_RE = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|webm)$/i;

// ═════════ 기본 곡(web/music/catalog.json, 사이트에 함께 올라가는 저작권 없는 녹음) ═════════
export const catalog = new Map(); // id → track
async function loadCatalog() {
  if (catalog.size) return [...catalog.values()];
  try {
    const r = await fetch('music/catalog.json', { cache: 'no-cache' });
    if (!r.ok) return [];
    const d = await r.json();
    d.tracks.forEach((t, i) => {
      const id = `pd-${t.id}`;
      catalog.set(id, {
        ...t, id, source: 'builtin', url: `music/${t.file}`, path: `기본 곡/${t.file}`, folder: '기본 곡', ext: 'mp3',
        artist: t.composer, album: t.work || t.title, trackNo: t.movement || 0, hasArt: false, added: 0,
        sortKey: `0-${String(t.order ?? i).padStart(5, '0')}`,
      });
    });
  } catch { /* 목록 없음 */ }
  // 내 곡(비밀번호로 푼 목록, private.js)
  priv.tracks.forEach((t, i) => {
    const id = `pv-${t.id}`;
    catalog.set(id, {
      ...t, id, source: 'private', path: `내 곡/${t.title}`, folder: '내 곡', ext: 'm4a',
      artist: t.composer, trackNo: t.trackNo || 0, hasArt: !!t.art, added: 0, sortKey: `1-${String(t.order ?? i).padStart(5, '0')}`,
    });
  });
  return [...catalog.values()];
}

/** 기본 곡은 주소 문자열, 내 곡은 받아서 푼 blob 주소(이미 풀어 두었으면 문자열 — 누른 순간 재생되게) */
function catalogUrl(id) {
  const t = catalog.get(id);
  if (!t) return null;
  if (t.source !== 'private') return t.url;
  return swUrl(t.file, t.shard) || fileUrl(t.file) || loadFile(t.file, t.shard);
}
/** 내 곡 표지(풀어 둔 blob 주소, 아직이면 null — 풀리면 private.js onArt가 알린다) */
function catalogArt(id) {
  const t = catalog.get(id);
  return t?.source === 'private' && t.art ? privArtUrl(t.art) : null;
}
/** 다음 곡을 미리 풀어 둔다(화면이 꺼져 있어도 곡이 바로 이어지게) */
export function prefetch(id) {
  const t = catalog.get(id);
  if (t?.source === 'private') {
    if (swUrl(t.file, t.shard)) swWarm(t.file, t.shard); // 서비스 워커가 미리 풀어 둔다
    else if (!fileUrl(t.file)) loadFile(t.file, t.shard).catch(() => {});
  }
  if (t?.art) catalogArt(id);
}
export const privateFile = (id) => catalog.get(id)?.source === 'private' ? catalog.get(id).file : null;
const withCatalog = async (lib) => ({ ...lib, tracks: [...(await loadCatalog()), ...lib.tracks] });

// ═════════ 서버 ═════════
const server = {
  mode: 'server',
  caps: { tags: true, reveal: true, paths: true, persistentImport: true },
  loadLibrary: async () => withCatalog(await api.get('api/library')),
  loadState: () => api.get('api/state'),
  saveState: (s) => api.put('api/state', s),
  saveStateNow: (s) => api.keepalivePut('api/state', s),
  audioUrl: (id) => catalogUrl(id) || `audio/${id}`,
  artUrl: (id) => (catalog.has(id) ? catalogArt(id) : `art/${id}`),
  rescan: async () => withCatalog(await api.post('api/rescan')),
  async importFile(f) {
    const r = await fetch(`api/import?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f, headers: { 'X-Study-Player': '1' } });
    const t = await r.json();
    if (!r.ok) throw new Error(t.error);
    return t;
  },
  updateTags: (id, fields) => api.patch(`api/track/${id}`, fields),
  reveal: (id) => api.post(`api/reveal/${id}`),
  addFolder: async (path) => withCatalog(await api.post('api/folders', { action: 'add', path })),
  removeFolder: async (path) => withCatalog(await api.post('api/folders', { action: 'remove', path })),
  async pickFolder() {
    const r = await api.post('api/pick-folder');
    return r.path ? server.addFolder(r.path) : null;
  },
  heartbeat: () => api.post('api/heartbeat').catch(() => {}),
};

// ═════════ 브라우저 ═════════
const STATE_KEY = 'study-player:state';
const META_KEY = 'study-player:meta'; // 곡 정보 편집(파일은 못 고치므로 이 브라우저에만 덮어씀)

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('study-player', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('roots', { keyPath: 'name' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbAll() {
  const db = await idb();
  return new Promise((res, rej) => {
    const q = db.transaction('roots').objectStore('roots').getAll();
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
async function idbPut(v) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('roots', 'readwrite');
    tx.objectStore('roots').put(v);
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
}
async function idbDel(name) {
  const db = await idb();
  return new Promise((res) => {
    const tx = db.transaction('roots', 'readwrite');
    tx.objectStore('roots').delete(name);
    tx.oncomplete = res;
  });
}

/** 경로 → 16자리 아이디(같은 파일이면 언제나 같은 값, 플레이리스트가 다음 방문에도 이어지도록) */
function pathId(p) {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < p.length; i++) {
    const c = p.charCodeAt(i);
    a ^= c; a = Math.imul(a, 16777619);
    b = (Math.imul(b, 33) + c) | 0;
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

const browser = {
  mode: 'browser',
  caps: { tags: false, reveal: false, paths: false, persistentImport: false },
  supported: typeof window.showDirectoryPicker === 'function',
  roots: [],         // {name, handle}
  entries: new Map(), // id → {file?, handle?, path}
  tracks: [],
  pending: [],       // 다시 허락이 필요한 폴더
  session: [],       // 이번 방문에만 쓰는 파일(폴더 열기를 못 쓰는 브라우저, 끌어 놓은 파일)
  arts: new Map(),

  async loadState() {
    return kv.json(STATE_KEY, null) || {};
  },
  saveState(s) {
    kv.set(STATE_KEY, JSON.stringify(s));
    return Promise.resolve();
  },
  saveStateNow(s) { browser.saveState(s); },

  async loadLibrary() {
    browser.roots = browser.supported ? await idbAll().catch(() => []) : [];
    return browser.scan();
  },

  async scan() {
    const meta = kv.json(META_KEY, {});
    const found = [];
    const hidden = new Set();
    browser.pending = [];
    for (const r of browser.roots) {
      let perm = 'denied';
      try { perm = await r.handle.queryPermission({ mode: 'read' }); } catch { /* 지원 안 함 */ }
      if (perm !== 'granted') { browser.pending.push(r); continue; }
      await walk(r.handle, r.name, found, hidden);
    }
    for (const f of browser.session) found.push(f);
    const entries = new Map();
    const tracks = [];
    const now = Date.now();
    await pool(found.filter((f) => !hidden.has(f.name.toLowerCase())), 6, async (f) => {
      const id = pathId(f.path);
      const file = f.file || (await f.handle.getFile());
      let m;
      try { m = await readTags(file); } catch { m = {}; }
      if (!m.duration) m.duration = await probeDuration(file);
      if (m.art) browser.arts.set(id, URL.createObjectURL(m.art));
      const stem = f.name.replace(/\.[^.]+$/, '');
      let title = m.title, composer = m.composer || '', trackNo = m.trackNo || 0;
      if (!title) {
        let st = stem;
        const mm = st.match(/^(\d{1,3})[\s._-]+(.*)$/);
        if (mm) { trackNo = trackNo || Number(mm[1]); st = mm[2]; }
        if (st.includes(' - ') && !composer) [composer, st] = [st.slice(0, st.indexOf(' - ')), st.slice(st.indexOf(' - ') + 3)];
        title = st;
      }
      const t = {
        id, path: f.path, folder: f.path.split('/').slice(-2, -1)[0] || '', ext: f.name.split('.').pop().toLowerCase(),
        title, composer: composer || m.artist || '', artist: m.artist || '', performer: m.performer || '',
        album: m.album || f.path.split('/').slice(-2, -1)[0] || '', trackNo, duration: m.duration || 0,
        hasArt: !!m.art, size: file.size, added: file.lastModified || now, category: m.category || 'other', source: 'local',
      };
      Object.assign(t, meta[id] || {});
      tracks.push(t);
      entries.set(id, f);
    });
    tracks.sort((a, b) => a.album.localeCompare(b.album) || (a.trackNo || 9999) - (b.trackNo || 9999) || a.title.localeCompare(b.title));
    browser.entries = entries;
    browser.tracks = tracks;
    tracks.unshift(...(await loadCatalog()));
    const names = browser.roots.map((r) => r.name);
    return {
      tracks, folders: names, configFolders: names, importFolder: '',
      pending: browser.pending.map((r) => r.name), supported: browser.supported, sessionCount: browser.session.length,
    };
  },

  rescan: () => browser.scan(),

  /** 사용자가 단추를 눌렀을 때만 부른다(권한 요청에 사용자 동작이 필요) */
  async grant() {
    for (const r of browser.pending) {
      try { await r.handle.requestPermission({ mode: 'read' }); } catch { /* 거절 */ }
    }
    return browser.scan();
  },

  async pickFolder() {
    if (!browser.supported) return null;
    let handle;
    try {
      handle = await window.showDirectoryPicker({ id: 'study-player-music', mode: 'read', startIn: 'music' });
    } catch (e) {
      if (e.name === 'AbortError') return null;
      throw e;
    }
    for (const r of browser.roots) if (await r.handle.isSameEntry?.(handle)) return browser.scan();
    let name = handle.name, k = 2;
    while (browser.roots.some((r) => r.name === name)) name = `${handle.name} (${k++})`;
    const root = { name, handle };
    await idbPut(root);
    browser.roots.push(root);
    return browser.scan();
  },

  async removeFolder(name) {
    await idbDel(name);
    browser.roots = browser.roots.filter((r) => r.name !== name);
    return browser.scan();
  },

  /** 폴더 열기를 못 쓰는 브라우저: <input webkitdirectory>나 끌어 놓은 파일을 이번 방문에만 쓴다 */
  async addSessionFiles(files) {
    for (const file of files) {
      if (!AUDIO_RE.test(file.name)) continue;
      const path = `이번 방문/${file.webkitRelativePath || file.name}`;
      if (!browser.session.some((s) => s.path === path)) browser.session.push({ name: file.name, path, file });
    }
    return browser.scan();
  },

  async importFile(f) {
    await browser.addSessionFiles([f]);
    return browser.tracks.find((t) => t.path.endsWith(f.name)) || null;
  },

  audioUrl(id) {
    if (catalog.has(id)) return catalogUrl(id); // 문자열을 바로 돌려줘야 누른 순간 재생이 시작된다
    return (async () => {
      const e = browser.entries.get(id);
      if (!e) throw new Error('없는 곡');
      const file = e.file || (await e.handle.getFile());
      // 지금 곡과 미리 받는 다음 곡이 함께 열려 있으므로 최근 셋은 남긴다
      const u = URL.createObjectURL(file), old = (browser.urls ||= []);
      old.push(u); if (old.length > 3) URL.revokeObjectURL(old.shift());
      return u;
    })();
  },
  artUrl: (id) => (catalog.has(id) ? catalogArt(id) : browser.arts.get(id) || null),

  async updateTags(id, fields) {
    const meta = kv.json(META_KEY, {});
    meta[id] = { ...(meta[id] || {}), ...fields };
    kv.set(META_KEY, JSON.stringify(meta));
    const t = browser.tracks.find((x) => x.id === id);
    Object.assign(t, fields);
    return { ...t };
  },
  reveal: async () => {},
  addFolder: async () => null,
  heartbeat: () => {},
};

async function walk(dir, prefix, out, hidden) {
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.') || name.startsWith('_')) {
      if (name === '_source.json' && h.kind === 'file') {
        try {
          const src = JSON.parse(await (await h.getFile()).text());
          hidden.add(String(src.sourceAudio || '').split(/[\\/]/).pop().toLowerCase());
        } catch { /* 무시 */ }
      }
      continue;
    }
    if (h.kind === 'directory') await walk(h, `${prefix}/${name}`, out, hidden);
    else if (AUDIO_RE.test(name)) out.push({ name, path: `${prefix}/${name}`, handle: h });
  }
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

function probeDuration(file) {
  return new Promise((res) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    const done = (v) => { URL.revokeObjectURL(url); res(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => done(0);
    setTimeout(() => done(0), 8000);
    a.src = url;
  });
}

// ═════════ 고르기 ═════════
export let backend = server;

export async function detectBackend() {
  if (/\.github\.io$/i.test(location.hostname) || location.protocol === 'file:') { backend = browser; return backend; }
  try {
    const r = await fetch('api/ping', { cache: 'no-store' });
    if (r.ok && (await r.json()).app === 'study-player') { backend = server; return backend; }
  } catch { /* 정적 사이트 */ }
  backend = browser;
  return backend;
}
