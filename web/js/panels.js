// 오른쪽 판 셋: 소리(배경 소리 섞기·수면 타이머), 공부(집중 타이머·순공·기록), 화면(무대 고르기). 음악 판은 list.js.
import { $, h, fmtTime } from './util.js';
import { hydrateIcons } from './icons.js';
import { store } from './store.js';
import { timers, PHASE_NAME } from './timer.js';
import { ambient, SOUNDS } from './ambient.js';
import { study, today, hm, hmText } from './study.js';
import { STAGES, stageId, isScene, graphicsKey } from './stages.js';
import { askPermission, notifyState } from './notify.js';
import { app, toast, openDialog, seg, switchBtn } from './ui.js';

const S = () => store.s.settings;
const opt = (label, ...ctl) => h('div.opt', typeof label === 'string' ? h('span', label) : label, h('span.r', ...ctl));
const named = (b, name) => { b.setAttribute('aria-label', name); return b; };
const failed = (e) => toast(`소리를 불러오지 못했습니다: ${e.message}`);

// ═════════ 소리 ═════════
let drawSound = () => {};
function buildSound() {
  const pane = $('#pane-sound'), cfg = S().ambient;
  const line = (snd) => {
    const b = h('button.amb-tile', { type: 'button', 'data-icon': snd.icon, dataset: { id: snd.id }, 'aria-pressed': 'false', onclick: () => ambient.toggle(snd.id).catch(failed) }, h('span', snd.name));
    const r = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: ambient.vol(snd.id), 'aria-label': `${snd.name} 크기` });
    r.addEventListener('input', () => ambient.setVolume(snd.id, Number(r.value)));
    r.addEventListener('change', () => { if (!ambient.isOn(snd.id) && !ambient.isLoading(snd.id)) ambient.toggle(snd.id).catch(failed); }); // 꺼진 소리의 크기를 올리면 켠다
    return h('div.mx', { dataset: { id: snd.id } }, b, r);
  };
  const master = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: cfg.master, 'aria-label': '전체 크기' });
  master.addEventListener('input', () => ambient.setMaster(Number(master.value)));
  const off = h('button.text-btn', { id: 'amb-off', onclick: () => ambient.stopAll() }, '모두 끄기');
  const st = h('div.note', { id: 'sleep-note', style: { marginTop: '8px' } }), sl = timers.sleep;
  const cur = sl.mode === 'time' ? `t${sl.minutes}` : sl.mode === 'track' ? 'track' : 'off';
  const sleep = h('div', seg([['off', '끔'], ['t15', '15분'], ['t30', '30분'], ['t60', '60분'], ['t90', '90분'], ['track', '곡 끝']], cur, (v) => { timers.setSleep(v === 'off' ? 'off' : v === 'track' ? 'track' : 'time', v[0] === 't' && v !== 'track' ? Number(v.slice(1)) : 0); drawSound(); }));
  sleep.firstChild.classList.add('full');
  pane.replaceChildren(
    h('div.sec', h('div.sec-h', h('h2', '자연의 소리'), off), SOUNDS.filter((x) => x.group === 'nature').map(line)),
    h('div.sec', h('div.sec-h', h('h2', '소음')), SOUNDS.filter((x) => x.group === 'noise').map(line)),
    h('div.sec', h('div.mx.on', h('span', '전체 크기'), master),
      opt('켜면 소리 풍경으로', named(switchBtn(cfg.autoScene, (v) => { cfg.autoScene = v; store.save(); }), '켜면 소리 풍경으로')),
      opt('소음 색 안개', named(switchBtn(S().scene.noiseColor, (v) => { S().scene.noiseColor = v; app.saveLook(); }), '소음 색 안개'))),
    h('div.sec', h('div.sec-h', h('h2', '수면 타이머')), sleep, st),
    h('button.text-btn', { style: { marginLeft: '-8px' }, onclick: openCredits }, '녹음 출처'));
  hydrateIcons(pane);
  drawSound = () => {
    for (const m of pane.querySelectorAll('.mx[data-id]')) { const id = m.dataset.id, on = ambient.isOn(id) || ambient.isLoading(id), b = m.firstChild; m.classList.toggle('on', on); b.classList.toggle('on', on); b.classList.toggle('loading', ambient.isLoading(id)); b.setAttribute('aria-pressed', String(on)); }
    off.disabled = !ambient.active().length && !ambient.loading.size;
    const x = timers.sleep; st.textContent = x.mode === 'time' ? `${fmtTime(timers.sleepRemaining() / 1000)} 뒤에 모두 멈춥니다` : x.mode === 'track' ? '지금 곡이 끝나면 멈춥니다' : '';
    if (x.mode === 'off') sleep.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === 0));
  };
  drawSound();
}
async function openCredits() {
  const list = h('div'), name = Object.fromEntries(SOUNDS.map((x) => [x.id, x.name]));
  openDialog({ title: '녹음 출처', body: h('div', { style: { overflowY: 'auto' } }, list) });
  try {
    const meta = await ambient.meta(), a = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t);
    for (const id of Object.keys(meta)) { const m = meta[id], s = m.source; list.append(h('div.credit', h('b', `${name[id] || id}`), ' ', a(s.url, s.title), h('div', `녹음 ${s.author}, `, a(s.license_url, s.license), m.edit ? `, ${m.edit}` : '')), (m.more || []).map((x) => h('div', '겹친 녹음: ', a(x.url, x.title), `, ${x.author}, `, a(x.license_url, x.license)))); }
  } catch (e) { list.append(h('p.form-hint', `출처를 읽지 못했습니다: ${e.message}`)); }
}

// ═════════ 공부 ═════════
let drawTimer = () => {}, fillSub = () => {};
/** 집중 시작·일시정지(단추·P 글쇠 공통). 처음 켤 때 알림 허락을 묻는다 */
export function toggleTimer() { const p = store.s.pomodoro; if (!p.running && S().pomodoro.notify) askPermission().then(drawTimer); timers.toggle(); }
export const timerText = () => { const p = store.s.pomodoro, over = timers.over(); return { phase: p.phase === 'idle' ? '집중' : `${PHASE_NAME[p.phase]}${p.running ? '' : ', 멈춤'}`, time: over ? `+${fmtTime(over / 1000)}` : fmtTime(timers.remaining() / 1000), toggle: p.running ? '일시정지' : p.phase === 'idle' ? '집중 시작' : '계속', skip: p.phase === 'short' || p.phase === 'long' ? '휴식 끝내기' : '쉬기', over: over > 0 }; };
function buildStudy() {
  const time = h('div.tm-time', { id: 'tm-time' }), phase = h('span', { id: 'tm-phase' }), fill = h('div.tm-fill'), sum = h('span', { id: 'tm-sum' }), cnt = h('span', { id: 'tm-count' });
  const go = h('button.btn.primary', { id: 'tm-toggle', onclick: toggleTimer }), skip = h('button.btn', { id: 'tm-skip', onclick: () => timers.skip() }), reset = h('button.btn', { id: 'tm-reset', onclick: () => timers.reset() }, '처음으로');
  const sub = h('select.select', { id: 'pomo-sub', 'aria-label': '과목' });
  sub.addEventListener('change', () => { if (sub.value === '__edit') { sub.value = store.s.pomodoro.subject || ''; sub.blur(); app.openSettings('study'); return; } timers.setSubject(sub.value || null); sub.blur(); });
  const c = S().study, v = h('span.num', { style: { minWidth: '42px', textAlign: 'right', fontSize: '12px' } });
  const size = h('input', { type: 'range', min: 0.6, max: 3, step: 0.1, value: c.size || 1, id: 'hud-size', 'aria-label': '순공 글자 크기', style: { width: '110px' } });
  const setV = () => { v.textContent = `${Math.round((c.size || 1) * 100)}%`; }; setV();
  size.addEventListener('input', () => { c.size = Number(size.value); setV(); store.save(); app.renderStudyHud(); });
  const hud = named(switchBtn(c.hud, (on) => { c.hud = on; store.save(); app.renderStudyHud(); }), '무대에 순공 보이기'); hud.id = 'hud-on';
  const tmv = named(switchBtn(store.s.ui.pomoVisible, (on) => { store.s.ui.pomoVisible = on; store.save(); app.renderPomo(); }), '무대에 타이머 보이기'); tmv.id = 'pomo-on';
  const note = h('div.note', { id: 'notify-note', hidden: true, style: { marginTop: '10px' } }, '이 기기에서 알림이 막혀 있습니다. 기기 설정에서 이 앱의 알림을 켜면 다른 앱을 쓰는 동안에도 쉴지 묻습니다.');
  $('#tm').replaceChildren(h('div.tm-top', phase, sub), time, h('div.tm-track', fill), h('div.tm-btns', go, skip, reset), h('div.tm-sub', sum, cnt), note,
    opt('무대에 순공 보이기', size, v, hud), opt('무대에 타이머 보이기', tmv), opt('시간, 과목, 목표', h('button.btn', { onclick: () => app.openSettings('timer') }, '타이머'), h('button.btn', { onclick: () => app.openSettings('study') }, '과목과 목표')));
  drawTimer = () => {
    const x = timerText(), p = store.s.pomodoro, t = study.total(today()), g = study.goal * 60000;
    phase.textContent = x.phase; time.textContent = x.time; fill.style.width = `${timers.progress() * 100}%`; go.textContent = x.toggle; skip.textContent = x.skip; skip.disabled = reset.disabled = p.phase === 'idle';
    sum.textContent = `오늘 순공 ${hm(t, true)}${g ? `, 목표의 ${Math.round(t / g * 100)}%` : ''}`; sum.title = hmText(t); cnt.textContent = p.today ? `집중 ${p.today}번` : ''; note.hidden = notifyState() !== 'denied' || !S().pomodoro.notify;
  };
  fillSub = () => {
    if (document.activeElement === sub) return;
    const cur = store.s.pomodoro.subject || '', opts = [['', '과목 없음'], ...study.subjects().map((x) => [x.id, x.name])];
    if (cur && !opts.some((o) => o[0] === cur)) opts.push([cur, study.name(cur)]);
    sub.replaceChildren(...opts.map(([k, n]) => h('option', { value: k }, n)), h('option', { value: '__edit' }, '과목 편집…')); sub.value = cur; sub.hidden = !study.subjects().length && !cur;
  };
  fillSub(); drawTimer();
}

// ═════════ 화면 ═════════
/** 무대를 고른다. 소리 풍경을 고르면 마지막에 쓰던 소리도 켠다 */
export function pickStage(id) {
  const st = S(), sc = st.scene;
  store.s.ui.themeBeforeScene = null;
  if (isScene(id)) {
    if (id === 'mix') { if (sc.view !== 'mix') sc.prevView = sc.view; if (!ambient.active().length && !ambient.loading.size) ambient.startLast().catch(failed); }
    sc.view = id; st.theme = 'scene';
  } else st.theme = id;
  app.saveLook();
}
export function buildLook() {
  const pane = $('#pane-look'), st = S(), cur = stageId(st), hud = st.scene.hud;
  const sw = (label, get, set, small) => opt(small ? h('span', label, h('small', small)) : label, named(switchBtn(get, (v) => { set(v); app.saveLook(); }), label));
  pane.replaceChildren(
    h('div.sec', cur === 'cover' ? null : h('div', { id: 'look-mode' }, opt('그림', seg([['3d', '3D'], ['2d', '2D']], st[graphicsKey(cur)] === '2d' ? '2d' : '3d', (v) => { st[graphicsKey(cur)] = v; app.saveLook(); buildLook(); }))),
      h('div.st-grid', STAGES.map(([id, name]) => h('button.st-tile', { type: 'button', class: `st-tile${cur === id ? ' on' : ''}`, dataset: { stage: id }, 'aria-pressed': String(cur === id), onclick: () => pickStage(id) }, h('img', { src: `img/stages/${st[graphicsKey(id)] === '2d' && id !== 'cover' ? '2d-' : ''}${id}.webp`, alt: '', loading: 'lazy', width: 320, height: 200 }), h('span', name))))),
    h('div.sec', { id: 'look-opts' },
      cur === 'live' ? opt('보는 쪽', seg([['auto', '번갈아'], ['west', '남산'], ['east', '잠실']], st.scene.face || 'auto', (v) => { st.scene.face = v; app.saveLook(); })) : null,
      cur === 'live' ? [['clock', '시계'], ['date', '날짜'], ['weather', '날씨'], ['sun', '일출과 일몰']].map(([k, n]) => sw(n, hud[k] !== false, (v) => { hud[k] = v; })) : null,
      cur === 'cover' ? sw('소리 막대', st.cover.spectrum !== false, (v) => { st.cover.spectrum = v; }) : null,
      sw('움직이는 그림', !st.reduceMotion, (v) => { st.reduceMotion = !v; }, '끄면 배터리를 아낍니다'),
      opt('밝기', seg([['dark', '어둡게'], ['light', '밝게'], ['system', '기기 따라']], st.appearance, (v) => { st.appearance = v; app.saveLook(); })),
      opt('한글 글꼴', seg([['plex', 'Plex'], ['nanum', '나눔스퀘어']], st.font, (v) => { st.font = v; app.saveLook(); }))));
}
export function markStage() { const cur = stageId(S()), old = $('#pane-look .st-tile.on')?.dataset.stage; if ($('#pane-look').childElementCount && old !== cur) buildLook(); }

export function bindPanels() {
  buildSound(); buildStudy(); buildLook();
  ambient.on('change', () => drawSound());
  const t = () => { if (!$('#pane-study').hidden) drawTimer(); };
  timers.on('tick', t); timers.on('change', () => { drawTimer(); fillSub(); }); study.on('change', () => { drawTimer(); fillSub(); });
  timers.on('sleep', () => drawSound()); timers.on('sleep-tick', () => { if (!$('#pane-sound').hidden) drawSound(); });
}
export const refreshTimer = () => drawTimer();

