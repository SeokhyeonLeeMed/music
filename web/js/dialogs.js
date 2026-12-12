// 설정 창, 곡 추가 창, 곡 정보 창, 타이머·이퀄라이저 팝오버
import { $, h, fmtTime, clamp, drag, IS_IOS, kv } from './util.js';
import { backend } from './backend.js';
import { priv, forget } from './private.js';
import { icon, hydrateIcons } from './icons.js';
import { store, CATEGORIES, CATEGORY_NAME } from './store.js';
import { player, EQ_FREQS, EQ_PRESETS, directMode } from './player.js';
import { timers, PHASE_NAME } from './timer.js';
import { ambient, SOUNDS } from './ambient.js';
import { study, today, hm, hmText } from './study.js';
import { subColor } from './study-view.js';
const SOUND_NAME = Object.fromEntries(SOUNDS.map((x) => [x.id, x.name]));
import { VIEWS, ASMR_VIEWS } from './scenes.js';
import { THEMES, themePreview, WOOD_OPTIONS, VINYL_OPTIONS, SHELL_OPTIONS, VFD_OPTIONS } from './stages.js';
import { app, toast, openDialog, closeDialog, seg, switchBtn, togglePopover, placePop, popoverOpen } from './ui.js';

const ACCENTS = ['#2f5bea', '#0f766e', '#c2410c', '#be123c', '#7c3aed', '#15803d', '#111214'];

// ═════════ 설정 ═════════
export function openSettings(tab = 'theme') {
  const body = h('div.dlg-body');
  const tabs = h('div.tabs');
  const TABS = [['theme', '테마'], ['play', '재생'], ['timer', '타이머'], ['study', '공부'], ['library', '보관함'], ['keys', '단축키']];
  const show = (k) => {
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.k === k);
    body.replaceChildren(...{ theme: themeTab, play: playTab, timer: timerTab, study: studyTab, library: libraryTab, keys: keysTab }[k]());
    hydrateIcons(body);
  };
  for (const [k, l] of TABS) tabs.append(h('button', { dataset: { k }, onclick: () => show(k) }, l));
  openDialog({ title: '설정', body: h('div', tabs, body), wide: true });
  show(tab);
}

const row = (label, ...ctl) => h('div.form-row', h('label', label), h('div.ctl', ...ctl));
const hint = (text) => h('p.form-hint', text);
const S = () => store.s.settings;
const saveTheme = () => { store.save(); app.applyTheme(); };

function themeTab() {
  const st = S();
  const cards = h('div.theme-cards');
  for (const [k, th] of Object.entries(THEMES)) {
    const c = h('button', { class: `theme-card${st.theme === k ? ' on' : ''}`, type: 'button', html: themePreview(k) },
      h('span.nm', th.name), h('span.ds', th.desc));
    c.addEventListener('click', () => { st.theme = k; store.s.ui.themeBeforeScene = null; saveTheme(); openSettings('theme'); });
    cards.append(c);
  }
  const opts = [];
  if (st.theme === 'turntable') {
    opts.push(row('받침 나무', seg(WOOD_OPTIONS, st.turntable.wood, (v) => { st.turntable.wood = v; saveTheme(); })),
      row('음반 색', seg(VINYL_OPTIONS, st.turntable.vinyl, (v) => { st.turntable.vinyl = v; saveTheme(); })));
  } else if (st.theme === 'cassette') {
    opts.push(row('카세트 껍데기', seg(SHELL_OPTIONS, st.cassette.shell, (v) => { st.cassette.shell = v; saveTheme(); })),
      row('표시창 색', seg(VFD_OPTIONS, st.cassette.display, (v) => { st.cassette.display = v; saveTheme(); })));
  } else if (st.theme === 'scene') {
    const small = (t) => h('span', { style: { color: 'var(--fg-3)', fontSize: '12px' } }, t);
    opts.push(row('풍경', sceneSelect()),
      row('현재 날씨 표시', hudSwitches()),
      row('배경 소리를 켜면', switchBtn(st.ambient.autoScene, (v) => { st.ambient.autoScene = v; store.save(); }), small('ASMR 풍경으로 바꿉니다')),
      row('소음 색 배경', switchBtn(st.scene.noiseColor, (v) => { st.scene.noiseColor = v; saveTheme(); }), small('ASMR 풍경에서 소음을 그 색으로(통합 풍경은 그 색 안개로) 보여 줍니다')));
  } else {
    const sw = h('div.swatches');
    const pick = h('input', { type: 'color', class: 'swatch-color', value: st.modern.accent, title: '직접 고르기' });
    const mark = () => { for (const b of sw.querySelectorAll('.swatch')) b.classList.toggle('on', b.dataset.c === st.modern.accent); };
    for (const c of ACCENTS) {
      sw.append(h('button', { class: 'swatch', type: 'button', dataset: { c }, style: { background: c }, title: c,
        onclick: () => { st.modern.accent = c; pick.value = c; mark(); saveTheme(); } }));
    }
    pick.addEventListener('input', () => { st.modern.accent = pick.value; mark(); saveTheme(); });
    sw.append(pick);
    mark();
    opts.push(row('밝기', seg([['system', '시스템 따라'], ['light', '밝게'], ['dark', '어둡게']], st.modern.mode, (v) => { st.modern.mode = v; saveTheme(); })),
      row('강조색', sw),
      row('스펙트럼 막대', switchBtn(st.modern.spectrum, (v) => { st.modern.spectrum = v; saveTheme(); })));
  }
  return [cards, ...opts,
    row('한글 글꼴', seg([['plex', 'IBM Plex Sans KR'], ['nanum', '나눔스퀘어 네오']], st.font, (v) => { st.font = v; saveTheme(); })),
    row('움직임 줄이기', switchBtn(st.reduceMotion, (v) => { st.reduceMotion = v; saveTheme(); }), h('span', { style: { color: 'var(--fg-3)', fontSize: '12px' } }, '음반·테이프가 돌지 않습니다'))];
}

function playTab() {
  const st = S();
  return [
    row('부드럽게 멈추기', switchBtn(st.fadeOnPause, (v) => { st.fadeOnPause = v; store.save(); }), h('span', { style: { color: 'var(--fg-3)', fontSize: '12px' } }, '일시정지·재생 때 소리를 잠깐 줄였다 키웁니다')),
    row('켤 때 이어서 재생', switchBtn(st.resumeOnStart, (v) => { st.resumeOnStart = v; store.save(); }), h('span', { style: { color: 'var(--fg-3)', fontSize: '12px' } }, '끄면 지난 위치에 멈춘 채로 켜집니다')),
    row('이퀄라이저', h('button.btn', { onclick: () => { closeDialog(); setTimeout(() => $('#btn-eq').click(), 50); } }, '이퀄라이저 열기')),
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
    row('휴식 뒤 바로 집중', switchBtn(p.autoNext, (v) => { p.autoNext = v; store.save(); }), h('span', { style: { color: 'var(--fg-3)', fontSize: '12px' } }, '끄면 휴식이 끝난 뒤 시작을 눌러야 합니다')),
    row('알림음', switchBtn(p.chime, (v) => { p.chime = v; store.save(); }), vol,
      h('button.text-btn', { onclick: () => player.chime('up', p.chimeVolume) }, '들어 보기')),
    hint('타이머를 시작해도 음악은 저절로 켜지지 않습니다. 휴식 때 일시정지된 음악만 다음 집중 때 이어집니다. 타이머는 아래 막대의 시계 단추나 P 키로 시작합니다.'),
  ];
}

// ═════════ 공부(순공 시간) ═════════
/** 무대 위 순공 표시: 켜고 끄기 + 크기 */
function hudControls() {
  const c = S().study;
  const size = h('input', { type: 'range', min: 0.6, max: 3, step: 0.1, value: c.size || 1, style: { width: '140px', accentColor: 'var(--accent)' } });
  const v = h('span.num', { style: { fontSize: '12px', color: 'var(--fg-3)', minWidth: '36px' } }, `${Math.round((c.size || 1) * 100)}%`);
  size.addEventListener('input', () => { c.size = Number(size.value); v.textContent = `${Math.round(c.size * 100)}%`; store.save(); app.renderStudyHud(); });
  const sw = switchBtn(c.hud, (on) => { c.hud = on; store.save(); app.renderStudyHud(); });
  return { sw, size, v };
}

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
  const hud = hudControls();
  const sync = h('span', { style: { color: 'var(--fg-2)' } });
  const drawSync = () => {
    const sy = study.sy;
    const last = sy.last ? new Date(sy.last) : null;
    const when = last ? `${last.getMonth() + 1}/${last.getDate()} ${String(last.getHours()).padStart(2, '0')}:${String(last.getMinutes()).padStart(2, '0')}` : '아직 없음';
    sync.textContent = !study.remote ? '이 기기에만 적힘(비밀번호로 연 사이트에서만 서버에 저장)'
      : sy.state === 'busy' ? '맞추는 중…' : sy.state === 'err' ? `못 맞춤: ${sy.err} — 30초 뒤 다시` : `맞춤 · 마지막 ${when}`;
  };
  drawSync();
  const onSync = () => { if (!sync.isConnected) { study.removeEventListener('sync', onSync); return; } drawSync(); };
  study.on('sync', onSync);
  return [
    row('하루 목표', goal, '시간', h('span', { style: { color: 'var(--fg-3)', fontSize: '12px' } }, '비워 두면 목표 없이 적기만 합니다')),
    h('div.form-row', h('label', '과목'), h('div.ctl', { style: { display: 'block' } }, list,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '8px' } }, add, h('button.btn', { onclick: doAdd }, '더하기')))),
    row('무대에 보이기', hud.sw, hud.size, hud.v),
    row('서버', sync, study.remote ? h('button.text-btn', { onclick: () => study.syncNow() }, '지금 맞추기') : null),
    hint('집중 타이머의 집중 단계가 도는 동안(휴식·일시정지는 빼고)을 순공 시간으로 적습니다. 화면이 꺼지거나 다른 앱으로 가도 그대로 셉니다. 날짜는 새벽 5시에 바뀝니다.'),
    hint('기록·목표·과목은 서버에 두고 모든 기기가 하나로 씁니다. 무대 표시와 크기는 기기마다 따로 정합니다. 과목을 빼도 지난 기록의 과목 이름과 색은 남습니다.'),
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
    box.replaceChildren(
      row('보관함 폴더', h('div', { style: { width: '100%' } }, list, controls)),
      browserMode
        ? hint(`사이트 판은 고른 폴더를 이 브라우저가 직접 읽습니다. 음악 파일은 어디에도 올라가지 않고, 플레이리스트·설정은 이 브라우저에만 저장됩니다. ${backend.supported ? '다음에 열 때 브라우저가 폴더를 다시 읽어도 되는지 한 번 묻습니다.' : '이 브라우저는 폴더를 기억하지 못해 방문할 때마다 다시 골라야 합니다(Chrome·Edge 데스크톱은 기억합니다).'}`)
        : hint('하위 폴더까지 읽습니다. 이름이 _ 또는 . 으로 시작하는 폴더와, 곡별로 나눈 원본 믹스(_source.json에 적힌 파일)는 건너뜁니다.'),
      browserMode ? null : row('가져온 파일 위치', h('span', { style: { fontFamily: 'var(--font-num)', fontSize: '12px', wordBreak: 'break-all' } }, lib.importFolder || '')),
      browserMode ? null : hint('창에 끌어 놓거나 "파일 가져오기"로 넣은 파일은 이 폴더에 복사됩니다.'),
      row('지금 보관함', h('span', `${lib.tracks.length}곡`), h('button.btn', { 'data-icon': 'refresh', onclick: async () => { await app.rescan(); draw(); } }, h('span', '다시 읽기'))),
    );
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
    [['Q'], '재생 대기열'], [['A'], '배경 소리 섞기 창'], [['F'], '집중 화면'], [['P'], '집중 타이머 시작 / 일시정지'], [['T'], '테마 바꾸기'],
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

// ═════════ 타이머 팝오버 ═════════
export function renderTimerPop(pop) {
  const p = store.s.pomodoro;
  const big = h('div.pop-big', '');
  const phase = h('span', '');
  const toggle = h('button.btn.primary', '');
  const draw = () => {
    const rem = timers.remaining();
    big.textContent = fmtTime(rem / 1000);
    phase.textContent = p.phase === 'idle' ? '집중 준비' : `${PHASE_NAME[p.phase]}${p.running ? '' : ' (멈춤)'}`;
    toggle.textContent = p.running ? '일시정지' : p.phase === 'idle' ? '집중 시작' : '계속';
  };
  toggle.addEventListener('click', () => { timers.toggle(); store.s.ui.pomoVisible = true; app.renderPomo(); draw(); });
  const showSw = switchBtn(store.s.ui.pomoVisible, (v) => { store.s.ui.pomoVisible = v; store.save(); app.renderPomo(); });
  const sleepStatus = h('div.pop-note', '');
  const drawSleep = () => {
    const sl = timers.sleep;
    sleepStatus.textContent = sl.mode === 'time' ? `${fmtTime(timers.sleepRemaining() / 1000)} 뒤에 멈춥니다(마지막 8초는 서서히 작아짐)`
      : sl.mode === 'track' ? '지금 곡이 끝나면 멈춥니다' : '꺼져 있음';
  };
  const cur = timers.sleep.mode === 'time' ? `t${timers.sleep.minutes}` : timers.sleep.mode === 'track' ? 'track' : 'off';
  const sleepSeg = seg([['off', '끔'], ['t15', '15분'], ['t30', '30분'], ['t60', '60분'], ['t90', '90분'], ['track', '곡 끝']], cur, (v) => {
    if (v === 'off') timers.setSleep('off');
    else if (v === 'track') timers.setSleep('track');
    else timers.setSleep('time', Number(v.slice(1)));
    drawSleep();
  });
  pop.replaceChildren(
    h('div.pop-sec',
      h('div.pop-h', h('span', '집중 타이머'), phase),
      big,
      h('div.pop-row', toggle, h('button.btn', { onclick: () => { timers.skip(); draw(); } }, '건너뛰기'), h('button.btn', { onclick: () => { timers.reset(); draw(); } }, '처음으로')),
      h('div.pop-row', showSw, h('span', '무대에 타이머 보이기')),
      h('div.pop-note', `집중 ${S().pomodoro.focus}분 · 휴식 ${S().pomodoro.short}분 · 오늘 ${p.today || 0}번 끝냄`),
      h('div.pop-row', h('button.text-btn', { onclick: () => { app.openSettings('timer'); } }, '시간·휴식 방식 바꾸기'))),
    studySec(),
    h('div.pop-sec', h('div.pop-h', h('span', '수면 타이머')), sleepSeg, sleepStatus));
  draw();
  drawSleep();
  pop._tick = () => { draw(); drawSleep(); pop._study?.(); };
}

/** 타이머 창의 순공 칸: 오늘 합계·목표, 과목, 무대 표시, 공부 기록 열기 */
function studySec() {
  const pop = $('#pop-timer');
  const sum = h('span.num', '');
  const note = h('div.pop-note', '');
  const sel = h('select.select', { style: { flex: '1', minWidth: '0' } });
  const fill = () => {
    if (document.activeElement === sel) return;
    const cur = store.s.pomodoro.subject || '';
    const opts = [['', '과목 없음'], ...study.subjects().map((x) => [x.id, x.name])];
    if (cur && !opts.some((o) => o[0] === cur)) opts.push([cur, study.name(cur)]);
    sel.replaceChildren(...opts.map(([v, n]) => h('option', { value: v }, n)), h('option', { value: '__edit' }, '과목 편집…'));
    sel.value = cur;
  };
  sel.addEventListener('change', () => {
    if (sel.value === '__edit') { sel.value = store.s.pomodoro.subject || ''; app.openSettings('study'); return; }
    timers.setSubject(sel.value || null);
  });
  const draw = () => {
    const t = study.total(today()), g = study.goal * 60000;
    sum.textContent = hm(t, true);
    note.textContent = g ? `목표 ${hmText(g)} · ${Math.min(100, Math.round(t / g * 100))}%${t >= g ? ' 채움' : ''}` : '하루 목표 없음 — 적기만 합니다';
  };
  const hud = hudControls();
  fill(); draw();
  pop._study = () => { draw(); fill(); };
  return h('div.pop-sec',
    h('div.pop-h', h('span', '오늘 순공'), sum),
    note,
    h('div.pop-row', h('span', { style: { color: 'var(--fg-2)', fontSize: '12px', flex: 'none' } }, '과목'), sel),
    h('div.pop-row', hud.sw, h('span', '무대에 보이기'), hud.size),
    h('div.pop-row', h('button.text-btn', { onclick: () => { app.openStudy(); } }, '공부 기록 보기'),
      h('button.text-btn', { onclick: () => app.openSettings('study') }, '목표·과목 바꾸기')));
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

// ═════════ 배경 소리 ═════════
export function renderAmbientPop(pop) {
  const cfg = S().ambient;
  const tiles = (group) => {
    const grid = h('div.amb-grid');
    for (const snd of SOUNDS.filter((x) => x.group === group)) {
      const b = h('button', { class: 'amb-tile', type: 'button', 'data-icon': snd.icon, dataset: { id: snd.id } }, h('span', snd.name));
      b.addEventListener('click', () => {
        ambient.toggle(snd.id).catch((e) => toast(`소리를 불러오지 못했습니다: ${e.message}`));
      });
      grid.append(b);
    }
    return grid;
  };
  const mixBox = h('div');
  const masterIn = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: cfg.master });
  masterIn.addEventListener('input', () => ambient.setMaster(Number(masterIn.value)));
  const draw = () => {
    for (const b of pop.querySelectorAll('.amb-tile')) {
      const id = b.dataset.id;
      b.classList.toggle('on', ambient.isOn(id) || ambient.isLoading(id));
      b.classList.toggle('loading', ambient.isLoading(id));
      b.title = ambient.isLoading(id) ? '소리를 만드는 중…' : '';
    }
    const act = SOUNDS.filter((x) => ambient.isOn(x.id) || ambient.isLoading(x.id));
    mixBox.replaceChildren(...(act.length ? [h('div.amb-sub', '켠 소리 크기')] : []), ...act.map((snd) => {
      const r = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: ambient.vol(snd.id) });
      const v = h('span.v', `${Math.round(ambient.vol(snd.id) * 100)}`);
      r.addEventListener('input', () => { ambient.setVolume(snd.id, Number(r.value)); v.textContent = `${Math.round(r.value * 100)}`; });
      return h('div.amb-mix', h('span', snd.name), r, v);
    }));
  };
  pop.replaceChildren(
    h('div.pop-h', h('span', '배경 소리'), h('button.text-btn', { onclick: () => ambient.stopAll() }, '모두 끄기')),
    h('div.amb-sub', { style: { marginTop: 0 } }, '소음'), tiles('noise'),
    h('div.pop-row', { style: { marginTop: '8px' } }, switchBtn(S().scene.noiseColor, (v) => { S().scene.noiseColor = v; saveTheme(); }), h('span', '풍경 배경도 소음 색으로')),
    h('div.amb-sub', '자연의 소리'), tiles('nature'),
    mixBox,
    h('div.amb-mix', { style: { marginTop: '12px' } }, h('span', '전체 크기'), masterIn, h('span')),
    h('div.pop-note', h('button.text-btn', { type: 'button', onclick: () => openAmbientCredits() }, '녹음 출처')));
  draw();
  pop._tick = draw;
}

async function openAmbientCredits() {
  const list = h('div');
  openDialog({ title: '배경 소리 녹음 출처', body: list });
  try {
    const meta = await ambient.meta();
    for (const id of Object.keys(meta)) {
      const m = meta[id], src = m.source;
      list.append(h('div.credit',
        h('b', `${SOUND_NAME[id] || id}`), ' — ', h('a', { href: src.url, target: '_blank', rel: 'noopener' }, src.title),
        h('div', `녹음 ${src.author} · `, h('a', { href: src.license_url, target: '_blank', rel: 'noopener' }, src.license),
          m.edit ? ` · ${m.edit}` : '')));
    }
  } catch (e) { list.append(h('p', `출처를 읽지 못했습니다: ${e.message}`)); }
}

// ═════════ 풍경 고르기 ═════════
/** 풍경 고르기. ASMR·ASMR(통합)은 마지막으로 쓴 배경 소리 묶음을 다시 켠다(이미 켜져 있으면 그 풍경만).
 *  고른 쪽을 남겨 두어, 다음에 소리를 켜면 그 풍경으로 간다(asmrKind) */
function pickView(v) {
  const sc = S().scene;
  if (ASMR_VIEWS.has(v)) {
    if (!ASMR_VIEWS.has(sc.view)) sc.prevView = sc.view;
    sc.view = v;
    sc.asmrKind = v;
    if (!ambient.active().length && !ambient.loading.size) ambient.startLast().catch((e) => toast(`소리를 불러오지 못했습니다: ${e.message}`));
  } else sc.view = v;
  saveTheme();
}
function sceneSelect() {
  const sel = h('select.select');
  for (const [v, name] of VIEWS) sel.append(h('option', { value: v, selected: S().scene.view === v || null }, name));
  sel.addEventListener('change', () => pickView(sel.value));
  return sel;
}
/** 현재 날씨 위에 보이는 것: 시계·날짜·날씨·일출 일몰을 하나씩 켜고 끈다 */
function hudSwitches() {
  const hud = S().scene.hud;
  const box = h('div.hud-sw');
  for (const [k, name] of [['clock', '시계'], ['date', '날짜'], ['weather', '날씨'], ['sun', '일출·일몰']]) {
    box.append(h('label.hud-sw-item', switchBtn(hud[k] !== false, (v) => { hud[k] = v; saveTheme(); }), h('span', name)));
  }
  return box;
}
export function renderScenePop(pop) {
  const sc = S().scene;
  const grid = h('div.amb-grid');
  const extra = h('div');
  const drawExtra = () => {
    extra.replaceChildren(...(sc.view === 'live' ? [h('div.amb-sub', '표시'), hudSwitches()]
      : ASMR_VIEWS.has(sc.view) ? [h('div.pop-row', { style: { marginTop: '10px' } }, switchBtn(sc.noiseColor, (v) => { sc.noiseColor = v; saveTheme(); }), h('span', sc.view === 'mix' ? '소음은 그 색 안개로' : '소음은 그 색으로'))]
        : []));
  };
  for (const [v, name, sub] of VIEWS) {
    const b = h('button', { class: `amb-tile scene-tile${sc.view === v ? ' on' : ''}`, type: 'button' }, h('b', name), h('span', sub));
    b.addEventListener('click', () => {
      pickView(v);
      for (const x of grid.children) x.classList.toggle('on', x === b);
      drawExtra();
    });
    grid.append(b);
  }
  drawExtra();
  pop.replaceChildren(h('div.pop-h', h('span', '풍경')), grid, extra);
}

export function bindPopovers() {
  $('#btn-ambient').addEventListener('click', (e) => togglePopover($('#pop-ambient'), e.currentTarget, renderAmbientPop));
  $('#btn-scene').addEventListener('click', (e) => togglePopover($('#pop-scene'), e.currentTarget, renderScenePop));
  ambient.on('change', () => { const p = popoverOpen(); if (p && p.id === 'pop-ambient') { p._tick(); hydrateIcons(p); } });
  $('#btn-timer').addEventListener('click', (e) => togglePopover($('#pop-timer'), e.currentTarget, renderTimerPop));
  $('#btn-eq').addEventListener('click', (e) => togglePopover($('#pop-eq'), e.currentTarget, renderEqPop));
  const tick = () => { const p = popoverOpen(); if (p?._tick) p._tick(); };
  timers.on('tick', tick);
  timers.on('change', tick);
  timers.on('sleep-tick', tick);
  timers.on('sleep', tick);
  study.on('change', tick);
  addEventListener('resize', () => { const p = popoverOpen(); if (p) placePop(p, p._anchor); });
}

export { icon };
