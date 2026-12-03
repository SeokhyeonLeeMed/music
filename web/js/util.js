// 작은 도구 모음
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** h('div.cls#id', {attrs}, ...children) */
export function h(tag, attrs, ...kids) {
  const m = tag.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtTotal(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  if (h) return `${h}시간 ${m}분`;
  return `${m}분`;
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 작곡가 이름 → 성(성 뒤에 붙는 van·de 같은 것도 처리) */
export function surname(name) {
  if (!name) return '';
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1];
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 이 브라우저 저장소(localStorage). Safari의 "모든 쿠키 차단"이나 기관 관리 기기에서는 localStorage를 건드리기만 해도
 *  SecurityError("The operation is insecure")가 난다 — 그때는 이번 방문 동안만 메모리에 두고 `kv.ok = false`. */
const memKV = new Map();
export const kv = {
  ok: (() => {
    try { localStorage.setItem('sp-probe', '1'); localStorage.removeItem('sp-probe'); return true; } catch { return false; }
  })(),
  get(k) {
    if (kv.ok) { try { return localStorage.getItem(k); } catch { /* 막힘 */ } }
    return memKV.has(k) ? memKV.get(k) : null;
  },
  set(k, v) {
    memKV.set(k, v);
    if (kv.ok) { try { localStorage.setItem(k, v); } catch (e) { console.warn(e); } }
  },
  /** JSON으로 읽기(없거나 깨졌으면 d) */
  json(k, d) { try { return JSON.parse(kv.get(k) || 'null') ?? d; } catch { return d; } },
};

const HDR = { 'X-Study-Player': '1' };
async function req(method, url, body, extra = {}) {
  const opt = { method, headers: { ...HDR, ...extra } };
  if (body !== undefined) {
    if (body instanceof Blob || body instanceof ArrayBuffer) opt.body = body;
    else { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  }
  const r = await fetch(url, opt);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${r.status}`);
  return data;
}
export const api = {
  get: (u) => req('GET', u),
  post: (u, b) => req('POST', u, b),
  put: (u, b) => req('PUT', u, b),
  patch: (u, b) => req('PATCH', u, b),
  keepalivePut(u, b) {
    try {
      fetch(u, { method: 'PUT', keepalive: true, body: JSON.stringify(b),
                 headers: { ...HDR, 'Content-Type': 'application/json' } });
    } catch { /* 창이 닫히는 중 */ }
  },
};

/** 끌기(포인터) 공통: onMove(e)를 누르는 동안 부른다 */
export function drag(el, { start, move, end }) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    if (start?.(e) === false) return;
    const mv = (ev) => move?.(ev);
    const up = (ev) => {
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      end?.(ev);
    };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
}

export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** iPhone·iPad(iPadOS는 데스크톱처럼 보고하므로 터치로 가린다) */
export const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** 16비트 스테레오 WAV(Blob). 배경 소리·알림음을 <audio>로 틀 때 쓴다 */
export function wavBlob(left, right, sr) {
  const n = left.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  const out = new Int16Array(buf, 44);
  for (let i = 0; i < n; i++) {
    out[2 * i] = Math.max(-1, Math.min(1, left[i])) * 32767;
    out[2 * i + 1] = Math.max(-1, Math.min(1, right[i])) * 32767;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

let silent = null;
/** 아주 짧은 무음(사용자 동작 안에서 <audio>를 한 번 틀어 iOS 재생 허락을 받아 둘 때) */
export function silentUrl() {
  if (!silent) silent = URL.createObjectURL(wavBlob(new Float32Array(2205), new Float32Array(2205), 22050));
  return silent;
}
