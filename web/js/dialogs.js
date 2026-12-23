// 설정 창, 곡 추가 창, 곡 정보 창, 이퀄라이저
import { $, h, fmtTime, clamp, drag, IS_IOS, kv } from './util.js';
import { backend } from './backend.js';
import { priv, forget } from './private.js';
import { hydrateIcons } from './icons.js';
import { store, CATEGORIES, CATEGORY_NAME } from './store.js';
import { player, EQ_FREQS, EQ_PRESETS, directMode } from './player.js';
import { timers } from './timer.js';
import { study } from './study.js';
import { askPermission, notifyState } from './notify.js';
import { subColor } from './study-view.js';
import { app, toast, openDialog, closeDialog, seg, switchBtn, togglePopover, placePop, popoverOpen } from './ui.js';

// ═════════ 설정 ═════════
export function openSettings(tab = 'play') {
  const body = h('div.dlg-body');
  const tabs = h('div.tabs');
  const TABS = [['play', '재생'], ['timer', '타이머'], ['study', '공부'], ['library', '보관함'], ['keys', '단축키']];
  const show = (k) => {
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.k === k);
    body.replaceChildren(...{ play: playTab, timer: timerTab, study: studyTab, library: libraryTab, keys: keysTab }[k]().filter(Boolean));
    hydrateIcons(body);
  };
  for (const [k, l] of TABS) tabs.append(h('button', { dataset: { k }, onclick: () => show(k) }, l));
  openDialog({ title: '설정', body: h('div', tabs, body), wide: true });
  show(tab);
}

const row = (label, ...ctl) => h('div.form-row', h('label', label), h('div.ctl', ...ctl));
const hint = (text) => h('p.form-hint', text);
const S = () => store.s.settings;

function playTab() {
  const st = S();
  return [
    row('부드럽게 멈추기', switchBtn(st.fadeOnPause, (v) => { st.fadeOnPause = v; store.save(); }), h('span.note', '일시정지·재생 때 소리를 잠깐 줄였다 키웁니다')),
    row('켤 때 이어서 재생', switchBtn(st.resumeOnStart, (v) => { st.resumeOnStart = v; store.save(); }), h('span.note', '끄면 지난 위치에 멈춘 채로 켜집니다')),
    row('화면이 꺼져도 재생', seg([['auto', `자동(이 기기: ${IS_IOS ? '켬' : '끔'})`], ['element', '켬'], ['webaudio', '끔']], st.audioMode || 'auto', (v) => {
      st.audioMode = v;
      store.save();
      if (directMode() !== player.direct) toast('새로 고침하면 적용됩니다', { label: '새로 고침', run: () => { store.save.flush?.(); setTimeout(() => location.reload(), 300); } });
    })),
    hint('켜면 음악과 배경 소리를 브라우저의 기본 재생기로 틀어, iPhone·iPad 홈 화면 앱에서 화면을 꺼도 계속 나옵니다(잠금 화면에서 재생·다음 곡도 됨). 대신 이퀄라이저, 부드러운 멈춤, 실제 레벨미터, 휴식 때 소리 줄이기가 빠지고, iPhone·iPad에서는 소리 크기를 기기 버튼으로 조절합니다. 자동은 iPhone·iPad에서만 켭니다.'),
    row('재생 기록', h('button.btn', { onclick: openPlayLog }, '곡이 바뀐 까닭 보기')),
    player.direct ? row('배경 소리 기록', h('button.btn', { onclick: openAmbLog }, '보기')) : null,
    priv.on ? row('비밀번호', h('button.btn', { onclick: () => { store.save.flush?.(); forget(); setTimeout(() => location.reload(), 300); } }, '잠그기')) : null,
    priv.on ? hint('이 기기에 기억해 둔 비밀번호를 지우고 다시 잠급니다.') : null,
  ];
}

/** 곡이 왜 바뀌었는지(끝남·다음 단추·잠금 화면·오류·다시 받기) 최근 40개 — 곡이 저절로 넘어갈 때 원인 찾기용 */
function openPlayLog() {
  const L = kv.json('sp-playlog', []);
  const KIND = {
    'next:ended': '곡이 끝나 다음 곡', 'next:user': '다음 단추', 'next:remote': '잠금 화면·이어폰의 다음', 'next:error': '재생 오류로 건너뜀',
    'next:missing': '없는 곡이라 건너뜀', 'next:sleep': '수면 타이머', 'next:auto': '다음 곡', 'ended-early': '중간에 끊겨 그 자리부터 다시',
    retry: '오류 → 다시 받기', error: '오류(다시 받아도 실패)', missing: '없는 곡',
    'play-reject': '재생이 막힘', 'load-fail': '내 곡 받기·풀기 실패', 'media-error': '소리 파일 오류',
  };
  const p2 = (x) => String(x).padStart(2, '0');
  const rows = L.slice().reverse().map((e) => {
    const d = new Date(e.t);
    const extra = [e.at != null ? `${fmtTime(e.at)} 지점` : '', e.code ? `오류 ${e.code}` : '', e.msg || '', e.src ? `주소 ${e.src}` : ''].filter(Boolean).join(', ');
    return h('div.form-row', h('label', `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`),
      h('div.ctl', h('span', `${KIND[e.kind] || e.kind}${extra ? ` (${extra})` : ''} — ${e.title || ''}`)));
  });
  openDialog({ title: '재생 기록', body: h('div.dlg-body', rows.length ? rows : [hint('아직 기록이 없습니다.')],
    hint('곡이 저절로 넘어가면 이 화면을 찍어 보내 주세요. 기록은 이 기기에만 남습니다.')) });
}

/** 직접 재생(iPhone·iPad) 배경 소리의 A·B 자리 옮김·멈춤·끊김 — 소리가 출렁일 때 원인 찾기용 */
function openAmbLog() {
  const L = kv.json('sp-amblog', []);
  const KIND = { start: '틀기', aligned: '새 A 돎', 'seek-B': 'B 자리 옮김', 'nudge-B': 'B 빠르기로 맞춤', pause: '멈춤', waiting: '끊김(받는 중)', stalled: '끊김(멈춤)', 'play-fail': '틀기 실패',
    stuck: '시각이 멈춤', reload: '같은 자리에서 다시 받기', 'B-dead': 'B가 돌지 않음 → 하나로', 'stream-fail': '이어 틀기 실패 → A·B로', 'solo-fail': '하나로 틀기 실패',
    blocked: '재생 허락 없음(화면을 누른 뒤 다시)', 'mix-fail': '섞기 실패', 'sw-fail': '서비스 워커 등록 실패' };
  const MODE = { stream: '이어 틀기', pair: 'A·B', solo: '하나' };
  const p2 = (x) => String(x).padStart(2, '0');
  const rows = L.slice().reverse().map((e) => {
    const d = new Date(e.t);
    const { t, kind, ...rest } = e;
    const extra = Object.entries(rest).map(([k, v]) => (k === 'mode' ? MODE[v] || v : `${k} ${v}`)).join(', ');
    return h('div.form-row', h('label', `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`),
      h('div.ctl', h('span', `${KIND[kind] || kind}${extra ? ` (${extra})` : ''}`)));
  });
  openDialog({ title: '배경 소리 기록', body: h('div.dlg-body', rows.length ? rows : [hint('아직 기록이 없습니다.')],
    hint('배경 소리가 출렁이거나 끊기면 이 화면을 찍어 보내 주세요. 기록은 이 기기에만 남습니다.')) });
}

function timerTab() {
  const p = S().pomodoro;
  const num = (key, min, max) => {
    const inp = h('input', { type: 'number', min, max, value: p[key] });
    inp.addEventListener('change', () => { p[key] = clamp(Math.round(Number(inp.value) || min), min, max); inp.value = p[key]; store.save(); timers.emit('change'); });
    return inp;
  };
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: p.chimeVolume, style: { width: '160px', accentColor: 'var(--accent)' } });
  vol.addEventListener('input', () => { p.chimeVolume = Number(vol.value); store.save(); });
  return [
    row('집중', num('focus', 1, 180), '분'),
    row('짧은 휴식', num('short', 1, 60), '분'),
    row('긴 휴식', num('long', 1, 90), '분'),
    row('긴 휴식 간격', num('every', 2, 12), '번 집중마다'),
    row('휴식 때 음악', seg([['continue', '계속 재생'], ['quiet', '작게'], ['pause', '일시정지']], p.breakMusic, (v) => { p.breakMusic = v; store.save(); })),
    row('휴식 뒤 바로 집중', switchBtn(p.autoNext, (v) => { p.autoNext = v; store.save(); }), h('span.note', '끄면 휴식이 끝난 뒤 시작을 눌러야 합니다')),
    row('기기 알림', switchBtn(p.notify, async (v) => { p.notify = v; store.save(); if (v && (await askPermission()) === 'denied') toast('이 기기에서 알림이 막혀 있습니다. 기기 설정에서 켜 주십시오'); }), h('span.note', notifyState() === 'none' ? '이 브라우저는 알림을 지원하지 않습니다' : '집중 시간이 끝나면 쉴지 묻습니다')),
    row('알림음', switchBtn(p.chime, (v) => { p.chime = v; store.save(); }), vol,
      h('button.text-btn', { onclick: () => player.chime('up', p.chimeVolume) }, '들어 보기')),
    hint('쉬기를 누를 때까지 타이머와 순공 시간은 계속 셉니다.'),
    hint('iPhone·iPad에서 다른 앱을 쓰는 동안의 알림은 음악이나 배경 소리가 나고 있을 때만 옵니다.'),
  ];
}

// ═════════ 공부(순공 시간) ═════════
function studyTab() {
  const goal = h('input', { type: 'number', min: 0, max: 16, step: 0.5, value: study.goal ? study.goal / 60 : '' , placeholder: '없음' });
  goal.addEventListener('change', () => {
    const hrs = Math.max(0, Math.min(16, Math.round((Number(goal.value) || 0) * 2) / 2));
    goal.value = hrs || '';
    study.setGoal(hrs * 60);
  });
  const list = h('div.sub-list');
  const drawSubs = () => {
    const all = study.subjects(true);
    list.replaceChildren(...all.map((x) => {
      const name = h('input', { type: 'text', value: x.name, maxlength: 40 });
      name.addEventListener('change', () => { if (name.value.trim()) study.renameSubject(x.id, name.value); else name.value = x.name; });
      name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
      return h('div', { class: x.hidden ? 'off' : null },
        h('i.sv-chip', { style: { background: x.hidden ? 'transparent' : subColor(x.id) } }), name,
        h('button.text-btn', { onclick: () => { study.hideSubject(x.id, !x.hidden); drawSubs(); } }, x.hidden ? '다시 넣기' : '빼기'));
    }), ...(all.length ? [] : [h('p.form-hint', { style: { margin: '8px 10px' } }, '과목이 없습니다. 과목 없이도 순공 시간은 적힙니다.')]));
  };
  drawSubs();
  const add = h('input', { type: 'text', placeholder: '새 과목 이름', maxlength: 40 });
  const doAdd = () => { const x = study.addSubject(add.value); if (x) { add.value = ''; drawSubs(); } };
  add.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doAdd(); });
  const sync = h('span', { style: { color: 'var(--fg-2)' } });
  const drawSync = () => {
    const sy = study.sy;
    const last = sy.last ? new Date(sy.last) : null;
    const when = last ? `${last.getMonth() + 1}/${last.getDate()} ${String(last.getHours()).padStart(2, '0')}:${String(last.getMinutes()).padStart(2, '0')}` : '아직 없음';
    sync.textContent = !study.remote ? '이 기기에만 적힘(비밀번호로 연 사이트에서만 서버에 저장)'
      : sy.state === 'busy' ? '맞추는 중…' : sy.state === 'err' ? `못 맞춤: ${sy.err} — 30초 뒤 다시` : `맞춤, 마지막 ${when}`;
  };
  drawSync();
  const onSync = () => { if (!sync.isConnected) { study.removeEventListener('sync', onSync); return; } drawSync(); };
  study.on('sync', onSync);
  return [
    row('하루 목표', goal, '시간', h('span.note', '비워 두면 목표 없이 적기만 합니다')),
    h('div.form-row', h('label', '과목'), h('div.ctl', { style: { display: 'block' } }, list,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '8px' } }, add, h('button.btn', { onclick: doAdd }, '더하기')))),
    row('서버', sync, study.remote ? h('button.text-btn', { onclick: () => study.syncNow() }, '지금 맞추기') : null),
    hint('화면이 꺼지거나 다른 앱으로 가도 셉니다. 날짜는 새벽 5시에 바뀝니다.'),
    hint('과목을 빼도 지난 기록에는 남습니다.'),
  ];
}

function libraryTab() {
  const box = h('div');
  const browserMode = backend.mode === 'browser';
  const apply = (res) => { if (res) { store.setLibrary(res); app.afterLibrary(); } };
  const draw = () => {
    const lib = store.lib;
    const list = h('div.folder-list');
    for (const f of lib.configFolders || []) {
      const pend = (lib.pending || []).includes(f);
      list.append(h('div', h('span', `${f}${pend ? '  (다시 허락 필요)' : ''}`), h('button.text-btn', { onclick: async () => {
        apply(await backend.removeFolder(f));
        draw();
      } }, '빼기')));
    }
    if (!(lib.configFolders || []).length) list.append(h('div', h('span', '폴더 없음')));
    const addPath = async (p) => {
      if (!p) return;
      try {
        const res = await backend.addFolder(p);
        apply(res);
        toast(`보관함: ${res.tracks.length}곡`);
        draw();
      } catch (e) { toast(e.message); }
    };
    const pickBtn = h('button.btn', { 'data-icon': 'folder', onclick: async () => {
      try { const res = await backend.pickFolder(); if (res) { apply(res); toast(`보관함: ${res.tracks.length}곡`); draw(); } }
      catch (e) { toast(e.message); }
    } }, h('span', browserMode ? '음악 폴더 열기' : '폴더 고르기'));
    const manual = h('input', { type: 'text', placeholder: '폴더 경로를 붙여 넣고 추가', style: { flex: 1 } });
    manual.addEventListener('keydown', (e) => e.stopPropagation());
    const controls = browserMode
      ? h('div', { style: { display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' } },
        backend.supported ? pickBtn : null,
        h('button.btn', { 'data-icon': 'import', onclick: () => $('#dir-input').click() }, h('span', '폴더 고르기(이번 방문만)')),
        (lib.pending || []).length ? h('button.btn.primary', { onclick: async () => { apply(await backend.grant()); draw(); } }, '다시 허락') : null)
      : h('div', { style: { display: 'flex', gap: '6px', marginTop: '8px' } }, pickBtn, manual,
        h('button.btn', { onclick: () => addPath(manual.value.trim()) }, '추가'));
    box.replaceChildren(...[
      row('보관함 폴더', h('div', { style: { width: '100%' } }, list, controls)),
      browserMode
        ? hint(`사이트 판은 고른 폴더를 이 브라우저가 직접 읽습니다. 음악 파일은 어디에도 올라가지 않고, 플레이리스트·설정은 이 브라우저에만 저장됩니다. ${backend.supported ? '다음에 열 때 브라우저가 폴더를 다시 읽어도 되는지 한 번 묻습니다.' : '이 브라우저는 폴더를 기억하지 못해 방문할 때마다 다시 골라야 합니다(Chrome·Edge 데스크톱은 기억합니다).'}`)
        : hint('하위 폴더까지 읽습니다. 이름이 _ 또는 . 으로 시작하는 폴더와, 곡별로 나눈 원본 믹스(_source.json에 적힌 파일)는 건너뜁니다.'),
      browserMode ? null : row('가져온 파일 위치', h('span', { style: { fontFamily: 'var(--font-num)', fontSize: '12px', wordBreak: 'break-all' } }, lib.importFolder || '')),
      browserMode ? null : hint('창에 끌어 놓거나 "파일 가져오기"로 넣은 파일은 이 폴더에 복사됩니다.'),
      row('지금 보관함', h('span', `${lib.tracks.length}곡`), h('button.btn', { 'data-icon': 'refresh', onclick: async () => { await app.rescan(); draw(); } }, h('span', '다시 읽기'))),
    ].filter(Boolean));
    hydrateIcons(box);
  };
  draw();
  return [box];
}

function keysTab() {
  // 배열 = 누르는 글쇠(차례로), 문자열 '+'·'/'는 글쇠 사이 표시
  const K = [
    [['Space'], '재생 / 일시정지'], [['Ctrl', '+', '→'], '다음 곡'], [['Ctrl', '+', '←'], '이전 곡 (3초가 지났으면 처음으로)'],
    [['→', '/', '←'], '5초 앞으로 / 뒤로 (Shift를 함께: 30초)'], [['Ctrl', '+', '↑', '/', '↓'], '소리 크게 / 작게'],
    [['M'], '음소거'], [['S'], '셔플'], [['R'], '반복 (전체 → 한 곡 → 끔)'], [['L'], '지금 곡 즐겨찾기'],
    [['Q'], '재생 대기열'], [['A'], '소리 판'], [['F'], '집중 화면'], [['P'], '집중 타이머 시작 / 일시정지'], [['T'], '다음 화면'],
    [['Ctrl', '+', 'F'], '검색 (/ 글쇠도 됩니다)'], [['↑', '/', '↓'], '목록에서 곡 고르기'], [['Enter'], '고른 곡 재생'],
    [['Delete'], '고른 곡을 플레이리스트에서 빼기'], [['Ctrl', '+', 'A'], '모두 고르기'], [['Esc'], '닫기 / 집중 화면 끝내기'],
    [['미디어 키'], '재생·다음·이전 (창이 뒤에 있어도)'],
  ];
  return [h('table.keys', ...K.map(([ks, d]) => h('tr', h('td', ...ks.map((x) => (x === '+' || x === '/' ? ` ${x} ` : h('kbd', x)))), h('td', d))))];
}

// ═════════ 곡 추가(플레이리스트) ═════════
export function openPicker(pid) {
  const p = store.playlist(pid);
  if (!p) return;
  const have = new Set(p.trackIds);
  const chosen = new Set();
  const search = h('input', { type: 'text', placeholder: '검색', style: { width: '100%' } });
  const list = h('div.picker-list');
  const count = h('span', { style: { marginRight: 'auto', color: 'var(--fg-2)', fontSize: '13px', alignSelf: 'center' } });
  const addBtn = h('button.btn.primary', { disabled: true }, '추가');
  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const draw = () => {
    const q = norm(search.value.trim());
    list.replaceChildren();
    for (const t of store.lib.tracks) {
      if (q && !q.split(/\s+/).every((w) => norm(`${t.title} ${t.composer} ${t.performer} ${t.album}`).includes(w))) continue;
      const already = have.has(t.id);
      const cb = h('input', { type: 'checkbox', checked: already || chosen.has(t.id) || null, disabled: already || null });
      const r = h('label', { class: `picker-row${already ? ' in' : ''}` }, cb,
        h('div', h('div.t1', t.title), h('div.t2', already ? '이미 있음' : t.composer || t.artist || '')),
        h('div.d', fmtTime(t.duration)));
      cb.addEventListener('change', () => { cb.checked ? chosen.add(t.id) : chosen.delete(t.id); upd(); });
      list.append(r);
    }
  };
  const upd = () => { count.textContent = chosen.size ? `${chosen.size}곡 고름` : ''; addBtn.disabled = !chosen.size; addBtn.textContent = chosen.size ? `${chosen.size}곡 추가` : '추가'; };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (e) => e.stopPropagation());
  addBtn.addEventListener('click', () => {
    const ids = store.lib.tracks.filter((t) => chosen.has(t.id)).map((t) => t.id);
    store.addToPlaylist(pid, ids);
    player.syncContext({ type: 'playlist', id: pid }, p.trackIds);
    closeDialog();
    app.afterPlaylistChange();
    toast(`'${p.name}'에 ${ids.length}곡 추가`);
  });
  openDialog({ title: `'${p.name}'에 곡 추가`, body: h('div.dlg-body', search, list), foot: [count, h('button.btn', { onclick: closeDialog }, '닫기'), addBtn] });
  draw();
  upd();
  search.focus();
}

// ═════════ 곡 정보 ═════════
export function openTrackEditor(id) {
  const t = store.tracks.get(id);
  if (!t) return;
  if (t.source === 'builtin') { openBuiltinInfo(t); return; }
  if (t.source === 'private') { openPrivateInfo(t); return; }
  const f = {};
  const field = (key, label) => {
    f[key] = h('input', { type: 'text', value: t[key] || '' });
    f[key].addEventListener('keydown', (e) => e.stopPropagation());
    return row(label, f[key]);
  };
  function catField() {
    f.category = h('select.select', ...CATEGORIES.map(([k, l]) => h('option', { value: k, selected: (t.category || 'other') === k || null }, l)));
    return row('분류', f.category);
  }
  const size = t.size ? `${(t.size / 1048576).toFixed(1)} MB` : '';
  const body = h('div.dlg-body',
    field('title', '제목'), field('composer', '작곡가'), field('performer', '연주자'), field('album', '앨범'), catField(),
    h('dl.info-grid', h('dt', '길이'), h('dd', fmtTime(t.duration)), h('dt', '형식·크기'), h('dd', `${t.ext.toUpperCase()} · ${size}`),
      h('dt', '파일'), h('dd', t.path)),
    hint(backend.caps.tags ? '저장하면 파일 안의 태그(ID3 등)도 바뀝니다. 파일 이름은 그대로입니다.'
      : '사이트 판은 파일을 고칠 수 없어, 바꾼 정보는 이 브라우저에서만 보입니다.'));
  const save = h('button.btn.primary', '저장');
  save.addEventListener('click', async () => {
    const changes = {};
    for (const k of Object.keys(f)) if ((f[k].value || '') !== (t[k] || '')) changes[k] = f[k].value;
    if (!Object.keys(changes).length) { closeDialog(); return; }
    save.disabled = true;
    try {
      const nt = await backend.updateTags(id, changes);
      store.upsertTrack(nt);
      closeDialog();
      app.afterTrackEdit(nt);
      toast('곡 정보를 저장했습니다');
    } catch (e) {
      save.disabled = false;
      toast(e.message);
    }
  });
  openDialog({ title: '곡 정보', body, foot: [
    backend.caps.reveal ? h('button.btn', { style: { marginRight: 'auto' }, 'data-icon': 'folder', onclick: () => backend.reveal(id) }, h('span', '탐색기에서 보기')) : h('span', { style: { marginRight: 'auto' } }),
    h('button.btn', { onclick: closeDialog }, '취소'), save] });
  f.title.focus();
}

function openPrivateInfo(t) {
  const body = h('div.dlg-body',
    h('div', { style: { fontSize: '16px', fontWeight: 600, lineHeight: 1.4 } }, t.title),
    h('dl.info-grid',
      h('dt', '아티스트'), h('dd', t.composer || '—'),
      h('dt', '앨범'), h('dd', t.album || '—'),
      h('dt', '연도'), h('dd', t.year ? String(t.year) : '—'),
      h('dt', '분류'), h('dd', CATEGORY_NAME[t.category] || '기타'),
      h('dt', '길이'), h('dd', fmtTime(t.duration)),
      h('dt', '출처'), h('dd', h('a', { href: `https://www.youtube.com/watch?v=${t.yt}`, target: '_blank', rel: 'noopener', style: { color: 'var(--accent)' } }, 'YouTube'))),
    hint('비밀번호로 잠근 내 곡입니다. 사이트에는 암호문으로만 들어 있습니다.'));
  openDialog({ title: '곡 정보', body, foot: [h('button.btn', { onclick: closeDialog }, '닫기')] });
}

function openBuiltinInfo(t) {
  const link = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener', style: { color: 'var(--accent)' } }, text);
  const body = h('div.dlg-body',
    h('div', { style: { fontSize: '16px', fontWeight: 600, lineHeight: 1.4 } }, t.title),
    h('dl.info-grid',
      h('dt', '작곡가'), h('dd', t.composer),
      h('dt', '연주'), h('dd', t.performer || '—'),
      h('dt', '작품'), h('dd', t.work || t.title),
      h('dt', '분류'), h('dd', CATEGORY_NAME[t.category] || '기타'),
      h('dt', '길이'), h('dd', fmtTime(t.duration)),
      h('dt', '녹음 출처'), h('dd', t.source_url ? link(t.source_url, t.source_name || t.source_url) : '—'),
      h('dt', '라이선스'), h('dd', t.license || '—'),
      t.credit ? h('dt', '저작자 표시') : null, t.credit ? h('dd', t.credit) : null),
    hint('사이트에 함께 들어 있는 기본 곡입니다. 저작권이 끝났거나 자유 이용이 허락된(퍼블릭 도메인·CC) 녹음만 넣었습니다.'));
  openDialog({ title: '곡 정보', body, foot: [h('button.btn', { onclick: closeDialog }, '닫기')] });
}

// ═════════ 이퀄라이저 팝오버 ═════════
export function renderEqPop(pop) {
  const eq = S().eq;
  if (player.direct) {
    pop.replaceChildren(h('div.pop-h', h('span', '이퀄라이저')),
      h('div.pop-note', '지금은 "화면이 꺼져도 재생" 방식이라 이퀄라이저를 쓸 수 없습니다(설정 → 재생에서 끄면 쓸 수 있음).'));
    return;
  }
  const presetSel = h('select.select', { style: { width: '100%' } });
  const fill = () => {
    presetSel.replaceChildren(...Object.entries(EQ_PRESETS).map(([k, p]) => h('option', { value: k, selected: eq.preset === k || null }, p.name)),
      h('option', { value: 'custom', selected: eq.preset === 'custom' || null }, '직접 조정'));
  };
  fill();
  const bands = h('div.eq-bands');
  const labels = ['80', '250', '1k', '4k', '12k'];
  const knobs = [];
  const vals = [];
  EQ_FREQS.forEach((_, i) => {
    const v = h('div.v', '');
    const sl = h('div', { class: `vslider${eq.on ? '' : ' off'}` }, h('div.mid'), h('div.knob'));
    const set = (g) => {
      eq.gains[i] = Math.round(clamp(g, -12, 12) * 2) / 2;
      eq.preset = 'custom';
      eq.on = true;
      sync();
      player.applyEq();
      store.save();
    };
    drag(sl, {
      start: (e) => { const r = sl.getBoundingClientRect(); set(12 - ((e.clientY - r.top) / r.height) * 24); },
      move: (e) => { const r = sl.getBoundingClientRect(); set(12 - ((e.clientY - r.top) / r.height) * 24); },
    });
    sl.addEventListener('dblclick', () => set(0));
    knobs.push(sl);
    vals.push(v);
    bands.append(h('div.eq-band', v, sl, h('div.f', labels[i])));
  });
  const onSw = switchBtn(eq.on, (v) => { eq.on = v; sync(); player.applyEq(); store.save(); });
  const sync = () => {
    knobs.forEach((k, i) => {
      k.classList.toggle('off', !eq.on);
      k.querySelector('.knob').style.top = `${((12 - eq.gains[i]) / 24) * 100}%`;
      vals[i].textContent = `${eq.gains[i] > 0 ? '+' : ''}${eq.gains[i]}`;
    });
    onSw.classList.toggle('on', eq.on);
    if (presetSel.value !== eq.preset) fill();
  };
  presetSel.addEventListener('change', () => {
    const k = presetSel.value;
    if (k === 'custom') return;
    eq.preset = k;
    eq.gains = [...EQ_PRESETS[k].gains];
    eq.on = k !== 'flat' || eq.on;
    sync();
    player.applyEq();
    store.save();
  });
  pop.replaceChildren(h('div.pop-h', h('span', '이퀄라이저'), onSw), presetSel, bands,
    h('div.pop-note', '막대를 끌어 dB를 바꿉니다(두 번 누르면 0). 소리가 찢어지지 않게 올린 만큼 전체를 조금 낮춥니다.'));
  sync();
}

export function bindPopovers() {
  $('#btn-eq').addEventListener('click', (e) => togglePopover($('#pop-eq'), e.currentTarget, renderEqPop));
  addEventListener('resize', () => { const p = popoverOpen(); if (p) placePop(p, p._anchor); });
}
