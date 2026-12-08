// 비밀번호와 내 곡(저작권 있는 곡, 나만 듣는 것).
//  - 사이트는 비밀번호를 넣어야 열린다. 맞는지는 내 곡 목록(music/p/c.bin)이 풀리는지로 안다.
//  - 내 곡은 사이트에 암호문으로만 있다(tools/build_private.py). 열쇠 = PBKDF2-SHA256(비밀번호, salt) → AES-256-GCM.
//  - 열쇠는 "이 기기에서 기억하기"를 켜면 localStorage에 둔다(설정 → 잠그기로 지움).
//  - 기본 곡과 코드는 공개 파일 그대로다. 비밀번호가 지키는 것은 내 곡뿐이다.
import { kv } from './util.js';

const BASE = 'music/p/';
/** 곡 암호문이 있는 곳: 0 = 이 사이트 music/p/, 1·2 = 형제 Pages 사이트 /music-p1/·/music-p2/(Pages 1 GB 한도 때문에 나눔).
 *  로컬 앱(server.py)도 같은 주소를 형제 폴더로 내준다. */
const shardBase = (n) => (n ? `/music-p${n}/` : BASE);
const KEYSTORE = 'sp-key';
let meta = null;   // k.json
let key = null;    // CryptoKey
export const priv = { tracks: [], on: false };

const b64 = (buf) => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function getBin(u) {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.arrayBuffer();
}
async function open(buf) {
  const a = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: a.slice(0, 12) }, key, a.slice(12));
}
async function useKey(raw) {
  key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const plain = await open(await getBin(BASE + 'c.bin?v=' + Date.now())); // 틀린 열쇠면 여기서 실패
  const txt = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  priv.tracks = JSON.parse(txt).tracks;
  priv.on = true;
}

/** 비밀번호가 걸려 있는가(k.json이 있으면) */
export async function locked() {
  try {
    const r = await fetch(BASE + 'k.json', { cache: 'no-cache' });
    if (!r.ok) return false;
    meta = await r.json();
    return true;
  } catch { return false; }
}

/** 기억해 둔 열쇠로 열기. 성공하면 true */
export async function tryRemembered() {
  const saved = kv.get(KEYSTORE);
  if (!saved) return false;
  try { await useKey(unb64(saved)); return true; } catch { kv.set(KEYSTORE, ''); return false; }
}

/** 비밀번호로 열기. 틀리면 예외 */
export async function unlock(pw, remember) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const raw = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(meta.salt), iterations: meta.iter, hash: 'SHA-256' }, base, 256);
  await useKey(raw);
  if (remember) kv.set(KEYSTORE, b64(raw));
}

export function forget() { kv.set(KEYSTORE, ''); }

// ── 곡 파일: 받아서 풀고 blob 주소로. 지금 곡과 다음 곡 몇 개만 남긴다 ──
const urls = new Map();   // file → blob URL
const loading = new Map(); // file → Promise<url>
export function fileUrl(file) { return urls.get(file) || null; }
export function loadFile(file, shard = 0) {
  if (urls.has(file)) return Promise.resolve(urls.get(file));
  if (!loading.has(file)) {
    loading.set(file, (async () => {
      try {
        const plain = await open(await getBin(shardBase(shard) + file));
        const u = URL.createObjectURL(new Blob([plain], { type: 'audio/mp4' }));
        urls.set(file, u);
        return u;
      } finally { loading.delete(file); }
    })());
  }
  return loading.get(file);
}
/** keep에 든 파일만 남기고 나머지 blob을 놓는다 */
export function trim(keep) {
  for (const [f, u] of urls) if (!keep.has(f)) { urls.delete(f); setTimeout(() => URL.revokeObjectURL(u), 10000); } // 곡을 바꾸는 사이 옛 <audio>가 아직 읽을 수 있게
}

// ── 표지: 작아서(600 px JPEG) 한 번 풀면 계속 둔다. 풀리면 onArt 구독자에게 알린다 ──
const arts = new Map();      // file → blob URL
const artLoading = new Set();
const artWaiters = new Set();
export function onArt(fn) { artWaiters.add(fn); }
export function artUrl(file) {
  if (!file) return null;
  if (arts.has(file)) return arts.get(file);
  if (!artLoading.has(file) && key) {
    artLoading.add(file);
    (async () => {
      try {
        const plain = await open(await getBin(BASE + file));
        arts.set(file, URL.createObjectURL(new Blob([plain], { type: 'image/jpeg' })));
        for (const fn of artWaiters) fn(file);
      } catch { /* 없으면 글자 표지 */ } finally { artLoading.delete(file); }
    })();
  }
  return null;
}
