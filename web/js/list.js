// 왼쪽(보관함·플레이리스트) + 오른쪽 곡 목록 + 대기열 + 끌어 놓기
import { $, h, fmtTime, fmtTotal } from './util.js';
import { backend } from './backend.js';
import { icon, hydrateIcons, setIcon } from './icons.js';
import { store, sorter, CATEGORIES, CATEGORY_NAME } from './store.js';
import { player } from './player.js';
import { app, toast, openMenu, confirmBox, promptBox } from './ui.js';
import { study, today, hm } from './study.js';
import * as studyView from './study-view.js';

const VIEW_NAMES = { library: '모든 곡', albums: '앨범', fav: '즐겨찾기', recent: '최근 재생', study: '공부 기록' };
const LIB_SORTS = [['album', '앨범 순'], ['title', '제목'], ['composer', '작곡가'], ['duration', '짧은 곡부터'], ['duration-desc', '긴 곡부터'], ['added', '최근 추가']];
const PL_SORTS = [['', '정렬하기…'], ['album', '앨범 순으로'], ['title', '제목 순으로'], ['composer', '작곡가 순으로'], ['duration', '짧은 곡부터'], ['duration-desc', '긴 곡부터']];

let query = '';
let rows = [];        // 지금 보이는 줄: {id, idx(원본 목록 안 위치)}
let sel = new Set();  // 선택한 줄의 idx
let anchor = null;
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function currentView() { return store.s.view; }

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
const albumLine = (a) => [a.artist, a.year].filter(Boolean).join(' · ');

/** 표지 주소(내 곡은 풀린 뒤에야 있다 — 풀리면 artReady가 채운다) */
function albumArt(a) {
  const t = store.tracks.get(a.ids[0]);
  return t?.hasArt ? backend.artUrl(t.id) : null;
}
function coverEl(a, cls) {
  const t = store.tracks.get(a.ids[0]);
  const art = albumArt(a);
  return h('div', { class: cls, dataset: { art: t?.art || '' } },
    art ? h('img', { src: art, alt: '', decoding: 'async' }) : h('span', a.title));
}
/** 내 곡 표지가 풀렸을 때(app.js onArt) — 보이는 앨범 표지를 채운다 */
export function artReady(file) {
  for (const el of document.querySelectorAll(`#list [data-art="${file}"]`)) {
    const a = el.closest('.al-card') ? albumOf(el.closest('.al-card').dataset.key) : albumOf(store.s.view.id);
    const url = a && albumArt(a);
    if (url) el.replaceChildren(h('img', { src: url, alt: '', decoding: 'async' }));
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
    { label: '이 앨범으로 플레이리스트 만들기', icon: 'playlist', run: () => { const p = store.createPlaylist(a.title, ids); renderSide(); toast(`'${p.name}' ${ids.length}곡`); } },
  ], at);
}

function renderAlbumGrid(q) {
  const words = q ? q.split(/\s+/) : [];
  const list = albums().filter((a) => {
    if (!words.length) return true;
    const hay = norm(`${a.title} ${a.artist} ${a.ids.map((id) => store.tracks.get(id)?.title).join(' ')}`);
    return words.every((w) => hay.includes(w));
  });
  rows = list.flatMap((a) => a.ids.map((id) => ({ id, idx: -1 })));
  sel.clear();
  anchor = null;
  renderHead();
  $('#list-meta').textContent = `${q ? `${list.length} / ${albums().length}` : list.length}개 앨범 · ${rows.length}곡`;
  $('#rows').replaceChildren(h('div.al-grid', list.map((a) => h('div.al-card', { dataset: { key: a.key }, tabindex: 0, title: `${a.title}\n${albumLine(a)}` },
    coverEl(a, 'al-cover'), h('div.al-t1', a.title), h('div.al-t2', albumLine(a))))));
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
  if (v.type === 'fav') return store.s.favorites;
  if (v.type === 'recent') return store.s.recent.map((r) => r.id);
  if (v.type === 'albums') return albums().flatMap((a) => a.ids);
  if (v.type === 'album') return albumOf(v.id)?.ids || [];
  let ids = [...store.libraryIds];
  if (v.type === 'category') ids = ids.filter((id) => (store.tracks.get(id)?.category || 'other') === v.id);
  return ids.sort(sorter(store.s.sort.library, store.tracks));
}

function sourceIdsFor(v) {
  const keep = store.s.view;
  store.s.view = v;
  const ids = sourceIds();
  store.s.view = keep;
  return ids;
}

function ctxDesc() {
  const v = store.s.view;
  return { type: v.type, id: v.id ?? null };
}

function viewName(v = store.s.view) {
  if (v.type === 'playlist') return store.playlist(v.id)?.name || '플레이리스트';
  if (v.type === 'category') return CATEGORY_NAME[v.id] || '분류';
  if (v.type === 'album') return albumOf(v.id)?.title || '앨범';
  return VIEW_NAMES[v.type] || '모든 곡';
}

export function setView(type, id = null) {
  store.s.view = { type, id };
  query = '';
  $('#search').value = '';
  sel.clear();
  anchor = null;
  store.save();
  app.closeSideOverlay?.();
  renderSide();
  renderList();
  $('#rows').scrollTop = 0;
}

/** 왼쪽 "공부 기록" 옆 오늘 합계만 고치기(1초마다 불려도 가볍게) */
export function renderStudyCount() {
  const c = $('#nav-study .count');
  if (c) { const v = hm(study.total(today())); if (c.textContent !== v) c.textContent = v; }
}

// ═════════ 왼쪽 ═════════
export function renderSide() {
  const v = store.s.view;
  const lib = $('#nav-library');
  lib.replaceChildren();
  const item = (type, ic, label, count, id = null) => {
    const on = (v.type === type && (v.id ?? null) === id) || (type === 'albums' && v.type === 'album');
    const b = h('button', { class: `nav-item${on ? ' active' : ''}`, 'data-icon': ic },
      h('span.label', label), count != null ? h('span.count', count) : null);
    b.addEventListener('click', () => setView(type, id));
    return b;
  };
  const nAlbums = albums().length;
  lib.append(...[item('library', 'disc', '모든 곡', store.libraryIds.length),
    nAlbums ? item('albums', 'album', '앨범', nAlbums) : null,
    item('fav', 'heart', '즐겨찾기', store.s.favorites.length),
    item('recent', 'recent', '최근 재생', null),
    item('study', 'chart', '공부 기록', hm(study.total(today())))].filter(Boolean));
  lib.lastElementChild.id = 'nav-study';
  const fav = lib.querySelector('[data-icon="heart"]');
  dropTarget(fav, (ids) => {
    let n = 0;
    for (const id of ids) if (!store.isFav(id)) { store.toggleFav(id); n++; }
    toast(n ? `즐겨찾기에 ${n}곡 추가` : '이미 즐겨찾기에 있습니다');
  });

  const pl = $('#nav-playlists');
  pl.replaceChildren();
  for (const p of store.s.playlists) {
    const b = item('playlist', 'playlist', p.name, p.trackIds.length, p.id);
    b.addEventListener('dblclick', () => inlineRename(b, p));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); playlistMenu(p, { x: e.clientX, y: e.clientY }); });
    dropTarget(b, (ids) => addToPlaylistToast(p.id, ids));
    pl.append(b);
  }
  if (!store.s.playlists.length) pl.append(h('div', { style: { padding: '6px 20px', fontSize: '12px', color: 'var(--fg-3)' } }, '+ 를 눌러 만듭니다'));
  // 분류: 피아노만, 관현악만… 모아 듣기(플레이리스트보다 아래)
  const counts = {};
  for (const t of store.tracks.values()) counts[t.category || 'other'] = (counts[t.category || 'other'] || 0) + 1;
  const cats = $('#nav-categories');
  cats.replaceChildren();
  for (const [key, label] of CATEGORIES) {
    if (!counts[key]) continue;
    const b = item('category', 'category', label, counts[key], key);
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const ids = sourceIdsFor({ type: 'category', id: key });
      openMenu([
        { label: '재생', icon: 'play', run: () => playIds({ type: 'category', id: key }, ids, 0, false) },
        { label: '셔플 재생', icon: 'shuffle', run: () => playIds({ type: 'category', id: key }, ids, -1, true) },
        { label: '이 분류로 플레이리스트 만들기', icon: 'playlist', run: () => { const p = store.createPlaylist(label, ids); renderSide(); toast(`'${p.name}' ${ids.length}곡`); } },
      ], { x: e.clientX, y: e.clientY });
    });
    cats.append(b);
  }
  $('#cat-head').hidden = !cats.children.length;
  hydrateIcons($('#side'));
}

function inlineRename(btn, p) {
  // 버튼 안에는 입력칸을 둘 수 없어(입력이 안 됨) 줄 전체를 입력용 줄로 바꾼다
  const inp = h('input', { type: 'text', value: p.name });
  const line = h('div', { class: 'nav-item active', 'data-icon': 'playlist' }, h('span.label', inp));
  btn.replaceWith(line);
  hydrateIcons(line);
  inp.focus();
  inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    if (ok && inp.value.trim()) store.renamePlaylist(p.id, inp.value);
    renderSide();
    renderHead();
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('click', (e) => e.stopPropagation());
}

export async function newPlaylist(ids = []) {
  const p = store.createPlaylist('새 플레이리스트', ids);
  setView('playlist', p.id);
  const btn = [...$('#nav-playlists').children].find((b) => b.querySelector('.label')?.textContent === p.name);
  if (btn) inlineRename(btn, p);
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
  const v = store.s.view;
  const title = $('#list-title');
  title.textContent = viewName();
  // 공부 기록: 곡 목록 대신 기록 화면(study-view.js)
  const isStudy = v.type === 'study';
  $('.list-actions').hidden = isStudy;
  $('#study-view').hidden = !isStudy;
  $('#rows').hidden = isStudy;
  if (isStudy) {
    $('#list-crumb').hidden = true;
    title.classList.remove('editable');
    title.title = '';
    const head = title.closest('.list-head');
    head.classList.remove('has-art');
    head.querySelector('.list-art')?.remove();
    $('#rows-head').hidden = true;
    $('#empty').hidden = true;
    studyView.renderMeta();
    return;
  }
  title.classList.toggle('editable', v.type === 'playlist');
  // 앨범 한 장: 위에 "앨범"(눌러서 앨범 모두로), 왼쪽에 표지
  const al = v.type === 'album' ? albumOf(v.id) : null;
  $('#list-crumb').hidden = v.type !== 'album';
  const head = title.closest('.list-head');
  head.classList.toggle('has-art', !!al);
  head.querySelector('.list-art')?.remove();
  if (al) head.prepend(coverEl(al, 'list-art'));
  title.title = v.type === 'playlist' ? '눌러서 이름 바꾸기' : '';
  const ids = rows.map((r) => r.id);
  const total = ids.reduce((a, id) => a + (store.tracks.get(id)?.duration || 0), 0);
  const all = sourceIds().length;
  $('#list-meta').textContent = `${al ? `${albumLine(al)} · ` : ''}${query ? `${ids.length} / ${all}곡` : `${all}곡`} · ${fmtTotal(total)}`;
  $('#btn-add-tracks').hidden = v.type !== 'playlist';
  const sortSel = $('#sort');
  sortSel.replaceChildren();
  if (v.type === 'library' || v.type === 'category') {
    for (const [k, l] of LIB_SORTS) sortSel.append(h('option', { value: k, selected: store.s.sort.library === k || null }, l));
    sortSel.hidden = false;
  } else if (v.type === 'playlist') {
    for (const [k, l] of PL_SORTS) sortSel.append(h('option', { value: k }, l));
    sortSel.hidden = false;
  } else sortSel.hidden = true;
  $('#rows-head').hidden = !ids.length || v.type === 'albums';
}

export function renderList() {
  if (store.s.view.type === 'study') { rows = []; sel.clear(); renderHead(); studyView.render(); return; }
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
    const row = h('div.row', { draggable: 'true', dataset: { pos, idx: r.idx, id: r.id } });
    if (!t) {
      row.classList.add('missing');
      row.append(h('div.no', h('span.n', pos + 1)), h('div.t', h('div.t1', '없는 파일'), h('div.t2', '보관함에서 찾을 수 없습니다')), h('div.d', ''), h('span'), moreBtn());
    } else {
      const sub = t.composer || t.artist || '';
      row.append(
        h('div.no', h('span.n', showNo ? (t.trackNo || pos + 1) : pos + 1),
          h('button.play-mini', { title: '재생', html: icon('play'), tabindex: -1 })),
        h('div.t', h('div.t1', { title: t.title }, t.title), h('div.t2', sub || t.album)),
        h('div.d', fmtTime(t.duration)),
        h('button', { class: `fav${store.isFav(t.id) ? ' on' : ''}`, title: '즐겨찾기', html: icon(store.isFav(t.id) ? 'heart-fill' : 'heart'), tabindex: -1 }),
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
      : v.type === 'playlist' ? '아직 곡이 없습니다.<br><b>곡 추가</b>를 누르거나, 다른 목록에서 곡을 끌어 왼쪽 플레이리스트 이름 위에 놓습니다.'
      : v.type === 'fav' ? '곡 옆의 하트를 누르면 여기에 모입니다.'
      : v.type === 'recent' ? '아직 재생한 곡이 없습니다.'
      : v.type === 'album' ? '이 앨범을 찾을 수 없습니다.<br>내 곡이 잠겨 있으면 비밀번호로 연 뒤에 보입니다.'
      : `보관함이 비어 있습니다.<br>음악 파일을 창에 끌어 놓거나 <b>설정 → 보관함</b>에서 폴더를 추가합니다.`;
  } else empty.hidden = true;
}

const moreBtn = () => h('button.more', { title: '더 보기', html: icon('more'), tabindex: -1 });
function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

export function markPlaying() {
  const cur = player.cur;
  for (const row of $('#rows').children) {
    const on = row.dataset.id === cur;
    row.classList.toggle('playing', on);
    const no = row.querySelector('.no');
    const bars = no?.querySelector('.eqbars');
    if (on && !bars) {
      no.querySelector('.n').hidden = true;
      no.prepend(h('div', { class: `eqbars${player.playing ? ' on' : ''}` }, h('i'), h('i'), h('i')));
    } else if (!on && bars) {
      bars.remove();
      no.querySelector('.n').hidden = false;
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
  const box = $('#rows');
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
    if (!row || e.target.closest('button')) return;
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
    if (v.type === 'library' || v.type === 'category') { store.s.sort.library = k; store.save(); renderList(); }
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
  $('#list-crumb').addEventListener('click', () => setView('albums'));
  $('#btn-new-playlist').addEventListener('click', () => newPlaylist());
}

function listMoreMenu(anchorEl) {
  const v = store.s.view;
  if (v.type === 'playlist') { playlistMenu(store.playlist(v.id), anchorEl); return; }
  if (v.type === 'album') { const a = albumOf(v.id); if (a) albumMenu(a, anchorEl); return; }
  const items = [];
  if (v.type === 'library') {
    items.push(backend.mode === 'browser' ? { label: '음악 폴더 열기', icon: 'folder', run: () => app.openFolder() } : null,
      { label: backend.mode === 'browser' ? '파일 열기(이번 방문만)' : '파일 가져오기', icon: 'import', run: () => $('#file-input').click() },
      { label: 'M3U 플레이리스트 가져오기', icon: 'playlist', run: () => $('#m3u-input').click() },
      { label: '보관함 다시 읽기', icon: 'refresh', run: () => app.rescan() },
      { label: '보관함 폴더 설정', icon: 'folder', run: () => app.openSettings('library') });
  }
  if (v.type === 'category') {
    items.push({ label: '이 분류로 플레이리스트 만들기', icon: 'playlist', run: () => newPlaylist(sourceIds()) });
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
      onX ? h('button.x', { title: '빼기', html: icon('close'), onclick: onX }) : h('span'));
    if (onPlay) el.addEventListener('dblclick', onPlay);
    return el;
  };
  body.append(h('div.q-sec', h('span', '지금 재생 중')));
  if (player.cur) body.append(item(player.cur, { now: true }));
  else body.append(h('div.q-empty', '재생 중인 곡이 없습니다'));
  const q = store.s.playback.queue;
  body.append(h('div.q-sec', h('span', `다음 대기열 ${q.length ? `(${q.length})` : ''}`),
    q.length ? h('button.text-btn', { onclick: () => { store.s.playback.queue = []; store.save(); renderQueue(); } }, '모두 지우기') : null));
  if (!q.length) body.append(h('div.q-empty', '곡의 더 보기 메뉴에서 "다음에 재생"·"대기열에 추가"로 넣습니다'));
  q.forEach((id, i) => body.append(item(id, {
    onX: () => { q.splice(i, 1); store.save(); renderQueue(); },
    onPlay: () => player.playFromQueue(i),
  })));
  const pb = store.s.playback;
  const up = player.upcoming(60);
  const src = pb.ctx ? (pb.ctx.type === 'playlist' ? store.playlist(pb.ctx.id)?.name : pb.ctx.type === 'category' ? CATEGORY_NAME[pb.ctx.id]
    : pb.ctx.type === 'album' ? albumOf(pb.ctx.id)?.title : VIEW_NAMES[pb.ctx.type]) : null;
  body.append(h('div.q-sec', h('span', `이어서 재생${src ? ` — ${src}` : ''}`), h('span', store.s.shuffle ? '셔플' : '')));
  if (!up.length) body.append(h('div.q-empty', store.s.repeat === 'off' ? '마지막 곡입니다' : '없음'));
  for (const u of up) body.append(item(u.id, { onPlay: () => player.jumpToPos(u.pos) }));
  hydrateIcons(body);
}

export function toggleQueue(force) {
  const q = $('#queue');
  q.hidden = force === undefined ? !q.hidden : !force;
  $('#btn-queue').classList.toggle('on', !q.hidden);
  renderQueue();
}
