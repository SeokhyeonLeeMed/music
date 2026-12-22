// 앨범 표지: 표지 그림이 있으면 그 그림, 없으면 글자로 만든 표지. 목록·믹스·턴테이블·카세트·표지 무대가 함께 쓴다.
import { h, hashStr, surname } from './util.js';
import { backend } from './backend.js';

// 표지 바탕과 글자색(짝을 정해 둔다)
const INKS = [['#1f3b57', '#e9e2cf'], ['#c8553d', '#1c1210'], ['#e3c16f', '#1d1a12'], ['#2f5d50', '#e8e4d2'], ['#d9d4c5', '#1b1b1b'], ['#5b3a55', '#f0dcd0'], ['#8a9ba8', '#11181d'], ['#273043', '#e0b04c'], ['#a8b58a', '#17200f'], ['#7a2e2e', '#f1e3d0']];
export const inkOf = (t) => INKS[hashStr(t?.composer || t?.albumArtist || t?.album || t?.artist || 'x') % INKS.length];
/** 제목을 작품 / 악장으로 */
export function splitTitle(s = '') { const i = s.indexOf(': '); return i > 0 ? [s.slice(0, i), s.slice(i + 2)] : [s, '']; }

/** 그림 주소(내 곡은 풀린 뒤에야 있다) */
export function artUrl(t) { return t?.hasArt ? backend.artUrl(t.id) || null : null; }

export function wrapText(g, text, maxW, maxLines) {
  const out = []; let cur = '';
  const push = (w) => { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width <= maxW || !cur) cur = t; else { out.push(cur); cur = w; } };
  for (const w of String(text || '').split(/\s+/).filter(Boolean)) {
    if (g.measureText(w).width > maxW) { for (const ch of w) { if (g.measureText(cur + ch).width > maxW && cur) { out.push(cur); cur = ''; } cur += ch; } } else push(w);
  }
  if (cur) out.push(cur);
  if (out.length > maxLines) { let l = out[maxLines - 1]; while (l.length > 1 && g.measureText(`${l}…`).width > maxW) l = l.slice(0, -1); out.length = maxLines; out[maxLines - 1] = `${l.replace(/[\s,:;.]+$/, '')}…`; }
  return out;
}
/** 글자 표지를 캔버스 네모(x, y, S)에 그린다 */
export function drawType(g, t, S, x = 0, y = 0) {
  const [bg, fg] = inkOf(t), m = S * 0.075, who = t?.composer || t?.artist || '', [work, mv] = splitTitle(t?.title || ''), last = surname(who) || who;
  g.save(); g.translate(x, y); g.fillStyle = bg; g.fillRect(0, 0, S, S); g.fillStyle = fg; g.textBaseline = 'alphabetic';
  let fs = S * 0.2; g.font = `700 ${fs}px "SP Cond","SP Plex KR",sans-serif`; const w = g.measureText(last).width; if (w > S - 2 * m) { fs = Math.max(S * 0.075, fs * (S - 2 * m) / w); g.font = `700 ${fs}px "SP Cond","SP Plex KR",sans-serif`; }
  wrapText(g, last, S - 2 * m, 2).forEach((l, i) => g.fillText(l, m - fs * 0.04, m + fs * (0.76 + i)));
  g.fillRect(m, S * 0.565, S - 2 * m, Math.max(1, S * 0.006));
  const fs2 = S * 0.068; g.font = `600 ${fs2}px "SP Latin","SP Plex KR",sans-serif`; let yy = S * 0.565 + fs2 * 1.6;
  for (const l of wrapText(g, work, S - 2 * m, mv ? 2 : 4)) { g.fillText(l, m, yy); yy += fs2 * 1.26; }
  if (mv) { g.font = `400 ${fs2 * 0.86}px "SP Latin","SP Plex KR",sans-serif`; g.globalAlpha = 0.82; for (const l of wrapText(g, mv, S - 2 * m, 2)) { g.fillText(l, m, yy); yy += fs2 * 1.12; } }
  g.restore();
}
const memo = new Map();
/** 글자 표지 그림 주소(작곡가+작품마다 한 번) */
export function typeCover(t, S = 320) {
  const k = `${S}|${t?.composer || t?.artist}|${t?.title}`;
  if (memo.has(k)) return memo.get(k);
  const c = document.createElement('canvas'); c.width = c.height = S; drawType(c.getContext('2d'), t, S);
  const u = c.toDataURL('image/webp', 0.9); if (memo.size > 400) memo.clear(); memo.set(k, u); return u;
}
const pics = new Map();
/** 표지 그림을 받아 fn(그림 또는 null). 이미 받았으면 바로 */
export function loadArt(t, fn) {
  const u = artUrl(t); if (!u) { fn(null); return; }
  const have = pics.get(u); if (have?.ok) { fn(have.im); return; }
  const im = have?.im || new Image(); if (!have) { pics.set(u, { im, ok: false }); if (pics.size > 24) pics.delete(pics.keys().next().value); im.src = u; }
  im.addEventListener('load', () => { const p = pics.get(u); if (p) p.ok = true; fn(im); }, { once: true }); im.addEventListener('error', () => fn(null), { once: true });
}
/** 작은 표지(목록). 그림이 없으면 색 바탕에 이름 첫 글자 */
export function thumb(t, cls = 'thumb') {
  const u = artUrl(t), el = h('span', { class: cls, 'data-art': t?.art || null, 'aria-hidden': 'true' });
  const [bg, fg] = inkOf(t); el.style.background = bg;
  if (u) el.append(h('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' }));
  else { el.style.color = fg; el.textContent = (surname(t?.composer || t?.artist || '') || '♪').slice(0, 1).toUpperCase(); }
  return el;
}
