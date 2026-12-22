// 음악 판: 보관함(믹스·플레이리스트·앨범) → 곡 목록, 대기열, 끌어 놓기
import { $, h, fmtTime, fmtTotal } from './util.js';
import { backend } from './backend.js';
import { icon, hydrateIcons } from './icons.js';
import { store, sorter, MIX } from './store.js';
import { thumb } from './cover.js';
import { player } from './player.js';
import { app, toast, openMenu, confirmBox, promptBox } from './ui.js';

const VIEW_NAMES = { home: '음악', library: '모든 곡', albums: '앨범', fav: '즐겨찾기', recent: '최근 재생' };
const LIB_SORTS = [['album', '앨범 순'], ['title', '제목'], ['composer', '작곡가'], ['duration', '짧은 곡부터'], ['duration-desc', '긴 곡부터'], ['added', '최근 추가']];
const PL_SORTS = [['', '정렬하기…'], ['album', '앨범 순으로'], ['title', '제목 순으로'], ['composer', '작곡가 순으로'], ['duration', '짧은 곡부터'], ['duration-desc', '긴 곡부터']];

/** 클래식 믹스 안의 거르개 */
const FILTERS = [['', '전체'], ['piano', '피아노'], ['orchestra', '관현악'], ['concerto', '협주곡'], ['chamber', '실내악'], ['solo', '독주'], ['vocal', '성악']];
let query = '';
let filter = '';
let rows = [];        // 지금 보이는 줄: {id, idx(원본 목록 안 위치)}
let sel = new Set();  // 선택한 줄의 idx
let anchor = null;
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ═════════ 앨범(2026-12-10 사용자: "앨범 단위로 추가된 곡의 경우 앨범 단위로 볼 수 있도록 할 것") ═════════
// 앨범째 넣은 곡 = 내 곡 중 앨범 받기(tools/album)로 넣은 곡(YouTube 단곡·재즈 단곡은 빼고)과
// 내 폴더 곡 중 같은 앨범이 3곡 이상인 것. 앨범 안은 디스크·트랙 번호 순, 앨범끼리는 보관함 차례(가수 → 발매 연도).
let albumMemo = { tracks: null, rev: -1, list: [], by: new Map() };
export function albums() {
  if (albumMemo.tracks === store.tracks && albumMemo.rev === (store.libRev || 0)) return albumMemo.list;
  const by = new Map();
  for (const id of store.libraryIds) {
    const t = store.tracks.get(id);
    if (!t?.album || t.source === 'builtin') continue;
    if (t.source === 'private' && (t.yt || t.category === 'jazz')) continue;
    const artist = t.albumArtist || t.artist || t.composer || '';
    const key = `${artist}\u001f${t.album}`;
    let a = by.get(key);
    if (!a) by.set(key, (a = { key, title: t.album, artist, year: null, ids: [], source: t.source }));
    if (!a.year && t.year) a.year = t.year;
    a.ids.push(id);
  }
  const num = (x) => Number(x) || 0;
  const byOrder = sorter('album', store.tracks);
  const list = [...by.values()].filter((a) => a.source === 'private' || a.ids.length >= 3);
  for (const a of list) {
    a.ids.sort((x, y) => {
      const p = store.tracks.get(x), q = store.tracks.get(y);
      return num(p.disc || 1) - num(q.disc || 1) || num(p.trackNo) - num(q.trackNo) || byOrder(x, y);
    });
    a.discs = new Set(a.ids.map((id) => num(store.tracks.get(id).disc || 1))).size;
    a.duration = a.ids.reduce((s2, id) => s2 + (store.tracks.get(id).duration || 0), 0);
  }
  const first = new Map(list.map((a) => [a, [...a.ids].sort(byOrder)[0]]));
  list.sort((a, b) => byOrder(first.get(a), first.get(b)));
  albumMemo = { tracks: store.tracks, rev: store.libRev || 0, list, by: new Map(list.map((a) => [a.key, a])) };
  return list;
}
export function albumOf(key) { albums(); return albumMemo.by.get(key) || null; }
const albumLine = (a) => [a.artist, a.year].filter(Boolean).join(', ');

/** 표지 주소(내 곡은 풀린 뒤에야 있다 — 풀리면 artReady가 채운다) */
function albumArt(a) {
  const t = store.tracks.get(a.ids[0]);
  return t?.hasArt ? backend.artUrl(t.id) : null;
}
function coverEl(a, cls) {
  const t = store.tracks.get(a.ids[0]);
  const art = albumArt(a);
  return h('div', { class: cls, dataset: { art: t?.art || '', aid: a.ids[0] } },
    art ? h('img', { src: art, alt: '', decoding: 'async' }) : h('span', a.title));
}
/** 내 곡 표지가 풀렸을 때(app.js onArt): 보이는 표지를 채운다 */
export function artReady(file) {
  for (const el of document.querySelectorAll(`[data-art="${CSS.escape(file)}"]`)) {
    const id = el.closest('[data-aid]')?.dataset.aid, u = id && backend.artUrl(id);
    if (u) { el.replaceChildren(h('img', { src: u, alt: '', decoding: 'async' })); }
  }
}

function albumMenu(a, at) {
  const ids = a.ids;
  const ctx = { type: 'album', id: a.key };
  openMenu([
    { label: '재생', icon: 'play', run: () => playIds(ctx, ids, 0, false) },
    { label: '셔플 재생', icon: 'shuffle', run: () => playIds(ctx, ids, -1, true) },
    { label: '다음에 재생', icon: 'playnext', run: () => { player.enqueue(ids, { next: true }); toast(`'${a.title}' ${ids.length}곡을 다음 차례로`); } },
    { label: '대기열에 추가', icon: 'addqueue', run: () => { player.enqueue(ids); toast(`대기열에 ${ids.length}곡 추가`); } },
    'sep',
    { label: '이 앨범으로 플레이리스트 만들기', icon: 'playlist', run: () => { const p = store.createPlaylist(a.title, ids); renderHome(); toast(`'${p.name}' ${ids.length}곡`); } },
  ], at);
}

let artistPick = '';
function renderAlbumGrid(q) {
  const words = q ? q.split(/\s+/) : [];
  const names = [...new Set(albums().map((a) => a.artist))];
  if (artistPick && !names.includes(artistPick)) artistPick = '';
  const list = albums().filter((a) => {
    if (artistPick && a.artist !== artistPick) return false;
    if (!words.length) return true;
    const hay = norm(`${a.title} ${a.artist} ${a.ids.map((id) => store.tracks.get(id)?.title).join(' ')}`);
    return words.every((w) => hay.includes(w));
  });
  rows = list.flatMap((a) => a.ids.map((id) => ({ id, idx: -1 })));
  sel.clear();
  anchor = null;
  renderHead();
  $('#list-meta').textContent = `${q ? `${list.length} / ${albums().length}` : list.length}개 앨범, ${rows.length}곡`;
  $('#rows').replaceChildren(h('div.al-grid', list.map(albumCard)));
  const empty = $('#empty');
  empty.hidden = !!list.length;
  if (!list.length) {
    empty.innerHTML = q ? `<b>"${escapeHtml(query)}"</b>에 맞는 앨범이 없습니다.`
      : '앨범째 넣은 곡이 없습니다.<br>내 곡이 잠겨 있으면 비밀번호로 연 뒤에 보입니다.';
  }
}

/** 지금 보기의 원본 곡 목록(검색 전) */
function sourceIds() {
  const v = store.s.view;
  if (v.type === 'playlist') return store.playlist(v.id)?.trackIds || [];
  if (v.type === 'mix') { const ids = store.mixIds(v.id); return (v.id === 'classical' && filter ? ids.filter((id) => store.tracks.get(id).category === filter) : ids).sort(sorter(store.s.sort.library, store.tracks)); }
  if (v.type === 'fav') return store.s.favorites;
  if (v.type === 'recent') return store.s.recent.map((r) => r.id);
  if (v.type === 'albums') return albums().flatMap((a) => a.ids);
  if (v.type === 'album') return albumOf(v.id)?.ids || [];
  const ids = [...store.libraryIds];
  return ids.sort(sorter(store.s.sort.library, store.tracks));
}

function ctxDesc() {
  const v = store.s.view;
  return { type: v.type, id: v.id ?? null };
}

function viewName(v = store.s.view) {
  if (v.type === 'playlist') return store.playlist(v.id)?.name || '플레이리스트';
  if (v.type === 'mix') return MIX[v.id]?.name || '믹스';
  if (v.type === 'album') return albumOf(v.id)?.title || '앨범';
  return VIEW_NAMES[v.type] || '모든 곡';
}

export function setView(type, id = null) {
  store.s.view = { type, id };
  query = ''; filter = '';
  $('#search').value = '';
  sel.clear();
  anchor = null;
  store.save();
  renderList();
  $('#rows').scrollTop = 0; if (type === 'home') $('#home').scrollTop = homeTop;
}

// ═════════ 보관함 첫 화면 ═════════
let homeTop = 0;
export function renderHome() {
  if (store.s.view.type !== 'home') return;
  const box = $('#home');
  const mixes = store.mixes(), als = albums();
  const used = new Set();
  /** 표지 넷(앞 믹스에 쓴 것은 뒤로): 서로 다른 앨범·작곡가에서. 표지 그림이 있는 곡 먼저 */
  const four = (ids) => { const seen = new Set(), out = [], fresh = []; const ts = ids.map((id) => store.tracks.get(id)); for (const t of [...ts.filter((x) => x.hasArt), ...ts.filter((x) => !x.hasArt)]) { const k = t.art || t.composer || t.album; if (seen.has(k)) continue; seen.add(k); (used.has(k) ? out : fresh).push(t); } out.unshift(...fresh); out.length = Math.min(4, out.length); for (const t of out) used.add(t.art || t.composer || t.album); for (let i = 0; out.length && out.length < 4; i++) out.push(out[i]); return out; };
  const link = (type, ic, label, count, id = null) => { const b = h('button.link', { 'data-icon': ic, dataset: { view: type, vid: id || '' } }, h('span.label', label), count != null ? h('span.count', count) : null); b.addEventListener('click', () => setView(type, id)); return b; };
  const mixEl = (m) => { const el = h('div.mix', { dataset: { mix: m.id } }, h('button.mix-open', { onclick: () => setView('mix', m.id) }, h('span.mix-top', h('span.mix-art', four(m.ids).map((t) => h('span', { style: { display: 'contents' }, dataset: { aid: t.id } }, thumb(t))))), h('span.mix-n', m.name), h('span.mix-c', `${m.ids.length}곡`)));
    const top = el.querySelector('.mix-top'); top.style.display = 'block'; const play = h('button.mix-play', { title: `${m.name} 재생`, 'aria-label': `${m.name} 재생`, html: icon('play'), onclick: () => playMix(m) }); el.append(play);
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); mixMenu(m.id, { x: e.clientX, y: e.clientY }); }); return el; };
  const pls = h('div', { id: 'home-playlists' }, store.s.playlists.map((p) => { const b = link('playlist', 'playlist', p.name, p.trackIds.length, p.id); b.addEventListener('contextmenu', (e) => { e.preventDefault(); playlistMenu(p, { x: e.clientX, y: e.clientY }); }); dropTarget(b, (ids) => addToPlaylistToast(p.id, ids)); return b; }));
  const fav = link('fav', 'heart', '즐겨찾기', store.s.favorites.length);
  dropTarget(fav, (ids) => { let n = 0; for (const id of ids) if (!store.isFav(id)) { store.toggleFav(id); n++; } toast(n ? `즐겨찾기에 ${n}곡 추가` : '이미 즐겨찾기에 있습니다'); });
  const top = box.scrollTop;
  box.replaceChildren(...[
    mixes.length ? h('div.mix-grid', mixes.map(mixEl)) : null,
    h('div', { style: { marginTop: '20px' } }, link('library', 'disc', '모든 곡', store.libraryIds.length), fav, link('recent', 'recent', '최근 재생', null)),
    h('div.home-h', h('h2', '내 플레이리스트'), h('button.icon-btn', { id: 'btn-new-playlist', title: '새 플레이리스트', 'aria-label': '새 플레이리스트', 'data-icon': 'plus', onclick: () => newPlaylist() })), pls,
    als.length ? h('div.home-h', h('h2', '앨범'), h('button.text-btn', { id: 'btn-albums', onclick: () => setView('albums') }, `모두 보기 (${als.length})`)) : null,
    als.length ? h('div.al-strip', als.map(albumCard)) : null,
  ].filter(Boolean));
  hydrateIcons(box);
  box.scrollTop = top;
}
function albumCard(a) { return h('div.al-card', { dataset: { key: a.key }, tabindex: 0, role: 'button', title: `${a.title}\n${albumLine(a)}` }, coverEl(a, 'al-cover'), h('div.al-t1', a.title), h('div.al-t2', albumLine(a))); }
/** 믹스 단추: 섞어서 튼다(무엇이 나올지 고르지 않고 바로 듣는 단추) */
function playMix(m) { playIds({ type: 'mix', id: m.id }, m.ids, -1, true); }
function mixMenu(id, at) {
  const ids = store.mixIds(id), ctx = { type: 'mix', id };
  openMenu([
    { label: '재생', icon: 'play', run: () => playIds(ctx, ids, 0, false) },
    { label: '셔플 재생', icon: 'shuffle', run: () => playIds(ctx, ids, -1, true) },
    { label: '대기열에 추가', icon: 'addqueue', run: () => { player.enqueue(ids); toast(`대기열에 ${ids.length}곡 추가`); } },
    'sep',
    { label: '플레이리스트로 복사', icon: 'playlist', run: () => { const p = store.createPlaylist(MIX[id].name, ids); renderHome(); toast(`'${p.name}' ${ids.length}곡`); } },
  ], at);
}
/** 보관함 첫 화면이 떠 있으면 다시 그린다(곡 수·이름이 바뀐 뒤) */
export const renderSide = () => renderHome();

export async function newPlaylist(ids = []) {
  const p = store.createPlaylist('새 플레이리스트', ids);
  setView('playlist', p.id);
  $('#list-title').click(); // 바로 이름을 적게
  return p;
}

function addToPlaylistToast(pid, ids) {
  const p = store.playlist(pid);
  const { added, skipped } = store.addToPlaylist(pid, ids);
  player.syncContext({ type: 'playlist', id: pid }, p.trackIds);
  toast(added ? `'${p.name}'에 ${added}곡 추가${skipped ? ` (이미 있는 ${skipped}곡은 건너뜀)` : ''}` : `이미 '${p.name}'에 있는 곡입니다`);
}

export function playlistMenu(p, at) {
  openMenu([
    { label: '재생', icon: 'play', run: () => playIds({ type: 'playlist', id: p.id }, p.trackIds, 0, false) },
    { label: '셔플 재생', icon: 'shuffle', run: () => playIds({ type: 'playlist', id: p.id }, p.trackIds, -1, true) },
    { label: '대기열에 추가', icon: 'addqueue', run: () => { player.enqueue(p.trackIds); toast(`대기열에 ${p.trackIds.length}곡 추가`); } },
    'sep',
    { label: '이름 바꾸기', icon: 'edit', run: async () => { const n = await promptBox('플레이리스트 이름', p.name, '바꾸기'); if (n) { store.renamePlaylist(p.id, n); renderSide(); renderHead(); } } },
    { label: '곡 추가', icon: 'plus', run: () => { setView('playlist', p.id); app.openPicker(p.id); } },
    { label: '복제', icon: 'copy', run: () => { const c = store.duplicatePlaylist(p.id); renderSide(); toast(`'${c.name}' 만듦`); } },
    { label: 'M3U 파일로 내보내기', icon: 'export', run: () => exportM3U(p) },
    'sep',
    { label: '삭제', icon: 'trash', danger: true, run: () => deletePlaylist(p) },
  ], at);
}

async function deletePlaylist(p) {
  const snap = store.snapshot();
  store.deletePlaylist(p.id);
  renderSide();
  renderList();
  toast(`'${p.name}' 삭제`, { label: '되돌리기', run: () => { store.restore(snap); renderSide(); renderList(); } });
}

// ═════════ 오른쪽 목록 ═════════
export function renderHead() {
  const v = store.s.view, home = v.type === 'home' && !query.trim();
  const title = $('#list-title'), head = $('#list-head');
  title.textContent = viewName();
  head.classList.toggle('home-head', v.type === 'home');
  $('#home').hidden = !home; $('#rows').hidden = home;
  const fl = $('#filters');
  fl.hidden = !(v.type === 'mix' && v.id === 'classical') && v.type !== 'albums';
  if (v.type === 'mix' && v.id === 'classical') fl.replaceChildren(...FILTERS.map(([k, l]) => h('button', { class: filter === k ? 'on' : null, 'aria-pressed': String(filter === k), onclick: () => { filter = k; sel.clear(); renderList(); $('#rows').scrollTop = 0; } }, l)));
  else if (v.type === 'albums') { const c = new Map(); for (const a of albums()) c.set(a.artist, (c.get(a.artist) || 0) + 1); fl.replaceChildren(...(c.size > 1 ? [h('select.select', { 'aria-label': '가수', onchange: (e) => { artistPick = e.target.value; renderList(); } }, h('option', { value: '' }, '모든 가수'), [...c].sort((x, y) => y[1] - x[1]).map(([n, k]) => h('option', { value: n, selected: artistPick === n || null }, `${n} (${k})`)))] : [])); }
  title.classList.toggle('editable', v.type === 'playlist');
  const al = v.type === 'album' ? albumOf(v.id) : null;
  $('#list-crumb').hidden = v.type === 'home';
  $('#list-crumb span').textContent = v.type === 'album' ? '앨범' : '음악';
  $('.list-id').querySelector('.list-art')?.remove();
  if (al) $('.list-id').prepend(coverEl(al, 'list-art'));
  title.title = v.type === 'playlist' ? '눌러서 이름 바꾸기' : '';
  const ids = rows.map((r) => r.id);
  const total = ids.reduce((a, id) => a + (store.tracks.get(id)?.duration || 0), 0);
  const all = sourceIds().length;
  $('#list-meta').textContent = home ? '' : `${al ? `${albumLine(al)}, ` : ''}${query ? `${ids.length} / ${all}곡` : `${all}곡`}, ${fmtTotal(total)}`;
  $('.list-actions').hidden = v.type === 'albums';
  $('#btn-add-tracks').hidden = v.type !== 'playlist';
  const sortSel = $('#sort');
  sortSel.replaceChildren();
  if (v.type === 'library' || v.type === 'mix') {
    for (const [k, l] of LIB_SORTS) sortSel.append(h('option', { value: k, selected: store.s.sort.library === k || null }, l));
    sortSel.hidden = false;
  } else if (v.type === 'playlist') {
    for (const [k, l] of PL_SORTS) sortSel.append(h('option', { value: k }, l));
    sortSel.hidden = false;
  } else sortSel.hidden = true;
}

export function renderList() {
  if (store.s.view.type === 'home' && !query.trim()) { rows = []; sel.clear(); renderHead(); $('#rows').replaceChildren(); $('#empty').hidden = true; if (!store.libraryIds.length && backend.mode === 'browser') { $('#empty').hidden = false; $('#empty').replaceChildren(...app.browserEmpty()); } renderHome(); return; }
  if (store.s.view.type === 'albums') { renderAlbumGrid(norm(query.trim())); return; }
  const src = sourceIds();
  const q = norm(query.trim());
  rows = [];
  src.forEach((id, idx) => {
    if (q) {
      const t = store.tracks.get(id);
      if (!t) return;
      const hay = norm(`${t.title} ${t.composer} ${t.artist} ${t.performer} ${t.album}`);
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return;
    }
    rows.push({ id, idx });
  });
  for (const i of [...sel]) if (!rows.some((r) => r.idx === i)) sel.delete(i);
  renderHead();
  const box = $('#rows');
  const frag = document.createDocumentFragment();
  const v = store.s.view;
  const al = v.type === 'album' ? albumOf(v.id) : null;
  const showNo = !!al && !q; // 앨범 한 장은 트랙 번호(여러 장이면 디스크마다 머리)
  let disc = null;
  rows.forEach((r, pos) => {
    const t = store.tracks.get(r.id);
    const row = h('div.row', { draggable: 'true', dataset: { pos, idx: r.idx, id: r.id, aid: r.id } });
    if (showNo) row.classList.add('has-no');
    if (!t) {
      row.classList.add('missing');
      row.append(h('div.no', h('span.n', '?')), h('div.t', h('div.t1', '없는 파일'), h('div.t2', '보관함에서 찾을 수 없습니다')), h('div.d', ''), h('span'), moreBtn());
    } else {
      const sub = t.composer || t.artist || '';
      row.append(
        h('div.no', showNo ? h('span.n', t.trackNo || pos + 1) : thumb(t),
          h('button.play-mini', { title: '재생', 'aria-label': '재생', html: icon('play'), tabindex: -1 })),
        h('div.t', h('div.t1', { title: t.title }, t.title), h('div.t2', sub || t.album)),
        h('div.d', fmtTime(t.duration)),
        h('button', { class: `fav${store.isFav(t.id) ? ' on' : ''}`, title: '즐겨찾기', 'aria-label': '즐겨찾기', html: icon(store.isFav(t.id) ? 'heart-fill' : 'heart'), tabindex: -1 }),
        moreBtn());
    }
    if (showNo && al.discs > 1 && t && Number(t.disc || 1) !== disc) {
      disc = Number(t.disc || 1);
      row.classList.add('disc-start');
      row.dataset.disc = `디스크 ${disc}`;
    }
    if (sel.has(r.idx)) row.classList.add('sel');
    frag.append(row);
  });
  box.replaceChildren(frag);
  markPlaying();
  const empty = $('#empty');
  if (!rows.length && v.type === 'library' && !q && backend.mode === 'browser') {
    empty.hidden = false;
    empty.replaceChildren(...app.browserEmpty());
  } else if (!rows.length) {
    empty.hidden = false;
    empty.innerHTML = q ? `<b>"${escapeHtml(query)}"</b>에 맞는 곡이 없습니다.`
      : v.type === 'playlist' ? '아직 곡이 없습니다.<br><b>곡 추가</b>를 누르거나 곡 메뉴에서 <b>플레이리스트에 추가</b>를 고릅니다.'
      : v.type === 'fav' ? '곡 옆의 하트를 누르면 여기에 모입니다.'
      : v.type === 'recent' ? '아직 재생한 곡이 없습니다.'
      : v.type === 'album' ? '이 앨범을 찾을 수 없습니다.<br>내 곡이 잠겨 있으면 비밀번호로 연 뒤에 보입니다.'
      : `보관함이 비어 있습니다.<br>음악 파일을 창에 끌어 놓거나 <b>설정 → 보관함</b>에서 폴더를 추가합니다.`;
  } else empty.hidden = true;
}

const moreBtn = () => h('button.more', { title: '더 보기', 'aria-label': '더 보기', html: icon('more'), tabindex: -1 });
function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

export function markPlaying() {
  const cur = player.cur;
  for (const row of $('#rows').children) {
    const on = row.dataset.id === cur;
    row.classList.toggle('playing', on);
    const no = row.querySelector('.no');
    const bars = no?.querySelector('.eqbars');
    if (on && !bars) {
      no.querySelector('.n')?.setAttribute('hidden', '');
      no.append(h('div', { class: `eqbars${player.playing ? ' on' : ''}` }, h('i'), h('i'), h('i')));
    } else if (!on && bars) {
      bars.remove();
      no.querySelector('.n')?.removeAttribute('hidden');
    } else if (on && bars) bars.classList.toggle('on', player.playing);
  }
}

export function refreshFavs() {
  for (const row of $('#rows').children) {
    const b = row.querySelector('.fav');
    if (!b) continue;
    const on = store.isFav(row.dataset.id);
    b.classList.toggle('on', on);
    b.innerHTML = icon(on ? 'heart-fill' : 'heart');
  }
}

export function playIds(ctx, ids, start, shuffleOn) {
  if (!ids.length) return;
  if (shuffleOn !== undefined && shuffleOn !== store.s.shuffle) {
    store.s.shuffle = shuffleOn;
    player.emit('modes');
  }
  player.playList(ctx, ids, start);
}

function playRow(pos) {
  const ids = rows.map((r) => r.id);
  player.playList(ctxDesc(), ids, pos);
}

function selectedRows() { return rows.filter((r) => sel.has(r.idx)); }

function setSel(idxs, keepAnchor = false) {
  sel = new Set(idxs);
  if (!keepAnchor) anchor = idxs[idxs.length - 1] ?? null;
  for (const row of $('#rows').children) row.classList.toggle('sel', sel.has(Number(row.dataset.idx)));
}

function rowMenu(pos, at) {
  const r = rows[pos];
  if (!sel.has(r.idx)) setSel([r.idx]);
  const chosen = selectedRows();
  const ids = chosen.map((x) => x.id).filter((id) => store.tracks.has(id));
  const one = chosen.length === 1 ? store.tracks.get(chosen[0].id) : null;
  const v = store.s.view;
  const n = ids.length;
  const plItems = () => openMenu([
    { label: '새 플레이리스트', icon: 'plus', run: () => { newPlaylist(ids); toast(`새 플레이리스트에 ${n}곡`); } },
    store.s.playlists.length ? 'sep' : null,
    ...store.s.playlists.map((p) => ({ label: p.name, icon: 'playlist', disabled: v.type === 'playlist' && v.id === p.id, run: () => addToPlaylistToast(p.id, ids) })),
  ], at);
  const allFav = ids.every((id) => store.isFav(id));
  openMenu([
    { label: n > 1 ? `${n}곡 재생` : '재생', icon: 'play', disabled: !n, run: () => (n > 1 ? player.playList(ctxDesc(), ids, 0) : playRow(pos)) },
    { label: '다음에 재생', icon: 'playnext', disabled: !n, run: () => { player.enqueue(ids, { next: true }); toast(n > 1 ? `${n}곡을 다음 차례로` : '다음 차례로 넣었습니다'); } },
    { label: '대기열에 추가', icon: 'addqueue', disabled: !n, run: () => { player.enqueue(ids); toast(`대기열에 ${n}곡 추가`); } },
    'sep',
    { label: '플레이리스트에 추가', icon: 'playlist', sub: true, keep: true, disabled: !n, run: plItems },
    { label: allFav ? '즐겨찾기에서 빼기' : '즐겨찾기', icon: allFav ? 'heart-fill' : 'heart', disabled: !n, run: () => {
      for (const id of ids) if (store.isFav(id) === allFav) store.toggleFav(id);
      app.afterFavChange();
    } },
    v.type === 'playlist' ? { label: n > 1 ? `플레이리스트에서 ${chosen.length}곡 빼기` : '플레이리스트에서 빼기', icon: 'close', run: () => removeSelected() } : null,
    v.type === 'recent' ? { label: '기록에서 지우기', icon: 'close', run: () => {
      const drop = new Set(chosen.map((x) => x.idx));
      store.s.recent = store.s.recent.filter((_, i) => !drop.has(i));
      store.changed('recent');
      sel.clear();
      renderList();
    } } : null,
    'sep',
    { label: '곡 정보', icon: 'info', disabled: !one, run: () => app.openTrackEditor(one.id) },
    backend.caps.reveal ? { label: '탐색기에서 보기', icon: 'folder', disabled: !one, run: () => backend.reveal(one.id) } : null,
  ], at);
}

export function removeSelected() {
  const v = store.s.view;
  const chosen = selectedRows();
  if (!chosen.length) return;
  if (v.type === 'playlist') {
    const snap = store.snapshot();
    const p = store.playlist(v.id);
    store.removeFromPlaylist(v.id, chosen.map((x) => x.idx));
    player.syncContext({ type: 'playlist', id: v.id }, p.trackIds);
    sel.clear();
    renderList();
    renderSide();
    toast(`${chosen.length}곡을 뺐습니다`, { label: '되돌리기', run: () => {
      store.restore(snap);
      player.syncContext({ type: 'playlist', id: v.id }, store.playlist(v.id)?.trackIds || []);
      renderList();
      renderSide();
    } });
  } else if (v.type === 'fav') {
    for (const r of chosen) if (store.isFav(r.id)) store.toggleFav(r.id);
    sel.clear();
    app.afterFavChange();
  }
}

// ── 목록 이벤트 ──
export function bindList() {
  const box = $('#rows'), home = $('#home');
  home.addEventListener('scroll', () => { if (store.s.view.type === 'home') homeTop = home.scrollTop; }, { passive: true });
  home.addEventListener('click', (e) => { const c = e.target.closest('.al-card'); if (c) setView('album', c.dataset.key); });
  home.addEventListener('keydown', (e) => { const c = e.target.closest('.al-card'); if (c && e.key === 'Enter') setView('album', c.dataset.key); });
  home.addEventListener('contextmenu', (e) => { const c = e.target.closest('.al-card'); if (c) { e.preventDefault(); albumMenu(albumOf(c.dataset.key), { x: e.clientX, y: e.clientY }); } });
  const touch = matchMedia('(hover: none)');
  box.addEventListener('click', (e) => {
    const card = e.target.closest('.al-card');
    if (card) { setView('album', card.dataset.key); return; }
    const row = e.target.closest('.row');
    if (!row) return;
    const pos = Number(row.dataset.pos), idx = Number(row.dataset.idx);
    if (e.target.closest('.play-mini')) { playRow(pos); return; }
    if (e.target.closest('.fav')) {
      store.toggleFav(row.dataset.id);
      app.afterFavChange();
      return;
    }
    if (e.target.closest('.more')) { rowMenu(pos, e.target.closest('.more')); return; }
    if (touch.matches) { playRow(pos); return; } // 손가락: 한 번 누르면 재생
    if (e.shiftKey && anchor != null) {
      const a = rows.findIndex((r) => r.idx === anchor);
      const [lo, hi] = a < pos ? [a, pos] : [pos, a];
      setSel(rows.slice(lo, hi + 1).map((r) => r.idx), true);
    } else if (e.ctrlKey || e.metaKey) {
      const s2 = new Set(sel);
      s2.has(idx) ? s2.delete(idx) : s2.add(idx);
      setSel([...s2]);
      anchor = idx;
    } else setSel([idx]);
  });
  box.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.row');
    if (!row || touch.matches || e.target.closest('button')) return;
    playRow(Number(row.dataset.pos));
  });
  box.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.al-card');
    if (card) { e.preventDefault(); albumMenu(albumOf(card.dataset.key), { x: e.clientX, y: e.clientY }); return; }
    const row = e.target.closest('.row');
    if (!row) return;
    e.preventDefault();
    rowMenu(Number(row.dataset.pos), { x: e.clientX, y: e.clientY });
  });
  box.addEventListener('keydown', (e) => {
    if (store.s.view.type === 'albums') {
      const card = e.target.closest?.('.al-card');
      if (card && e.key === 'Enter') { e.preventDefault(); setView('album', card.dataset.key); }
      return;
    }
    if (!rows.length) return;
    const cur = rows.findIndex((r) => r.idx === anchor);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (e.ctrlKey) return;
      e.preventDefault();
      const n = Math.max(0, Math.min(rows.length - 1, (cur < 0 ? -1 : cur) + (e.key === 'ArrowDown' ? 1 : -1)));
      if (e.shiftKey && cur >= 0) {
        const s2 = new Set(sel);
        s2.add(rows[n].idx);
        sel = s2;
        for (const row of box.children) row.classList.toggle('sel', sel.has(Number(row.dataset.idx)));
        anchor = rows[n].idx;
      } else setSel([rows[n].idx]);
      box.children[n]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && cur >= 0) {
      e.preventDefault();
      playRow(cur);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removeSelected();
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setSel(rows.map((r) => r.idx));
    }
  });

  // 줄 끌기: 플레이리스트 안 순서 바꾸기, 왼쪽 플레이리스트에 놓기
  let dragInfo = null;
  box.addEventListener('dragstart', (e) => {
    const row = e.target.closest('.row');
    if (!row) return;
    const idx = Number(row.dataset.idx);
    if (!sel.has(idx)) setSel([idx]);
    const chosen = selectedRows();
    dragInfo = { idxs: chosen.map((r) => r.idx), ids: chosen.map((r) => r.id) };
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('application/x-sp-tracks', JSON.stringify(dragInfo.ids));
    e.dataTransfer.setData('text/plain', chosen.map((r) => store.tracks.get(r.id)?.title).join('\n'));
    for (const r of box.children) if (sel.has(Number(r.dataset.idx))) r.classList.add('dragging');
  });
  box.addEventListener('dragend', () => {
    dragInfo = null;
    for (const r of box.querySelectorAll('.dragging, .drop-before, .drop-after')) r.classList.remove('dragging', 'drop-before', 'drop-after');
  });
  const canReorder = () => dragInfo && store.s.view.type === 'playlist' && !query.trim();
  box.addEventListener('dragover', (e) => {
    if (!canReorder()) return;
    const row = e.target.closest('.row');
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    for (const r of box.querySelectorAll('.drop-before, .drop-after')) r.classList.remove('drop-before', 'drop-after');
    if (row) {
      const rr = row.getBoundingClientRect();
      row.classList.add(e.clientY < rr.top + rr.height / 2 ? 'drop-before' : 'drop-after');
    } else box.lastElementChild?.classList.add('drop-after');
  });
  box.addEventListener('drop', (e) => {
    if (!canReorder()) return;
    e.preventDefault();
    const mark = box.querySelector('.drop-before, .drop-after');
    if (!mark) return;
    const to = Number(mark.dataset.idx) + (mark.classList.contains('drop-after') ? 1 : 0);
    const v = store.s.view;
    const res = store.moveInPlaylist(v.id, dragInfo.idxs, to);
    player.syncContext({ type: 'playlist', id: v.id }, store.playlist(v.id).trackIds);
    sel = new Set(Array.from({ length: res.count }, (_, i) => res.start + i));
    renderList();
  });

  // 머리: 재생·셔플·검색·정렬·제목 바꾸기
  $('#btn-play-all').addEventListener('click', () => {
    const ids = rows.map((r) => r.id);
    if (ids.length) player.playList(ctxDesc(), ids, store.s.shuffle ? -1 : 0);
  });
  $('#btn-shuffle-all').addEventListener('click', () => playIds(ctxDesc(), rows.map((r) => r.id), -1, true));
  $('#btn-add-tracks').addEventListener('click', () => app.openPicker(store.s.view.id));
  const search = $('#search');
  search.addEventListener('input', () => { query = search.value; renderList(); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { search.value = ''; query = ''; renderList(); box.focus(); }
    if (e.key === 'Enter' && rows.length) { box.focus(); setSel([rows[0].idx]); }
    e.stopPropagation();
  });
  $('#sort').addEventListener('change', (e) => {
    const v = store.s.view, k = e.target.value;
    if (v.type === 'library' || v.type === 'mix') { store.s.sort.library = k; store.save(); renderList(); }
    else if (v.type === 'playlist' && k) {
      const snap = store.snapshot();
      store.sortPlaylist(v.id, k);
      player.syncContext({ type: 'playlist', id: v.id }, store.playlist(v.id).trackIds);
      renderList();
      toast('플레이리스트 순서를 바꿨습니다', { label: '되돌리기', run: () => {
        store.restore(snap);
        player.syncContext({ type: 'playlist', id: v.id }, store.playlist(v.id).trackIds);
        renderList();
      } });
    }
  });
  $('#list-title').addEventListener('click', () => {
    const v = store.s.view;
    if (v.type !== 'playlist') return;
    const p = store.playlist(v.id);
    const t = $('#list-title');
    const inp = h('input', { type: 'text', value: p.name });
    t.replaceChildren(inp);
    inp.focus();
    inp.select();
    let done = false;
    const fin = (ok) => {
      if (done) return;
      done = true;
      if (ok && inp.value.trim()) store.renamePlaylist(p.id, inp.value);
      renderHead();
      renderSide();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
    inp.addEventListener('blur', () => fin(true));
  });
  $('#btn-list-more').addEventListener('click', (e) => listMoreMenu(e.currentTarget));
  $('#list-crumb').addEventListener('click', () => setView(store.s.view.type === 'album' ? 'albums' : 'home'));
}

function listMoreMenu(anchorEl) {
  const v = store.s.view;
  if (v.type === 'playlist') { playlistMenu(store.playlist(v.id), anchorEl); return; }
  if (v.type === 'album') { const a = albumOf(v.id); if (a) albumMenu(a, anchorEl); return; }
  if (v.type === 'mix') { mixMenu(v.id, anchorEl); return; }
  const items = [];
  if (v.type === 'library') {
    items.push(backend.mode === 'browser' ? { label: '음악 폴더 열기', icon: 'folder', run: () => app.openFolder() } : null,
      { label: backend.mode === 'browser' ? '파일 열기(이번 방문만)' : '파일 가져오기', icon: 'import', run: () => $('#file-input').click() },
      { label: 'M3U 플레이리스트 가져오기', icon: 'playlist', run: () => $('#m3u-input').click() },
      { label: '보관함 다시 읽기', icon: 'refresh', run: () => app.rescan() },
      { label: '보관함 폴더 설정', icon: 'folder', run: () => app.openSettings('library') });
  }
  if (v.type === 'fav') {
    items.push({ label: '즐겨찾기로 플레이리스트 만들기', icon: 'playlist', disabled: !store.s.favorites.length, run: () => newPlaylist(store.s.favorites) });
  }
  if (v.type === 'recent') {
    items.push({ label: '최근 재생 기록 지우기', icon: 'trash', danger: true, run: async () => {
      if (await confirmBox('기록 지우기', '최근 재생 기록을 모두 지웁니다.', '지우기', true)) { store.s.recent = []; store.changed('recent'); renderList(); }
    } });
  }
  openMenu(items, anchorEl);
}

function dropTarget(el, onIds) {
  el.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('application/x-sp-tracks')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    el.classList.add('drop-target');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
  el.addEventListener('drop', (e) => {
    el.classList.remove('drop-target');
    const raw = e.dataTransfer.getData('application/x-sp-tracks');
    if (!raw) return;
    e.preventDefault();
    onIds(JSON.parse(raw));
    renderSide();
    if (store.s.view.type !== 'library') renderList();
  });
}

// ── M3U ──
function exportM3U(p) {
  const lines = ['#EXTM3U', `#PLAYLIST:${p.name}`];
  for (const id of p.trackIds) {
    const t = store.tracks.get(id);
    if (!t) continue;
    lines.push(`#EXTINF:${Math.round(t.duration)},${t.composer ? `${t.composer} - ` : ''}${t.title}`, t.path);
  }
  const blob = new Blob([`${lines.join('\r\n')}\r\n`], { type: 'audio/x-mpegurl' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.m3u8` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('M3U 파일을 내려받았습니다');
}

export async function importM3U(file) {
  const text = await file.text();
  const key = (s) => s.replace(/\//g, '\\').toLowerCase();
  const byPath = new Map([...store.tracks.values()].map((t) => [key(t.path), t.id]));
  const byName = new Map([...store.tracks.values()].map((t) => [key(t.path).split('\\').pop(), t.id]));
  const ids = [];
  let miss = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const k = key(line);
    const id = byPath.get(k) || byName.get(k.split('\\').pop());
    if (id) ids.push(id); else miss++;
  }
  const name = file.name.replace(/\.m3u8?$/i, '');
  const p = store.createPlaylist(name, ids);
  setView('playlist', p.id);
  toast(`'${p.name}' 가져옴: ${ids.length}곡${miss ? `, 보관함에 없는 ${miss}곡은 뺌` : ''}`);
}

// ═════════ 대기열 ═════════
export function renderQueue() {
  const body = $('#queue-body');
  if ($('#queue').hidden) return;
  body.replaceChildren();
  const item = (id, { now, onX, onPlay, cls } = {}) => {
    const t = store.tracks.get(id);
    const el = h('div', { class: `q-item${now ? ' now' : ''}${cls ? ` ${cls}` : ''}` },
      h('div', h('div.t1', t?.title || '없는 파일'), h('div.t2', t?.composer || t?.artist || '')),
      h('div.d', t ? fmtTime(t.duration) : ''),
      onX ? h('button.x', { title: '빼기', 'aria-label': '빼기', html: icon('close'), onclick: onX }) : h('span'));
    if (onPlay) el.addEventListener(matchMedia('(hover: none)').matches ? 'click' : 'dblclick', (e) => { if (!e.target.closest('.x')) onPlay(); });
    return el;
  };
  body.append(h('div.q-sec', h('span', '지금 재생 중')));
  if (player.cur) body.append(item(player.cur, { now: true }));
  else body.append(h('div.q-empty', '재생 중인 곡이 없습니다'));
  const q = store.s.playback.queue;
  body.append(h('div.q-sec', h('span', `다음 대기열 ${q.length ? `(${q.length})` : ''}`),
    q.length ? h('button.text-btn', { onclick: () => { store.s.playback.queue = []; store.save(); renderQueue(); } }, '모두 지우기') : null));
  if (!q.length) body.append(h('div.q-empty', '비어 있습니다'));
  q.forEach((id, i) => body.append(item(id, {
    onX: () => { q.splice(i, 1); store.save(); renderQueue(); },
    onPlay: () => player.playFromQueue(i),
  })));
  const pb = store.s.playback;
  const up = player.upcoming(60);
  const src = pb.ctx ? (pb.ctx.type === 'playlist' ? store.playlist(pb.ctx.id)?.name : pb.ctx.type === 'mix' ? MIX[pb.ctx.id]?.name
    : pb.ctx.type === 'album' ? albumOf(pb.ctx.id)?.title : VIEW_NAMES[pb.ctx.type]) : null;
  body.append(h('div.q-sec', h('span', `이어서 재생${src ? ` (${src})` : ''}`), h('span', store.s.shuffle ? '셔플' : '')));
  if (!up.length) body.append(h('div.q-empty', store.s.repeat === 'off' ? '마지막 곡입니다' : '없음'));
  for (const u of up) body.append(item(u.id, { onPlay: () => player.jumpToPos(u.pos) }));
  hydrateIcons(body);
}

export function toggleQueue(force) {
  const q = $('#queue');
  const show = force === undefined ? q.hidden || !$('#app').classList.contains('open') : force;
  if (show) app.openPanel?.();
  q.hidden = !show;
  $('#btn-queue').classList.toggle('on', !q.hidden);
  renderQueue();
}
