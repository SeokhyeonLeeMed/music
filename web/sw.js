// 내 곡 중계(서비스 워커). iPad·iPhone은 blob 주소의 곡을 재생하지 못하는 일이 있어,
// <audio>에는 평범한 주소 pv/<파일>?s=<저장소>를 주고 여기서 암호문을 받아 풀어 그 주소의 응답으로 돌려준다.
// 파일은 여전히 암호문으로만 올라가 있다. 열쇠는 private.js가 IndexedDB(sp-sw)에 둔 것(잠그기로 지움).
// iOS <audio>는 Range 요청(bytes=0-1 등)으로 읽으므로 206 응답을 한다. 풀어 둔 곡은 최근 3곡만 메모리에.
const DB = 'sp-sw';
let keyP = null;
const plainCache = new Map(); // file → Promise<ArrayBuffer>

function idbGet(k) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const q = r.result.transaction('kv').objectStore('kv').get(k);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    };
  });
}

function getKey() {
  if (!keyP) {
    keyP = (async () => {
      const raw = await idbGet('key');
      if (!raw) throw new Error('열쇠 없음');
      return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    })();
    keyP.catch(() => { keyP = null; });
  }
  return keyP;
}

const shardBase = (n) => new URL(n ? `/music-p${n}/` : 'music/p/', self.registration.scope);

function plain(file, shard) {
  let p = plainCache.get(file);
  if (p) { plainCache.delete(file); plainCache.set(file, p); return p; } // 최근에 쓴 것을 뒤로
  p = (async () => {
    const r = await fetch(new URL(file, shardBase(shard)));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const a = new Uint8Array(await r.arrayBuffer());
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: a.slice(0, 12) }, await getKey(), a.slice(12));
  })();
  plainCache.set(file, p);
  p.catch(() => plainCache.delete(file));
  while (plainCache.size > 3) plainCache.delete(plainCache.keys().next().value);
  return p;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'key') { keyP = null; plainCache.clear(); }
  if (d.type === 'warm' && d.file) plain(d.file, d.shard || 0).catch(() => {});
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (!u.href.startsWith(self.registration.scope)) return;
  const m = u.pathname.match(/\/pv\/([0-9a-f]{20}\.bin)$/);
  if (!m) return; // 나머지는 손대지 않는다(캐시도 하지 않음)
  const shard = Number(u.searchParams.get('s') || 0);
  e.respondWith((async () => {
    let buf;
    try { buf = await plain(m[1], shard); } catch (err) { return new Response(String(err), { status: 502 }); }
    const n = buf.byteLength;
    const head = { 'Content-Type': 'audio/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const range = e.request.headers.get('range');
    const mm = range && /bytes=(\d*)-(\d*)/.exec(range);
    if (!mm) return new Response(buf, { status: 200, headers: { ...head, 'Content-Length': String(n) } });
    let s, end;
    if (mm[1] === '' && mm[2] !== '') { s = Math.max(0, n - Number(mm[2])); end = n - 1; } // 끝에서 N바이트
    else { s = Number(mm[1] || 0); end = mm[2] === '' ? n - 1 : Math.min(Number(mm[2]), n - 1); }
    if (s >= n || s > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${n}` } });
    return new Response(buf.slice(s, end + 1), { status: 206, headers: { ...head, 'Content-Range': `bytes ${s}-${end}/${n}`, 'Content-Length': String(end - s + 1) } });
  })());
});
