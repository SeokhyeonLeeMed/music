// 시작점: 불러오기, 판(음악·소리·공부·화면) 열고 닫기, 무대, 아래 막대, 단축키, 파일 가져오기
import { $, h, fmtTime, clamp, drag, surname, IS_IOS, kv } from './util.js';
import { backend, detectBackend } from './backend.js';
import { locked, tryRemembered, unlock, onArt, studyStore } from './private.js';
import { hydrateIcons, setIcon } from './icons.js';
import { store } from './store.js';
import { player } from './player.js';
import { timers, PHASE_NAME } from './timer.js';
import { STAGES, STAGE_NAME, makeStage, isDeck, normView, stageId, seoulFace } from './stages.js';
import { ambient } from './ambient.js';
import { weather, sunTimes, describe } from './weather.js';
import { thumb } from './cover.js';
import { bindNotify } from './notify.js';
import * as panels from './panels.js';
import { app, toast, openDialog, menuKey, closePopover, popoverOpen } from './ui.js';
import * as list from './list.js';
import * as dlg from './dialogs.js';
import { study, today, hm } from './study.js';
import * as studyView from './study-view.js';

// 배포 판 번호: Pages 배포 때 .github/workflows/pages.yml이 커밋 번호로 바꾸고 version.txt를 만든다(로컬은 'dev')
const BUILD = 'dev';
let stage = null;
let stageKind = '', stageMode = '';
let seekDrag = null;

// ═════════ 모양과 무대 ═════════
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
const narrowMQ = matchMedia('(max-width: 860px) and (min-height: 501px), (max-width: 1040px) and (orientation: portrait)');
let building = 0;
function applyTheme() {
  const st = store.s.settings, root = document.documentElement;
  root.dataset.look = st.appearance === 'system' ? (darkMQ.matches ? 'dark' : 'light') : st.appearance === 'light' ? 'light' : 'dark';
  root.dataset.font = st.font;
  document.body.classList.toggle('reduce-motion', !!st.reduceMotion);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
  const id = stageId(st), want = id === 'live' ? `live:${seoulFace(st.scene.face)}` : id;
  root.dataset.stage = id;
  const mode = st.graphics === '2d' ? '2d' : '3d';
  root.classList.toggle('flat-deck', mode === '2d' && isDeck(id));
  if (id !== 'turntable' && player.rate !== 1) player.setRate(1); // 피치 조절은 턴테이블에만 있다
  if (stageKind !== want || (stageMode !== mode && id !== 'cover')) {
    // 새 무대를 짓는 동안(0.5초쯤) 화면이 먼저 답하게: 옛 무대를 걷고 다음 그림 뒤에 짓는다
    stageKind = want; stageMode = mode; stage?.destroy(); stage = null;
    const n = ++building;
    requestAnimationFrame(() => setTimeout(() => { if (n === building) buildStage(); }, 0));
  } else setStageOptions();
  wxAt = 0; renderWx(); updateThemeName(); panels.markStage();
}
function buildStage() {
  stage = makeStage(stageKind.split(':')[0], $('#stage-visual'), {
    onToggle: () => player.toggle(), onPrev: () => player.prev(), onNext: () => player.next(),
    onSeekFrac: (f, startPlaying) => { if (!player.cur) return; player.seek(f * player.duration); if (startPlaying && !player.playing) player.play(); },
    onSeekHint: seekHint,
    onRate: (r, e) => { if (r != null) player.setRate(r); hint(r == null ? null : r === 1 ? '제 속도' : `${r > 1 ? '+' : '−'}${Math.abs((r - 1) * 100).toFixed(1)}%`, e); },
  }, stageKind.split(':')[1], stageMode);
  setStageOptions();
  stage.setTrack(player.track());
}
function setStageOptions() { stage?.setOptions(stageKind === 'cover' ? store.s.settings.cover : store.s.settings.scene); }
app.saveLook = () => { store.save(); applyTheme(); };
darkMQ.addEventListener('change', () => applyTheme());
/** 톤암을 끄는 동안 손가락 위에 시각 */
const seekHint = (f, e) => hint(f == null ? null : fmtTime(f * player.duration), e);
function hint(text, e) {
  let el = $('.seek-hint');
  if (text == null) { el?.remove(); return; }
  if (!el) $('#stage').append((el = h('div.seek-hint')));
  const r = $('#stage').getBoundingClientRect(); el.style.left = `${e.clientX - r.left}px`; el.style.top = `${e.clientY - r.top}px`; el.textContent = text;
}

/** 무대 이름은 바뀔 때만 3초쯤 보였다가 사라진다 */
let themeNameTimer = 0;
function updateThemeName() {
  const name = STAGE_NAME[stageId(store.s.settings)] || '', el = $('#stage-theme-name');
  if (el.dataset.name === name) return;
  el.dataset.name = name;
  el.textContent = name;
  clearTimeout(themeNameTimer);
  el.classList.toggle('show', !!name);
  if (name) themeNameTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/** 지금 서울: 날짜·시계·날씨·일출 일몰(하나씩 끌 수 있음) */
let wxAt = 0;
function renderWx() {
  const o = store.s.settings.scene.hud, on = stageId(store.s.settings) === 'live' && (o.clock !== false || o.date !== false || o.weather !== false || o.sun !== false);
  $('#wx').hidden = !on; $('#stage').classList.toggle('has-wx', on);
  if (!on || Date.now() - wxAt < 1000) return;
  wxAt = Date.now();
  const fmt = (opt, d = new Date()) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', ...opt }).format(d), hhmm = (t) => fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, new Date(t));
  const w = weather(), sun = sunTimes(), parts = [];
  if (o.weather !== false && w) parts.push(`${describe(w.code).name} ${Math.round(w.temp)}°`);
  if (o.sun !== false && sun.rise && sun.set) parts.push(`일출 ${hhmm(sun.rise)}`, `일몰 ${hhmm(sun.set)}`);
  const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  put($('#wx-date'), o.date !== false ? fmt({ month: 'long', day: 'numeric', weekday: 'long' }) : '');
  put($('#wx-time'), o.clock !== false ? hhmm(Date.now()) : '');
  const el = $('#wx-now'); if (el.dataset.t !== parts.join('|')) { el.dataset.t = parts.join('|'); el.replaceChildren(...parts.map((x) => h('span', x))); }
}

/** 소리 풍경이 아닌 풍경 중 마지막으로 고른 것 */
const plainView = (sc) => (normView(sc.prevView) === 'mix' ? 'live' : normView(sc.prevView));
/** 배경 소리를 (아무것도 없다가) 켜면 무대를 소리 풍경으로, 다 끄면 원래 무대로(소리 판에서 끌 수 있음).
 *  소리를 켠 채 다른 무대를 고르면 그대로 둔다. */
let ambientWasOn = false;
function onAmbientChange() {
  const st = store.s.settings, ui = store.s.ui, sc = st.scene;
  const on = ambient.active().length + ambient.loading.size > 0;
  const was = ambientWasOn;
  ambientWasOn = on;
  $('.nav-btn[data-tab="sound"]').classList.toggle('live', on);
  if (on && !was && st.ambient.autoScene) {
    if (sc.view !== 'mix') { sc.prevView = sc.view; sc.view = 'mix'; }
    if (st.theme !== 'scene') { ui.themeBeforeScene = st.theme; st.theme = 'scene'; }
    app.saveLook();
  } else if (!on && was) {
    let changed = false;
    if (sc.view === 'mix') { sc.view = plainView(sc); changed = true; }
    if (ui.themeBeforeScene && st.theme === 'scene') { st.theme = ui.themeBeforeScene; ui.themeBeforeScene = null; changed = true; }
    if (changed) app.saveLook();
  }
}
function cycleTheme() {
  const ids = STAGES.map((x) => x[0]).filter((x) => x !== 'mix');
  panels.pickStage(ids[(ids.indexOf(stageId(store.s.settings)) + 1) % ids.length]);
}

// ═════════ 판 열고 닫기 ═════════
let tab = null; // null = 닫힘(좁은 화면에서는 '재생')
function setTab(t, { save = true } = {}) {
  if (t === 'play') t = null;
  tab = t;
  const a = $('#app');
  if (t && a.classList.contains('focus')) toggleFocus(false);
  a.classList.toggle('open', !!t);
  for (const p of document.querySelectorAll('.pane')) p.hidden = p.dataset.tab !== t;
  for (const b of document.querySelectorAll('.nav-btn')) { const on = b.dataset.tab === (t || 'play'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  if (t !== 'music' && !$('#queue').hidden) list.toggleQueue(false);
  if (t === 'study') { studyView.render(); panels.refreshTimer(); }
  if (save) { store.s.ui.tab = t || 'play'; store.save(); }
}
app.openPanel = () => { if (!tab) setTab('music'); };
app.setTab = setTab;

// ═════════ 지금 곡 표시 ═════════
function renderNow() {
  const t = player.track();
  $('#np-composer').textContent = t ? (t.composer || t.artist || '') : '';
  $('#np-title').textContent = t ? t.title : '';
  const pb = store.s.playback;
  const meta = [];
  if (t?.source !== 'builtin' && t?.album) meta.push(t.album);
  $('#np-meta').textContent = meta.join(', ');
  $('#bar-art').replaceChildren(...(t ? [thumb(t)] : [])); $('#bar-art').dataset.aid = t?.id || '';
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
  $('#btn-play').setAttribute('aria-label', player.playing ? '일시정지' : '재생');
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

// ═════════ 무대 위 타이머 ═════════
function renderPomo() {
  const box = $('#pomo'), p = store.s.pomodoro;
  $('.nav-btn[data-tab="study"]').classList.toggle('live', p.running && p.phase === 'focus');
  box.hidden = !store.s.ui.pomoVisible;
  if (box.hidden) return;
  const x = panels.timerText();
  box.classList.toggle('over', x.over);
  $('#pomo-phase').textContent = x.phase;
  $('#pomo-time').textContent = x.time;
  $('#pomo-toggle').textContent = x.toggle;
  $('#pomo-skip').textContent = x.skip;
  $('#pomo-skip').hidden = p.phase === 'idle';
}

// ═════════ 순공 시간(study.js): 무대 위 표시 ═════════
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
  $('#sh-sub').textContent = live ? (live.sub ? study.name(live.sub) : '') : '';
  $('#sh-goal').hidden = !goal;
  if (goal) {
    $('#sh-fill').style.width = `${Math.min(1, t / goal) * 100}%`;
    $('#sh-gt').textContent = t >= goal ? `목표 ${hm(goal)} 채움` : `목표 ${hm(goal)}`;
  }
}
app.renderStudyHud = () => { hudKey = ''; renderStudyHud(); };

// 내 곡 표지는 암호문을 풀어야 보인다 → 풀리면 지금 곡이면 다시 그린다
onArt((file) => {
  list.artReady(file);
  const t = player.track();
  if (t?.art === file) { stage?.setTrack(t); player.updateMeta(t); }
});

// ═════════ 보관함이 바뀐 뒤 ═════════
app.afterLibrary = () => {
  if (backend.mode === 'browser') {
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
  $('#bar-art').addEventListener('click', revealCurrent);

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

  seek.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); player.seekBy(e.key === 'ArrowRight' ? 5 : -5); } });

  for (const b of document.querySelectorAll('.nav-btn')) b.addEventListener('click', () => { const t = b.dataset.tab; setTab(t === tab && !narrowMQ.matches ? null : t); if (t === 'music' && !$('#queue').hidden) list.toggleQueue(false); });
  $('#btn-focus').addEventListener('click', () => toggleFocus());
  $('#btn-settings').addEventListener('click', () => dlg.openSettings());
  $('#pomo-toggle').addEventListener('click', panels.toggleTimer);
  $('#pomo-skip').addEventListener('click', () => timers.skip());
  narrowMQ.addEventListener('change', () => { if (!narrowMQ.matches) toggleFocus(false); });
  // 집중 화면: 3초 가만히 두면 단추가 사라지고, 움직이거나 누르면 다시 보인다(누르기로 멈추지 않는다)
  let idle = 0;
  const wake = () => { const a = $('#app'); a.classList.remove('idle'); clearTimeout(idle); if (a.classList.contains('focus')) idle = setTimeout(() => a.classList.add('idle'), 3000); };
  for (const k of ['pointermove', 'pointerdown', 'keydown']) addEventListener(k, wake, { passive: true });
  app.wakeFocus = wake;
}

function revealCurrent() {
  if (!player.cur) return;
  const ctx = store.s.playback.ctx;
  const v = store.s.view;
  setTab('music');
  if (ctx?.type && (ctx.type !== v.type || (ctx.id ?? null) !== (v.id ?? null))) list.setView(ctx.type, ctx.id);
  requestAnimationFrame(() => document.querySelector(`#rows .row[data-id="${player.cur}"]`)?.scrollIntoView({ block: 'center' }));
}

let beforeFocus = null;
function toggleFocus(force) {
  const a = document.getElementById('app');
  const on = force === undefined ? !a.classList.contains('focus') : force;
  if (on && narrowMQ.matches) return; // 좁은 화면은 재생 탭이 곧 집중 화면
  if (on) { beforeFocus = tab; setTab(null, { save: false }); }
  a.classList.toggle('focus', on);
  if (!on && force === undefined && beforeFocus) setTab(beforeFocus, { save: false });
  store.s.ui.focus = on;
  setIcon($('#btn-focus'), on ? 'collapse' : 'expand');
  a.classList.remove('idle'); app.wakeFocus?.();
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
      if ($('#app').classList.contains('focus')) { toggleFocus(); return; }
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
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target !== $('#rows')) { if (tab === 'music') $('#rows').focus(); return; }
    switch (k) {
      case 'm': player.toggleMute(); break;
      case 's': player.setShuffle(!store.s.shuffle); toast(store.s.shuffle ? '셔플 켬' : '셔플 끔'); break;
      case 'r': player.cycleRepeat(); toast({ off: '반복 끔', all: '전체 반복', one: '한 곡 반복' }[store.s.repeat]); break;
      case 'l': $('#btn-fav').click(); break;
      case 'q': list.toggleQueue(); break;
      case 'f': toggleFocus(); break;
      case 'p': panels.toggleTimer(); renderPomo(); toast(store.s.pomodoro.running ? `${PHASE_NAME[store.s.pomodoro.phase]} 시작` : '타이머 멈춤'); break;
      case 't': cycleTheme(); break;
      case 'a': setTab(tab === 'sound' ? null : 'sound'); break;
      case '/': e.preventDefault(); focusSearch(); break;
      default: return;
    }
  });
}

function focusSearch() {
  setTab('music');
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
    const d = player.duration, covered = !!tab && narrowMQ.matches; // 판이 무대를 다 덮으면 그리지 않는다
    if (!covered) stage?.frame(dt, {
      playing: player.playing,
      progress: d ? player.time / d : 0,
      time: player.time,
      duration: d,
      rate: player.rate,
      binHz: player.binHz,
      levels: player.levels(stageKind === 'cassette'),
      spectrum: stageKind === 'cover' && store.s.settings.cover.spectrum !== false ? player.spectrum() : null,
      volume: store.s.muted ? 0 : store.s.volume,
      reduceMotion: store.s.settings.reduceMotion,
      ambient: ambientInfo,
      noiseColor: store.s.settings.scene.noiseColor !== false,
    });
    renderTime();
    if (now - lastPomo > 250) { lastPomo = now; renderPomo(); renderStudyHud(); renderWx(); if (stageKind.startsWith('live') && stageKind !== `live:${seoulFace(store.s.settings.scene.face)}`) applyTheme(); }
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
      h('div.lock-name', 'STUDY PLAYER'),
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
  if (await locked() && !(await tryRemembered())) await lockScreen();
  try {
    await store.load();
    // 예전 풍경 값을 지금 목록으로. 다시 열면 배경 소리는 꺼져 있으니 소리 풍경이었으면 그 전 무대로
    const sc = store.s.settings.scene, ui = store.s.ui;
    sc.view = normView(sc.view);
    if (sc.view === 'mix') { sc.view = plainView(sc); if (ui.themeBeforeScene && store.s.settings.theme === 'scene') store.s.settings.theme = ui.themeBeforeScene; }
    ui.themeBeforeScene = null;
  } catch (e) {
    const what = backend.mode === 'server' ? '서버에 연결하지 못했습니다' : '시작하지 못했습니다';
    document.body.replaceChildren(h('div', { style: { padding: '40px', fontSize: '15px' } }, `${what}: ${e.message}`));
    return;
  }
  panels.bindPanels();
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
  setTab(store.s.ui.tab === 'play' || narrowMQ.matches ? null : ['music', 'sound', 'study', 'look'].includes(store.s.ui.tab) ? store.s.ui.tab : 'music', { save: false });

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
  study.on('change', () => {
    hudKey = '';
    renderStudyHud();
    studyView.render();
  });
  study.on('sync', () => studyView.renderMeta());
  ambient.on('change', onAmbientChange);
  timers.on('phase', () => {
    const p = store.s.pomodoro;
    renderPomo();
    toast(p.phase === 'focus' ? (p.running ? '휴식이 끝나 다시 집중합니다' : '휴식이 끝났습니다') : `${store.s.settings.pomodoro[p.phase]}분 쉽니다`);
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
  bindNotify();
  renderStudyHud();
  if (store.s.ui.focus) toggleFocus(true);
  requestAnimationFrame(loop);

  // 서버에 살아 있음을 알림(창을 닫으면 서버가 스스로 끝남)
  const beat = () => backend.heartbeat();
  beat();
  setInterval(beat, 10000);
  addEventListener('beforeunload', () => { player.savePos(); store.save.flush?.(); backend.saveStateNow(store.s); });
  addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea, .row, .link, .mix, .al-card')) e.preventDefault(); });
  if (backend.mode === 'browser' && !kv.ok) toast('이 기기에서는 플레이리스트·설정이 저장되지 않습니다', { label: '까닭', run: storageHelp });
  window.__sp = { store, player, timers, ambient, study, applyTheme, list, setTab, pickStage: panels.pickStage, get stage() { return stage; } };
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
