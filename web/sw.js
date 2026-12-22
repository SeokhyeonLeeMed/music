// 서비스 워커: 내 곡 중계와 배경 소리 이어 틀기.
// ① 내 곡 중계. iPad·iPhone은 blob 주소의 곡을 재생하지 못하는 일이 있어,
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
// ③ "쉴까요?" 알림을 누르면 열려 있는 화면으로 간다. 알림의 단추(쉬기·계속)는 화면(notify.js)에 넘긴다
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all[0];
    if (!c) return self.clients.openWindow('./');
    c.postMessage({ type: 'rest-ask', act: e.action || '' });
    return c.focus().catch(() => {});
  })());
});
// ② 배경 소리 이어 틀기(2026-12-12, iOS 직접 재생). <audio loop>는 끝에서 처음으로 되감을 때 빈다. 예전에는 두 재생기(A·B)가
// 서로 되감는 틈을 메웠는데, 실제 iPad에서 B가 0초에 멈춘 채 다시 돌지 않아(멈춤 표시 없이 시각 0, 자리를 옮겨도 0으로 돌아옴)
// 1~2분마다 소리가 비었다. 이제 화면(ambient.js)이 섞은 한 바퀴(16비트 스테레오 PCM)를 'amb-put'으로 넘기면, amb/<id>.wav 주소에
// 그 바퀴를 수백 번 이어 붙인 긴 WAV(2 GB 아래, 44.1 kHz면 약 3.4시간)를 요청받은 범위만 그때그때 만들어 준다.
// <audio> 하나가 몇 시간 동안 되감기 없이 돈다. 서비스 워커가 다시 켜져도 이어지게 한 바퀴를 Cache Storage(sp-amb)에도 둔다.
const AMB_CACHE = 'sp-amb';
const AMB_MAX = 0x7fff0000; // WAV 크기 칸을 부호 있는 32비트로 읽는 곳이 있어 2 GB 아래로
const amb = new Map();      // id → Promise<info> (최근 3개)
const ambKey = (id) => new Request(new URL(`amb/${id}.pcm`, self.registration.scope));

function wavHeader(sr, dataBytes) {
  const v = new DataView(new ArrayBuffer(44));
  const w = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, dataBytes, true);
  return new Uint8Array(v.buffer);
}
function ambInfo(pcm, sr) {
  const loop = pcm.byteLength, dataBytes = Math.max(1, Math.floor((AMB_MAX - 44) / loop)) * loop;
  return { pcm, sr, loop, dataBytes, total: 44 + dataBytes, head: wavHeader(sr, dataBytes) };
}
function ambGet(id) {
  let p = amb.get(id);
  if (p) return p;
  p = (async () => { // 서비스 워커가 다시 켜진 뒤: 두었던 한 바퀴에서
    const r = await (await caches.open(AMB_CACHE)).match(ambKey(id));
    if (!r) throw new Error('없는 배경 소리');
    return ambInfo(new Uint8Array(await r.arrayBuffer()), Number(r.headers.get('x-sr')) || 44100);
  })();
  amb.set(id, p);
  p.catch(() => amb.delete(id));
  while (amb.size > 3) amb.delete(amb.keys().next().value);
  return p;
}
/** 긴 WAV의 [pos, pos + out.length) 바이트를 out에 채운다: 머리 44바이트 + 한 바퀴를 거듭 */
function ambFill(info, pos, out) {
  let o = 0;
  while (o < out.length) {
    const p = pos + o;
    if (p < 44) { const k = Math.min(44 - p, out.length - o); out.set(info.head.subarray(p, p + k), o); o += k; continue; }
    const d = (p - 44) % info.loop, k = Math.min(info.loop - d, out.length - o);
    out.set(info.pcm.subarray(d, d + k), o);
    o += k;
  }
}
/** 범위 응답. 큰 범위(bytes=0- 등)는 읽는 만큼만 만들되, 받는 쪽이 한꺼번에 끌어가도 메모리가 차지 않게
 *  처음 8 MB(약 47초) 뒤로는 재생 빠르기의 4배까지만 내준다 */
function ambResponse(info, req) {
  const n = info.total;
  const head = { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const mm = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let s = 0, end = n - 1, status = 200;
  if (mm) {
    if (mm[1] === '' && mm[2] !== '') { s = Math.max(0, n - Number(mm[2])); }
    else { s = Number(mm[1] || 0); if (mm[2] !== '') end = Math.min(Number(mm[2]), n - 1); }
    if (s >= n || s > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${n}` } });
    status = 206;
    head['Content-Range'] = `bytes ${s}-${end}/${n}`;
  }
  const len = end - s + 1;
  head['Content-Length'] = String(len);
  if (req.method === 'HEAD') return new Response(null, { status, headers: head });
  if (len <= 1 << 21) { const out = new Uint8Array(len); ambFill(info, s, out); return new Response(out, { status, headers: head }); }
  const rate = info.sr * 4 * 4, burst = 8 << 20, t0 = Date.now();
  let sent = 0;
  const body = new ReadableStream({
    async pull(c) {
      if (sent >= len) { c.close(); return; }
      const k = Math.min(1 << 16, len - sent);
      const over = sent + k - (burst + (rate * (Date.now() - t0)) / 1000);
      if (over > 0) await new Promise((r) => setTimeout(r, Math.min(1000, (over / rate) * 1000)));
      const out = new Uint8Array(k);
      ambFill(info, s + sent, out);
      sent += k;
      c.enqueue(out);
    },
  });
  return new Response(body, { status, headers: head });
}

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'key') { keyP = null; plainCache.clear(); }
  if (d.type === 'warm' && d.file) plain(d.file, d.shard || 0).catch(() => {});
  if (d.type === 'amb-put' && d.id && d.pcm) {
    const info = ambInfo(new Uint8Array(d.pcm), d.sr || 44100);
    amb.delete(d.id);
    amb.set(d.id, Promise.resolve(info));
    while (amb.size > 3) amb.delete(amb.keys().next().value);
    e.ports[0]?.postMessage({ ok: true, total: info.total });
    e.waitUntil((async () => {
      const c = await caches.open(AMB_CACHE);
      await c.put(ambKey(d.id), new Response(info.pcm, { headers: { 'x-sr': String(info.sr) } }));
      const keys = await c.keys();
      for (const k of keys.slice(0, -2)) await c.delete(k); // 최근 둘(지금 것과 바로 앞 것)만
    })().catch(() => {}));
  }
  if (d.type === 'amb-forget') amb.clear(); // 시험용: 서비스 워커가 다시 켜진 것처럼(메모리만 비움)
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (!u.href.startsWith(self.registration.scope)) return;
  const am = u.pathname.match(/\/amb\/([A-Za-z0-9_-]{4,40})\.wav$/);
  if (am) {
    e.respondWith(ambGet(am[1]).then((info) => ambResponse(info, e.request), (err) => new Response(String(err), { status: 404 })));
    return;
  }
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
