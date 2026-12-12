// 시작점: 불러오기, 테마, 아래 재생 막대, 무대 그림 루프, 단축키, 파일 가져오기
import { $, h, fmtTime, clamp, drag, surname, IS_IOS, kv } from './util.js';
import { backend, detectBackend } from './backend.js';
import { locked, tryRemembered, unlock, onArt, studyStore } from './private.js';
import { hydrateIcons, setIcon } from './icons.js';
import { store } from './store.js';
import { player } from './player.js';
import { timers, PHASE_NAME } from './timer.js';
import { THEMES } from './stages.js';
import { ambient } from './ambient.js';
import { normView, ASMR_VIEWS } from './scenes.js';
import { app, toast, openDialog, closeMenu, menuKey, menuOpen, closePopover, popoverOpen } from './ui.js';
import * as list from './list.js';
import * as dlg from './dialogs.js';
import { study, today, hm } from './study.js';
import * as studyView from './study-view.js';

// 배포 판 번호: Pages 배포 때 .github/workflows/pages.yml이 커밋 번호로 바꾸고 version.txt를 만든다(로컬은 'dev')
const BUILD = 'dev';
let stage = null;
let stageKind = '';
let seekDrag = null;

// ═════════ 테마 ═════════
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const st = store.s.settings;
  const root = document.documentElement;
  root.dataset.theme = st.theme;
  root.dataset.font = st.font;
  root.dataset.vfd = st.cassette.display;
  root.dataset.mode = st.modern.mode === 'system' ? (darkMQ.matches ? 'dark' : 'light') : st.modern.mode;
  root.style.setProperty('--user-accent', st.modern.accent);
  const n = parseInt(st.modern.accent.slice(1), 16);
  const L = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  root.style.setProperty('--accent-fg', st.theme === 'modern' ? (L > 0.6 ? '#111' : '#fff') : '');
  if (st.theme !== 'modern') root.style.removeProperty('--accent-fg');
  document.body.classList.toggle('reduce-motion', !!st.reduceMotion);
  // 설치한 앱(웹 앱)의 제목 표시줄 색을 지금 테마의 왼쪽 막대 색에 맞춘다
  const tc = getComputedStyle(root).getPropertyValue('--bg-2').trim();
  if (tc) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tc);
  if (stageKind !== st.theme) {
    stage?.destroy();
    stageKind = st.theme;
    stage = (THEMES[st.theme] || THEMES.turntable).make($('#stage-visual'), {
      onToggle: () => player.toggle(),
      onSeekFrac: (f, startPlaying) => {
        if (!player.cur) return;
        player.seek(f * player.duration);
        if (startPlaying && !player.playing) player.play();
      },
      onVolume: (v) => player.setVolume(v),
      volume: () => store.s.volume,
      duration: () => player.duration,
    });
  }
  $('#stage-visual').style.aspectRatio = { turntable: '1100 / 760', cassette: '1000 / 760', modern: '600 / 700' }[st.theme] || '';
  $('#stage').classList.toggle('scene-mode', st.theme === 'scene');
  $('#btn-scene').hidden = st.theme !== 'scene';
  stage.setOptions(st[st.theme] || {});
  stage.setTrack(player.track());
  updateThemeName();
}
darkMQ.addEventListener('change', () => { if (store.s.settings.modern.mode === 'system') applyTheme(); });

/** 테마·풍경 이름은 바뀔 때만 3초쯤 보였다가 사라진다 */
let themeNameTimer = 0;
function updateThemeName() {
  const th = store.s.settings.theme;
  const name = th === 'scene' ? (stage?.sceneName?.(ambientInfo) || '')
    : { turntable: 'Turntable', cassette: 'Cassette Deck', modern: 'Modern' }[th] || '';
  const el = $('#stage-theme-name');
  if (el.dataset.name === name) return;
  el.dataset.name = name;
  el.textContent = name;
  clearTimeout(themeNameTimer);
  el.classList.toggle('show', !!name);
  if (name) themeNameTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/** ASMR(ASMR·ASMR(통합))이 아닌 풍경 중 마지막으로 고른 것 */
const plainView = (sc) => (ASMR_VIEWS.has(normView(sc.prevView)) ? 'live' : normView(sc.prevView));
/** 소리를 켜면 갈 ASMR 풍경: 마지막으로 고른 쪽(ASMR 또는 ASMR(통합)) */
const asmrView = (sc) => (ASMR_VIEWS.has(sc.asmrKind) ? sc.asmrKind : 'asmr');

/** 배경 소리를 (아무것도 없다가) 켜면 풍경을 ASMR로, 다 끄면 원래 풍경·테마로(설정에서 끌 수 있음).
 *  소리를 켠 채 다른 풍경을 고르면 그 풍경을 그대로 둔다. */
let ambientWasOn = false;
function onAmbientChange() {
  const st = store.s.settings, ui = store.s.ui, sc = st.scene;
  const on = ambient.active().length + ambient.loading.size > 0;
  const was = ambientWasOn;
  ambientWasOn = on;
  $('#btn-ambient').classList.toggle('on', on);
  if (on && !was && st.ambient.autoScene) {
    if (!ASMR_VIEWS.has(sc.view)) { sc.prevView = sc.view; sc.view = asmrView(sc); }
    if (st.theme !== 'scene') { ui.themeBeforeScene = st.theme; st.theme = 'scene'; }
    store.save();
    applyTheme();
  } else if (!on && was) {
    let changed = false;
    if (ASMR_VIEWS.has(sc.view)) { sc.view = plainView(sc); changed = true; }
    if (ui.themeBeforeScene && st.theme === 'scene') { st.theme = ui.themeBeforeScene; ui.themeBeforeScene = null; changed = true; }
    if (changed) { store.save(); applyTheme(); }
  }
  updateThemeName();
}

function cycleTheme() {
  const keys = Object.keys(THEMES);
  const st = store.s.settings;
  st.theme = keys[(keys.indexOf(st.theme) + 1) % keys.length];
  store.s.ui.themeBeforeScene = null;
  store.save();
  applyTheme();
  toast(`테마: ${THEMES[st.theme].name}`);
}

// ═════════ 지금 곡 표시 ═════════
function renderNow() {
  const t = player.track();
  $('#np-composer').textContent = t ? (t.composer || t.artist || '') : '';
  $('#np-title').textContent = t ? t.title : '재생할 곡을 고르세요';
  const pb = store.s.playback;
  const meta = [];
  if (t?.source !== 'builtin' && t?.album) meta.push(t.album);
  $('#np-meta').textContent = meta.join('  ·  ');
  $('#bar-title').textContent = t ? t.title : '—';
  $('#bar-sub').textContent = t ? (t.composer || t.artist || '') : '';
  const fav = $('#btn-fav');
  fav.classList.toggle('on', !!t && store.isFav(t.id));
  setIcon(fav, t && store.isFav(t.id) ? 'heart-fill' : 'heart');
  fav.disabled = !t;
  document.title = t ? `${player.playing ? '▶ ' : ''}${surname(t.composer)} – ${t.title}` : 'Study Player';
  stage?.setTrack(t);
  list.markPlaying();
  pb.current = player.cur;
}

function renderPlayState() {
  setIcon($('#btn-play'), player.playing ? 'pause' : 'play');
  $('#btn-play').title = player.playing ? '일시정지 (Space)' : '재생 (Space)';
  const t = player.track();
  document.title = t ? `${player.playing ? '▶ ' : ''}${surname(t.composer)} – ${t.title}` : 'Study Player';
  list.markPlaying();
}

function renderModes() {
  $('#btn-shuffle').classList.toggle('on', store.s.shuffle);
  const rp = $('#btn-repeat');
  rp.classList.toggle('on', store.s.repeat !== 'off');
  rp.querySelector('.one')?.remove();
  if (store.s.repeat === 'one') rp.append(h('span.one', '1'));
  rp.title = { off: '반복 끔 (R)', all: '전체 반복 (R)', one: '한 곡 반복 (R)' }[store.s.repeat];
}

function renderVolume() {
  const v = store.s.muted ? 0 : store.s.volume;
  $('#vol-fill').style.width = `${v * 100}%`;
  $('#vol-thumb').style.left = `${v * 100}%`;
  setIcon($('#btn-mute'), store.s.muted || v === 0 ? 'mute' : v < 0.45 ? 'volume-low' : 'volume');
  $('#vol').title = `소리 ${Math.round(store.s.volume * 100)}%`;
}

function renderTime() {
  const d = player.duration;
  const t = seekDrag != null ? seekDrag * d : player.time;
  const f = d ? clamp(t / d, 0, 1) : 0;
  $('#seek-fill').style.width = `${f * 100}%`;
  $('#seek-thumb').style.left = `${f * 100}%`;
  $('#t-cur').textContent = fmtTime(t);
  $('#t-dur').textContent = fmtTime(d);
}

// ═════════ 집중 타이머(무대 아래) ═════════
function renderPomo() {
  const box = $('#pomo');
  const p = store.s.pomodoro;
  const vis = store.s.ui.pomoVisible || p.phase !== 'idle';
  box.hidden = !vis;
  $('#btn-timer').classList.toggle('on', p.phase !== 'idle' || timers.sleep.mode !== 'off');
  if (!vis) return;
  $('#pomo-phase').textContent = p.phase === 'idle' ? '집중 준비' : `${PHASE_NAME[p.phase]}${p.running ? '' : ' · 멈춤'}`;
  $('#pomo-time').textContent = fmtTime(timers.remaining() / 1000);
  $('#pomo-fill').style.width = `${timers.progress() * 100}%`;
  $('#pomo-toggle').textContent = p.running ? '일시정지' : p.phase === 'idle' ? '집중 시작' : '계속';
  const every = Math.max(2, Number(store.s.settings.pomodoro.every) || 4);
  const inCycle = p.done % every;
  const dots = $('#pomo-dots');
  dots.replaceChildren(...Array.from({ length: every }, (_, i) => h('i', { class: i < inCycle || (inCycle === 0 && p.done > 0 && p.phase === 'long') ? 'on' : null })));
  dots.title = `오늘 ${p.today || 0}번 집중`;
}

// ═════════ 순공 시간(study.js): 무대 위 표시·타이머 상자의 과목 ═════════
let hudKey = '';
function renderStudyHud() {
  const cfg = store.s.settings.study;
  const box = $('#study-hud');
  box.hidden = !cfg.hud;
  if (!cfg.hud) return;
  const t = study.total(today());
  const live = study.live?.();
  const goal = study.goal * 60000;
  const key = `${hm(t, true)}|${live ? live.sub || '-' : ''}|${goal}|${cfg.size}|${study.rev}`;
  if (key === hudKey) return;
  hudKey = key;
  box.style.setProperty('--sh', String(Math.min(3, Math.max(0.6, Number(cfg.size) || 1))));
  box.classList.toggle('live', !!live);
  $('#sh-time').textContent = hm(t, true);
  $('#sh-sub').textContent = live ? (live.sub ? study.name(live.sub) : '집중 중') : '';
  $('#sh-goal').hidden = !goal;
  if (goal) {
    $('#sh-fill').style.width = `${Math.min(1, t / goal) * 100}%`;
    $('#sh-gt').textContent = t >= goal ? `목표 ${hm(goal)} 채움` : `목표 ${hm(goal)}`;
  }
}
app.renderStudyHud = () => { hudKey = ''; renderStudyHud(); };

/** 집중 타이머 상자의 과목 고르기(과목이 없으면 숨김 — 과목 없이도 쓴다) */
function fillPomoSub() {
  const sel = $('#pomo-sub');
  if (document.activeElement === sel) return;
  const cur = store.s.pomodoro.subject || '';
  const opts = [['', '과목 없음'], ...study.subjects().map((x) => [x.id, x.name])];
  if (cur && !opts.some((o) => o[0] === cur)) opts.push([cur, study.name(cur)]);
  sel.replaceChildren(...opts.map(([v, n]) => h('option', { value: v }, n)), h('option', { value: '__edit' }, '과목 편집…'));
  sel.value = cur;
  sel.hidden = !study.subjects().length && !cur;
}

// 내 곡 표지는 암호문을 풀어야 보인다 → 풀리면 지금 곡이면 다시 그린다
onArt((file) => {
  list.artReady(file);
  const t = player.track();
  if (t?.art === file) { stage?.setTrack(t); player.updateMeta(t); }
});

// ═════════ 보관함이 바뀐 뒤 ═════════
app.afterLibrary = () => {
  if (backend.mode === 'browser') {
    store.seedIfEmpty();
    if (!player.cur && store.tracks.has(store.s.playback.current)) player.restore();
  }
  list.renderSide();
  list.renderList();
  renderNow();
};
app.openFolder = async () => {
  try {
    const res = await backend.pickFolder();
    if (res) { store.setLibrary(res); app.afterLibrary(); toast(`보관함: ${res.tracks.length}곡`); }
  } catch (e) { toast(e.message); }
};
app.grantAccess = async () => {
  const res = await backend.grant();
  store.setLibrary(res);
  app.afterLibrary();
};
/** 사이트 판에서 보관함이 비었을 때 보여 줄 안내 */
app.browserEmpty = () => {
  const lib = store.lib;
  const out = [];
  if ((lib.pending || []).length) {
    out.push(h('p', h('b', lib.pending.join(', ')), ' 폴더를 다시 읽으려면 허락이 필요합니다.'),
      h('p', h('button.btn.primary', { onclick: app.grantAccess }, '폴더 다시 열기')));
    return out;
  }
  out.push(h('p', h('b', '음악 폴더를 열어 주세요.')),
    h('p', '고른 폴더의 mp3를 이 브라우저가 직접 읽어 재생합니다. 음악 파일은 어디에도 올라가지 않습니다.'),
    h('p', { style: { display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' } },
      backend.supported ? h('button.btn.primary', { onclick: app.openFolder }, '음악 폴더 열기') : null,
      h('button.btn', { onclick: () => $('#dir-input').click() }, backend.supported ? '이번 방문에만 열기' : '음악 폴더 고르기')),
    h('p', { style: { fontSize: '12px', color: 'var(--fg-3)' } },
      backend.supported ? '폴더를 기억해 두었다가 다음에는 한 번만 허락하면 됩니다(Chrome·Edge).' : '이 브라우저는 폴더를 기억하지 못해 방문할 때마다 다시 골라야 합니다. Chrome·Edge 데스크톱을 쓰면 기억합니다.'));
  return out;
};
app.afterFavChange = () => { list.renderSide(); store.s.view.type === 'fav' ? list.renderList() : list.refreshFavs(); renderNow(); };
app.afterPlaylistChange = () => { list.renderSide(); list.renderList(); list.renderQueue(); };
app.afterTrackEdit = (t) => { list.renderSide(); list.renderList(); if (t.id === player.cur) { renderNow(); player.updateMeta(t); } };
app.rescan = async () => {
  const res = await backend.rescan();
  store.setLibrary(res);
  app.afterLibrary();
  toast(`보관함을 다시 읽었습니다: ${res.tracks.length}곡`);
};
app.openSettings = dlg.openSettings;
app.openPicker = dlg.openPicker;
app.openTrackEditor = dlg.openTrackEditor;
app.applyTheme = applyTheme;
app.renderPomo = renderPomo;
/** 공부 기록(오늘)을 연다 — 집중 화면이면 빠져나와 목록 자리를 보인다 */
app.openStudy = () => {
  if (store.s.ui.focus) toggleFocus(false);
  studyView.showToday();
  list.setView('study');
};
app.closeSideOverlay = () => document.getElementById('app').classList.remove('side-open');

// ═════════ 파일 가져오기 ═════════
async function importFiles(files) {
  const audio = [...files].filter((f) => /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|webm)$/i.test(f.name));
  const m3u = [...files].filter((f) => /\.m3u8?$/i.test(f.name));
  for (const f of m3u) await list.importM3U(f);
  if (!audio.length) { if (!m3u.length) toast('음악 파일(mp3·m4a·flac·ogg·wav)만 넣을 수 있습니다'); return; }
  toast(`${audio.length}곡 가져오는 중…`);
  const added = [];
  if (backend.mode === 'browser') {
    const res = await backend.addSessionFiles(audio);
    store.setLibrary(res);
    for (const f of audio) { const t = res.tracks.find((x) => x.path.endsWith(`/${f.webkitRelativePath || f.name}`)); if (t) added.push(t.id); }
  } else {
    for (const f of audio) {
      try {
        const t = await backend.importFile(f);
        store.upsertTrack(t);
        added.push(t.id);
      } catch (e) { toast(`${f.name}: ${e.message}`); }
    }
  }
  const v = store.s.view;
  if (v.type === 'playlist' && added.length) store.addToPlaylist(v.id, added);
  app.afterLibrary();
  if (added.length) {
    const note = backend.mode === 'browser' ? ' — 이번 방문에만 쓰입니다. 계속 쓰려면 음악 폴더에 넣고 폴더를 여세요' : '';
    toast(`${added.length}곡을 보관함에 넣었습니다${v.type === 'playlist' ? ' (이 플레이리스트에도 추가)' : ''}${note}`);
  }
}

function bindDrop() {
  const ov = $('#drop');
  let depth = 0;
  const isFiles = (e) => e.dataTransfer?.types.includes('Files');
  addEventListener('dragenter', (e) => { if (!isFiles(e)) return; depth++; ov.hidden = false; });
  addEventListener('dragleave', (e) => { if (!isFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) ov.hidden = true; });
  addEventListener('dragover', (e) => { if (isFiles(e)) e.preventDefault(); });
  addEventListener('drop', (e) => {
    if (!isFiles(e)) return;
    e.preventDefault();
    depth = 0;
    ov.hidden = true;
    importFiles(e.dataTransfer.files);
  });
  $('#file-input').addEventListener('change', (e) => { importFiles(e.target.files); e.target.value = ''; });
  $('#dir-input').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const res = await backend.addSessionFiles(files);
    store.setLibrary(res);
    app.afterLibrary();
    toast(`보관함: ${res.tracks.length}곡 (이번 방문에만)`);
  });
  $('#m3u-input').addEventListener('change', (e) => { if (e.target.files[0]) list.importM3U(e.target.files[0]); e.target.value = ''; });
}

// ═════════ 아래 막대 ═════════
function bindBar() {
  $('#btn-play').addEventListener('click', () => player.toggle());
  $('#btn-prev').addEventListener('click', () => player.prev());
  $('#btn-next').addEventListener('click', () => player.next());
  $('#btn-shuffle').addEventListener('click', () => player.setShuffle(!store.s.shuffle));
  $('#btn-repeat').addEventListener('click', () => player.cycleRepeat());
  $('#btn-mute').addEventListener('click', () => player.toggleMute());
  $('#btn-queue').addEventListener('click', () => list.toggleQueue());
  $('#queue-close').addEventListener('click', () => list.toggleQueue(false));
  $('#btn-fav').addEventListener('click', () => {
    if (!player.cur) return;
    const on = store.toggleFav(player.cur);
    app.afterFavChange();
    toast(on ? '즐겨찾기에 넣었습니다' : '즐겨찾기에서 뺐습니다');
  });
  $('#bar-title').addEventListener('click', revealCurrent);

  const seek = $('#seek'), tip = $('#seek-tip');
  const frac = (e) => { const r = seek.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const showTip = (f) => { tip.hidden = false; tip.style.left = `${f * 100}%`; tip.textContent = fmtTime(f * player.duration); };
  drag(seek, {
    start: (e) => { if (!player.cur) return false; seek.classList.add('drag'); seekDrag = frac(e); showTip(seekDrag); renderTime(); },
    move: (e) => { seekDrag = frac(e); showTip(seekDrag); renderTime(); },
    end: () => { seek.classList.remove('drag'); if (seekDrag != null) player.seek(seekDrag * player.duration); seekDrag = null; tip.hidden = true; },
  });
  seek.addEventListener('pointermove', (e) => { if (seekDrag == null && player.cur) showTip(frac(e)); });
  seek.addEventListener('pointerleave', () => { if (seekDrag == null) tip.hidden = true; });

  const vol = $('#vol');
  const vf = (e) => { const r = vol.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  drag(vol, { start: (e) => { vol.classList.add('drag'); player.setVolume(vf(e)); }, move: (e) => player.setVolume(vf(e)), end: () => vol.classList.remove('drag') });
  const wheelVol = (e) => { e.preventDefault(); player.setVolume(store.s.volume - Math.sign(e.deltaY) * 0.05); };
  vol.addEventListener('wheel', wheelVol, { passive: false });
  $('#btn-mute').addEventListener('wheel', wheelVol, { passive: false });

  // 무대 단추
  $('#btn-focus').addEventListener('click', () => toggleFocus());
  $('#btn-theme').addEventListener('click', () => dlg.openSettings('theme'));
  const sideToggle = () => document.getElementById('app').classList.toggle('side-open');
  $('#btn-side').addEventListener('click', sideToggle);
  $('#btn-side2').addEventListener('click', sideToggle);
  $('#btn-settings').addEventListener('click', () => dlg.openSettings());
  $('#btn-import').addEventListener('click', () => {
    if (backend.mode !== 'browser') $('#file-input').click();
    else if (backend.supported) app.openFolder();
    else $('#dir-input').click();
  });
  $('#pomo-toggle').addEventListener('click', () => timers.toggle());
  $('#pomo-skip').addEventListener('click', () => timers.skip());
  $('#pomo-reset').addEventListener('click', () => timers.reset());
  $('#pomo-sub').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === '__edit') { e.target.value = store.s.pomodoro.subject || ''; e.target.blur(); dlg.openSettings('study'); return; }
    timers.setSubject(v || null);
    e.target.blur();
  });
  $('#pomo-close').addEventListener('click', () => { timers.reset(); store.s.ui.pomoVisible = false; store.save(); renderPomo(); });
  document.addEventListener('click', (e) => {
    const a = document.getElementById('app');
    if (a.classList.contains('side-open') && !$('#side').contains(e.target) && !e.target.closest('#btn-side, #btn-side2')) a.classList.remove('side-open');
  });
}

function revealCurrent() {
  if (!player.cur) return;
  const ctx = store.s.playback.ctx;
  const v = store.s.view;
  if (ctx && (ctx.type !== v.type || (ctx.id ?? null) !== (v.id ?? null))) list.setView(ctx.type, ctx.id);
  requestAnimationFrame(() => document.querySelector(`#rows .row[data-id="${player.cur}"]`)?.scrollIntoView({ block: 'center' }));
}

function toggleFocus(force) {
  const a = document.getElementById('app');
  const on = force === undefined ? !a.classList.contains('focus') : force;
  a.classList.toggle('focus', on);
  store.s.ui.focus = on;
  setIcon($('#btn-focus'), on ? 'collapse' : 'expand');
  $('#btn-focus').title = on ? '집중 화면 끝내기 (F / Esc)' : '집중 화면 (F)';
  store.save();
}

// ═════════ 단축키 ═════════
function bindKeys() {
  addEventListener('keydown', (e) => {
    if (menuKey(e)) return;
    const tag = e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
    if ($('#dialog').open) return;
    if (e.key === 'Escape') {
      if (popoverOpen()) { closePopover(); return; }
      if (!$('#queue').hidden) { list.toggleQueue(false); return; }
      if (document.getElementById('app').classList.contains('focus')) { toggleFocus(false); return; }
      return;
    }
    if (typing) return;
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === ' ' || k === 'mediaplaypause') {
      e.preventDefault();
      if (tag === 'BUTTON') e.target.blur(); // 단추가 눌린 채로 한 번 더 눌리지 않게
      player.toggle();
      return;
    }
    if (ctrl && e.key === 'ArrowRight') { e.preventDefault(); player.next(); return; }
    if (ctrl && e.key === 'ArrowLeft') { e.preventDefault(); player.prev(); return; }
    if (ctrl && e.key === 'ArrowUp') { e.preventDefault(); player.setVolume(store.s.volume + 0.05); return; }
    if (ctrl && e.key === 'ArrowDown') { e.preventDefault(); player.setVolume(store.s.volume - 0.05); return; }
    if (ctrl && k === 'f') { e.preventDefault(); focusSearch(); return; }
    if (ctrl || e.altKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); player.seekBy(e.shiftKey ? 30 : 5); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); player.seekBy(e.shiftKey ? -30 : -5); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target !== $('#rows')) { $('#rows').focus(); return; }
    switch (k) {
      case 'm': player.toggleMute(); break;
      case 's': player.setShuffle(!store.s.shuffle); toast(store.s.shuffle ? '셔플 켬' : '셔플 끔'); break;
      case 'r': player.cycleRepeat(); toast({ off: '반복 끔', all: '전체 반복', one: '한 곡 반복' }[store.s.repeat]); break;
      case 'l': $('#btn-fav').click(); break;
      case 'q': list.toggleQueue(); break;
      case 'f': toggleFocus(); break;
      case 'p': timers.toggle(); store.s.ui.pomoVisible = true; renderPomo(); toast(store.s.pomodoro.running ? `${PHASE_NAME[store.s.pomodoro.phase]} 시작` : '타이머 멈춤'); break;
      case 't': cycleTheme(); break;
      case 'a': $('#btn-ambient').click(); break;
      case '/': e.preventDefault(); focusSearch(); break;
      default: return;
    }
  });
}

function focusSearch() {
  toggleFocus(false);
  const s = $('#search');
  s.focus();
  s.select();
}

// ═════════ 그림 루프 ═════════
const ambientInfo = {
  get primary() { return ambient.primary(); },
  active: () => ambient.active(),
  isOn: (id) => ambient.isOn(id),
  level: (id) => ambient.level(id),
  timeline: (id) => ambient.timeline(id),
};
let last = performance.now();
let lastPomo = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!document.hidden) {
    const d = player.duration;
    stage?.frame(dt, {
      playing: player.playing,
      progress: d ? player.time / d : 0,
      time: player.time,
      duration: d,
      levels: player.levels(stageKind === 'cassette'),
      spectrum: stageKind === 'modern' ? player.spectrum() : null,
      volume: store.s.muted ? 0 : store.s.volume,
      reduceMotion: store.s.settings.reduceMotion,
      ambient: stageKind === 'scene' ? ambientInfo : null,
    });
    renderTime();
    if (now - lastPomo > 250) { lastPomo = now; if (!$('#pomo').hidden) renderPomo(); renderStudyHud(); list.renderStudyCount(); }
  }
  requestAnimationFrame(loop);
}

/** 저장소(localStorage)가 막힌 브라우저 — 대개 Safari의 "모든 쿠키 차단" */
function storageHelp() {
  const p = (t) => h('p.form-hint', t);
  openDialog({ title: '저장이 막혀 있습니다', body: h('div.dlg-body',
    p('이 브라우저가 사이트의 저장 공간을 막고 있어, 플레이리스트·즐겨찾기·설정·재생 위치가 이번 방문 동안만 남고 앱을 닫으면 사라집니다. 음악과 배경 소리는 그대로 됩니다.'),
    p('iPhone·iPad: 설정 → 앱 → Safari → 고급 → "모든 쿠키 차단"을 끄십시오(iOS 17 이하는 설정 → Safari → 고급, 더 예전은 설정 → Safari의 "개인 정보 보호 및 보안"). 끈 뒤 홈 화면 앱을 완전히 닫았다가 다시 여십시오.'),
    p('스크린 타임의 콘텐츠 제한이나 학교·회사 관리 기기의 설정이 막고 있을 때도 같습니다.')) });
}

/** 비밀번호 화면(맞으면 내 곡 목록이 풀리고 끝난다) */
function lockScreen() {
  return new Promise((done) => {
    const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '비밀번호', required: true });
    const rem = h('input', { type: 'checkbox', checked: true });
    const btn = h('button.lock-btn', { type: 'submit' }, '열기');
    const err = h('p.lock-err', '');
    const form = h('form.lock-box',
      h('img', { src: 'icons/logo.svg', alt: '', width: 44, height: 44 }),
      h('div.lock-name', h('b', 'STUDY'), ' PLAYER'),
      pw, h('label.lock-rem', rem, ' 이 기기에서 기억하기'), btn, err);
    const wrap = h('div.lock', form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true; err.textContent = '';
      try { await unlock(pw.value, rem.checked); wrap.remove(); done(); }
      catch { err.textContent = '비밀번호가 맞지 않습니다.'; btn.disabled = false; pw.select(); }
    });
    document.body.append(wrap);
    pw.focus();
  });
}

// ═════════ 시작 ═════════
async function main() {
  hydrateIcons();
  await Promise.all(['500 13px "SP Latin"', '700 30px "SP Cond"', '400 20px "SP Mono"', '700 20px "SP Latin"', '400 13px "SP Plex KR"']
    .map((f) => document.fonts.load(f, 'Aa가').catch(() => null)));
  await detectBackend();
  document.documentElement.dataset.backend = backend.mode;
  document.documentElement.dataset.ios = IS_IOS ? '1' : '';
  if (backend.mode === 'browser') $('#btn-import span').textContent = '음악 폴더 열기';
  if (await locked() && !(await tryRemembered())) await lockScreen();
  try {
    await store.load();
    // 예전 풍경 값(자동·크리스마스)을 지금 목록으로. 다시 열면 배경 소리는 꺼져 있으니 ASMR이었으면 그 전 풍경으로
    const sc = store.s.settings.scene;
    sc.view = normView(sc.view);
    if (ASMR_VIEWS.has(sc.view)) sc.view = plainView(sc);
  } catch (e) {
    const what = backend.mode === 'server' ? '서버에 연결하지 못했습니다' : '시작하지 못했습니다';
    document.body.replaceChildren(h('div', { style: { padding: '40px', fontSize: '15px' } }, `${what}: ${e.message}`));
    return;
  }
  applyTheme();
  ambient.prepare();
  // 순공 기록을 모든 기기와 맞출 서버 계정(비밀번호로 연 뒤에만 풀림 — 없으면 이 기기에만 적힘)
  studyStore().then((c) => { if (c) study.setRemote(c); });
  list.bindList();
  studyView.bindStudyView();
  bindBar();
  bindKeys();
  bindDrop();
  dlg.bindPopovers();

  player.on('track', () => { renderNow(); list.renderQueue(); });
  player.on('state', renderPlayState);
  player.on('modes', () => { renderModes(); list.renderQueue(); });
  player.on('volume', renderVolume);
  player.on('queue', () => list.renderQueue());
  player.on('error', (t) => toast(t ? `재생할 수 없습니다: ${t.title}` : '파일을 찾을 수 없습니다'));
  player.on('needs-gesture', () => {
    toast('화면을 한 번 누르면 소리가 납니다');
    addEventListener('pointerdown', (e) => { player.ctx?.resume(); if (!player.playing && !e.target.closest?.('#btn-play')) player.play(); }, { once: true }); // 재생 단추는 단추가 맡는다(여기서 틀면 곧이어 단추가 끈다)
  });
  player.on('ended-all', () => toast('목록 끝까지 재생했습니다'));
  timers.on('change', renderPomo);
  timers.on('change', fillPomoSub);
  study.on('change', () => {
    hudKey = '';
    renderStudyHud();
    list.renderStudyCount();
    fillPomoSub();
    if (store.s.view.type === 'study') studyView.render();
  });
  study.on('sync', () => studyView.renderMeta());
  ambient.on('change', onAmbientChange);
  timers.on('phase', () => {
    const p = store.s.pomodoro;
    renderPomo();
    toast(p.phase === 'focus' ? (p.running ? '휴식 끝 — 다시 집중' : '휴식 끝. 준비되면 시작을 누르세요') : `집중 끝 — ${PHASE_NAME[p.phase]} ${store.s.settings.pomodoro[p.phase === 'long' ? 'long' : 'short']}분`);
  });
  timers.on('sleep', renderPomo);
  timers.on('sleep-done', () => toast('수면 타이머: 재생을 멈췄습니다'));
  store.on('change', ({ what }) => { if (what === 'recent' && store.s.view.type === 'recent') list.renderList(); });

  list.renderSide();
  list.renderList();
  renderModes();
  renderVolume();
  player.restore();
  timers.restore();
  renderNow();
  renderPlayState();
  renderPomo();
  fillPomoSub();
  renderStudyHud();
  if (store.s.ui.focus) toggleFocus(true);
  requestAnimationFrame(loop);

  // 서버에 살아 있음을 알림(창을 닫으면 서버가 스스로 끝남)
  const beat = () => backend.heartbeat();
  beat();
  setInterval(beat, 10000);
  addEventListener('beforeunload', () => { player.savePos(); store.save.flush?.(); backend.saveStateNow(store.s); });
  addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea, .row, .nav-item')) e.preventDefault(); });
  if (backend.mode === 'browser') store.seedIfEmpty();
  if (store.firstRun && store.lib.tracks.length && kv.ok) toast('처음 켰습니다. 곡을 두 번 누르면 재생됩니다');
  if (backend.mode === 'browser' && !kv.ok) toast('이 기기에서는 플레이리스트·설정이 저장되지 않습니다', { label: '까닭', run: storageHelp });
  window.__sp = { store, player, timers, ambient, study, applyTheme, get stage() { return stage; } };
  watchVersion();
}

/** 홈 화면 앱(iPad 등)은 며칠씩 다시 읽지 않고 옛 코드로 돈다 — 그러면 새 곡 목록과 어긋난다(옛 코드는 새 저장소 곡을 못 찾음).
 *  화면으로 돌아올 때·30분마다 version.txt를 보고, 새 판이 있고 재생 중이 아니면 새 주소(?v=)로 다시 연다(캐시된 index.html을 피해서).
 *  배경 소리가 나거나 집중 타이머가 도는 동안도 다시 열지 않는다(다시 열면 iOS는 누르기 전까지 소리를 못 낸다 — 2026-12-12) */
function watchVersion() {
  if (BUILD === 'dev') return;
  const check = async () => {
    if (document.hidden || player.playing || ambient.active().length || store.s.pomodoro.running) return;
    try {
      const r = await fetch('version.txt', { cache: 'no-store' });
      const v = r.ok ? (await r.text()).trim() : '';
      if (!v || v === BUILD || sessionStorage.getItem('sp-reload') === v) return;
      sessionStorage.setItem('sp-reload', v); // 같은 판으로 두 번은 다시 열지 않는다(무한 새로 고침 막기)
      player.savePos(); store.save.flush?.(); backend.saveStateNow(store.s);
      location.replace(`${location.pathname}?v=${v}${location.hash}`);
    } catch { /* 오프라인 */ }
  };
  document.addEventListener('visibilitychange', check);
  player.on('state', () => { if (!player.playing) setTimeout(check, 1000); });
  setInterval(check, 30 * 60 * 1000);
  check();
}

main();
