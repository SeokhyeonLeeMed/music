// 공부 기록 보기(오른쪽 목록 자리, 왼쪽 "공부 기록"). 일·주·월을 따로 본다. 날짜는 새벽 5시에 바뀐다(study.js dayOf).
//  - 일: 합계·목표, 05:00~다음 날 05:00 띠(과목 색), 과목별 막대, 적힌 구간(과목 바꾸기·지우기·직접 더하기)
//  - 주(월요일부터): 날마다 막대(양은 강조색 한 가지) + 목표 선, 합계·평균·가장 많이 한 날, 과목별
//  - 월: 달력 칸 진하기(강조색 한 가지, 옅음→짙음), 합계·공부한 날·평균·목표 채운 날, 과목별. 칸을 누르면 그날로
// 색 규칙(dataviz): 과목 = study.color(차례가 정해진 8색, 과목을 따라다님, 9번째부터 회색), 양 = 강조색 하나.
// 글자는 늘 글자색(--fg 계열)이고 색 막대 옆에 이름을 붙여 색만으로 가리지 않는다. 마우스를 올리면 풍선 도움말.
import { $, h, kv } from './util.js';
import { icon, hydrateIcons } from './icons.js';
import { study, today, addDays, dayStart, weekOf, weekday, hm, hmText, DAY_START_H } from './study.js';
import { timers } from './timer.js';
import { toast } from './ui.js';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const MODES = [['day', '일'], ['week', '주'], ['month', '월']];
const st = { mode: ['day', 'week', 'month'].includes(kv.get('sp-study-mode')) ? kv.get('sp-study-mode') : 'day', day: today(), adding: false };
const p2 = (x) => String(x).padStart(2, '0');
const md = (key) => { const [, m, d] = key.split('-').map(Number); return `${m}월 ${d}일`; };
const clock = (ms) => { const d = new Date(ms); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const monthOf = (key) => `${key.slice(0, 7)}-01`;
const addMonths = (key, n) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-01`; };
const daysIn = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const range = (a, n) => Array.from({ length: n }, (_, i) => addDays(a, i));

/** 앱 바탕이 어두운가(과목 색을 어두운 바탕용으로) */
function isDark() {
  const c = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const m = c.match(/^#([0-9a-f]{6})$/i);
  if (!m) return true;
  const n = parseInt(m[1], 16);
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128;
}
const NONE = { dark: '#8a9099', light: '#8b929b' };
export function subColor(sub, dark = isDark()) { return study.color(sub, dark) || NONE[dark ? 'dark' : 'light']; }

export const isOpen = () => !$('#study-view').hidden;

// ═════════ 그리기 ═════════
export function render() {
  const box = $('#study-view');
  if (box.hidden) return;
  if (box.contains(document.activeElement) && /^(SELECT|INPUT)$/.test(document.activeElement.tagName)) { pending = true; return; }
  pending = false;
  const dark = isDark();
  const t = today();
  if (st.day > t) st.day = t;
  const nav = navInfo(t);
  const bar = h('div.sv-bar',
    segBtns(),
    h('div.sv-nav',
      h('button.icon-btn.sv-prev', { title: '이전', html: icon('chevron'), onclick: () => move(-1) }),
      h('span.sv-label', nav.label),
      h('button.icon-btn', { title: '다음', html: icon('chevron'), disabled: nav.last || null, onclick: () => move(1) }),
      h('button.text-btn', { disabled: nav.isNow || null, onclick: () => { st.day = today(); render(); } }, '오늘')));
  const body = st.mode === 'day' ? dayBody(st.day, dark) : st.mode === 'week' ? weekBody(weekOf(st.day), dark) : monthBody(monthOf(st.day), dark);
  box.replaceChildren(bar, body, h('div.sv-tip', { hidden: true }));
  hydrateIcons(box);
  renderMeta();
}
let pending = false;

function segBtns() {
  const wrap = h('div.seg.sv-modes');
  for (const [k, l] of MODES) {
    wrap.append(h('button', { type: 'button', class: st.mode === k ? 'on' : null, onclick: () => { st.mode = k; kv.set('sp-study-mode', k); st.adding = false; render(); } }, l));
  }
  return wrap;
}

function navInfo(t) {
  if (st.mode === 'day') return { label: `${md(st.day)} (${WD[weekday(st.day)]})`, last: st.day >= t, isNow: st.day === t };
  if (st.mode === 'week') {
    const a = weekOf(st.day), b = addDays(a, 6);
    const [, ma] = a.split('-').map(Number), [, mb, db] = b.split('-').map(Number);
    return { label: `${md(a)} – ${ma === mb ? `${db}일` : `${mb}월 ${db}일`}`, last: b >= t, isNow: a === weekOf(t) };
  }
  const [y, m] = st.day.split('-').map(Number);
  return { label: `${y}년 ${m}월`, last: monthOf(st.day) === monthOf(t), isNow: monthOf(st.day) === monthOf(t) };
}

function move(n) {
  st.adding = false;
  if (st.mode === 'day') st.day = addDays(st.day, n);
  else if (st.mode === 'week') st.day = addDays(weekOf(st.day), 7 * n);
  else st.day = addMonths(monthOf(st.day), n);
  const t = today();
  if (st.day > t) st.day = t;
  render();
}

/** 목록 머리(제목 아래 한 줄): 오늘 · 이번 주 · 서버 */
export function renderMeta() {
  if (!isOpen()) return;
  const t = today();
  const wk = range(weekOf(t), 7).reduce((a, d) => a + study.total(d), 0);
  const sy = study.sy;
  const sync = !study.remote ? '이 기기에만 저장' : sy.state === 'err' ? '서버에 못 맞춤(다시 시도함)' : sy.state === 'busy' ? '서버와 맞추는 중' : '모든 기기와 맞춤';
  $('#list-meta').textContent = `오늘 ${hm(study.total(t))} · 이번 주 ${hm(wk)} · ${sync}`;
}

// ── 공통 조각 ──
function hero(total, lines, goalMs) {
  const g = goalMs > 0 ? Math.min(1, total / goalMs) : 0;
  return h('div.sv-hero',
    h('div.sv-total', h('span.sv-total-n', { dataset: { live: 'total' } }, hm(total)), h('span.sv-total-u', '순공')),
    lines.filter(Boolean).map((l) => h('div.sv-line', l)),
    goalMs > 0 ? h('div.sv-goal', h('div.sv-goal-track', h('div.sv-goal-fill', { style: { width: `${g * 100}%` } }))) : null);
}

/** 과목별 가로 막대(많은 순). 과목 하나뿐이면(과목 없이 쓰면) 그리지 않는다 */
function subjectBars(days, dark) {
  const m = study.bySubject(days);
  const all = [...m.values()].reduce((a, b) => a + b, 0);
  if (!all || (m.size === 1 && m.has(null))) return null;
  const rows = [...m.entries()].sort((a, b) => b[1] - a[1]);
  const max = rows[0][1];
  return h('section.sv-sec', h('h3.sv-h', '과목별'),
    h('div.sv-subs', rows.map(([sub, ms]) => h('div.sv-sub', { dataset: { tip: `${study.name(sub)}\n${hmText(ms)} · ${Math.round(ms / all * 100)}%` } },
      h('span.sv-sub-name', h('i.sv-chip', { style: { background: subColor(sub, dark) } }), study.name(sub)),
      h('span.sv-sub-track', h('span.sv-sub-bar', { style: { width: `${Math.max(0.6, ms / max * 100)}%`, background: subColor(sub, dark) } })),
      h('span.sv-sub-v', hm(ms)),
      h('span.sv-sub-p', `${Math.round(ms / all * 100)}%`)))));
}

function subjectSelect(value, onPick) {
  const sel = h('select.select.sv-sel');
  const opts = [[null, '과목 없음'], ...study.subjects().map((x) => [x.id, x.name])];
  if (value && !opts.some(([id]) => id === value)) opts.push([value, study.name(value)]);
  for (const [id, name] of opts) sel.append(h('option', { value: id || '', selected: (value || null) === id || null }, name));
  sel.addEventListener('change', () => { onPick(sel.value || null); sel.blur(); });
  return sel;
}

// ═════════ 일 ═════════
function dayBody(day, dark) {
  const segs = study.onDay(day);
  const total = study.total(day);
  const goal = study.goal * 60000;
  const lines = [
    goal ? `목표 ${hmText(goal)}의 ${Math.round(total / goal * 100)}%${total >= goal ? ' — 채움' : ''}` : null,
    segs.length ? `집중 ${segs.length}번 · 처음 ${clock(segs[0].cs)} · 마지막 ${segs.at(-1).live ? '지금' : clock(segs.at(-1).ce)}` : '아직 기록이 없습니다. 집중 타이머를 돌리면 적힙니다.',
  ];
  return h('div.sv-body',
    hero(total, lines, goal),
    timeline(day, segs, dark),
    subjectBars([day], dark),
    segList(day, segs, dark));
}

/** 05:00~다음 날 05:00 띠 */
function timeline(day, segs, dark) {
  const a = dayStart(day), span = 24 * 3600e3;
  const strip = h('div.sv-tl');
  for (let i = 0; i <= 24; i += 2) strip.append(h('i.sv-tl-tick', { class: i % 4 ? 'sv-tl-tick minor' : 'sv-tl-tick', style: { left: `${i / 24 * 100}%` } }));
  const nowX = Date.now() - a;
  if (nowX > 0 && nowX < span) strip.append(h('i.sv-tl-now', { style: { left: `${nowX / span * 100}%` }, title: '지금' }));
  for (const x of segs) {
    strip.append(h('span.sv-tl-seg', {
      style: { left: `${(x.cs - a) / span * 100}%`, width: `max(2px, ${(x.ce - x.cs) / span * 100}%)`, background: subColor(x.sub, dark) },
      dataset: { tip: `${study.name(x.sub)}\n${clock(x.cs)} – ${x.live ? '지금' : clock(x.ce)} · ${hmText(x.ce - x.cs)}` },
    }));
  }
  const axis = h('div.sv-tl-axis');
  for (let i = 0; i <= 24; i += 4) axis.append(h('span', { style: { left: `${i / 24 * 100}%` } }, p2((DAY_START_H + i) % 24)));
  const subs = [...new Set(segs.map((x) => x.sub))];
  const legend = subs.length > 1 || (subs.length === 1 && subs[0])
    ? h('div.sv-legend', subs.map((s) => h('span', h('i.sv-chip', { style: { background: subColor(s, dark) } }), study.name(s)))) : null;
  return h('section.sv-sec', h('h3.sv-h', '하루 흐름', h('span', '새벽 5시부터')), strip, axis, legend);
}

function segList(day, segs, dark) {
  const head = h('h3.sv-h', '적힌 시간',
    day === today() || day < today() ? h('button.text-btn', { onclick: () => { st.adding = !st.adding; render(); } }, st.adding ? '닫기' : '직접 더하기') : null);
  const rows = segs.slice().reverse().map((x) => h('div.sv-seg', { class: x.live ? 'sv-seg live' : 'sv-seg' },
    h('i.sv-chip', { style: { background: subColor(x.sub, dark) } }),
    h('span.sv-seg-t', `${clock(x.cs)} – ${x.live ? '지금' : clock(x.ce)}`),
    h('span.sv-seg-d', { dataset: x.live ? { live: 'seg' } : {} }, hmText(x.ce - x.cs)),
    x.src === 'manual' ? h('span.sv-seg-src', '직접') : null,
    h('span.grow'),
    subjectSelect(x.sub, (v) => { if (x.live) timers.setSubject(v); else study.editSeg(x.id, { sub: v }); }),
    x.live ? h('span.sv-seg-now', '재는 중')
      : h('button.icon-btn.small', { title: '지우기', html: icon('trash'), onclick: () => {
        study.delSeg(x.id);
        toast(`${clock(x.cs)} – ${clock(x.ce)} 기록을 지웠습니다`, { label: '되돌리기', run: () => study.editSeg(x.id, { del: 0 }) });
      } })));
  return h('section.sv-sec', head, st.adding ? addForm(day) : null,
    rows.length ? h('div.sv-segs', rows) : (st.adding ? null : h('p.sv-empty', '이날 적힌 시간이 없습니다.')));
}

/** 타이머 없이 한 공부를 직접 적기(시작·끝 시각, 과목) */
function addForm(day) {
  const s = h('input', { type: 'time', value: st.addS || '' }), e = h('input', { type: 'time', value: st.addE || '' });
  s.addEventListener('input', () => { st.addS = s.value; });
  e.addEventListener('input', () => { st.addE = e.value; });
  let sub = timers.p.subject || null;
  const sel = subjectSelect(sub, (v) => { sub = v; });
  const at = (v) => {
    if (!/^\d\d:\d\d$/.test(v)) return null;
    const [hh, mm] = v.split(':').map(Number);
    const [y, mo, d] = day.split('-').map(Number);
    return new Date(y, mo - 1, d + (hh < DAY_START_H ? 1 : 0), hh, mm).getTime();
  };
  const add = () => {
    const a = at(s.value), b = at(e.value);
    if (a == null || b == null) { toast('시작과 끝 시각을 넣어 주십시오'); return; }
    if (b <= a) { toast('끝이 시작보다 늦어야 합니다(날짜는 새벽 5시에 바뀝니다)'); return; }
    if (b > Date.now()) { toast('아직 오지 않은 시각입니다'); return; }
    if (study.all().some((x) => x.s < b && x.e > a)) { toast('이미 적힌 시간과 겹칩니다'); return; }
    st.adding = false; st.addS = st.addE = '';
    study.addSeg(a, b, sub, 'manual');
    toast(`${hmText(b - a)}을 더했습니다`);
  };
  return h('div.sv-add', h('label', '시작', s), h('label', '끝', e), sel,
    h('button.btn.primary', { onclick: add }, '더하기'),
    h('p.sv-add-hint', '새벽 5시 전 시각은 다음 날 새벽으로 봅니다. 10초보다 짧으면 적지 않습니다.'));
}

// ═════════ 주 ═════════
function weekBody(mon, dark) {
  const t = today();
  const days = range(mon, 7);
  const vals = days.map((d) => (d > t ? null : study.total(d)));
  const past = vals.filter((v) => v != null);
  const total = past.reduce((a, b) => a + b, 0);
  const goal = study.goal * 60000;
  const best = Math.max(0, ...past);
  const bestDay = best ? days[vals.indexOf(best)] : null;
  const lines = [
    past.length ? `하루 평균 ${hmText(total / past.length)}${bestDay ? ` · 가장 많이 한 날 ${WD[weekday(bestDay)]}요일 ${hmText(best)}` : ''}` : null,
    goal ? `목표(${hmText(goal)}) 채운 날 ${past.filter((v) => v >= goal).length}일` : null,
  ];
  const top = Math.max(goal, best, 3600e3);
  const chart = h('div.sv-week');
  days.forEach((d, i) => {
    const v = vals[i];
    const col = h('button.sv-wcol', { type: 'button', class: d === t ? 'sv-wcol today' : 'sv-wcol', disabled: v == null || null,
      dataset: { tip: v == null ? '' : `${md(d)} (${WD[weekday(d)]})\n${hmText(v)}${goal ? ` · 목표의 ${Math.round(v / goal * 100)}%` : ''}` },
      onclick: () => { st.mode = 'day'; kv.set('sp-study-mode', 'day'); st.day = d; render(); } },
    h('span.sv-wplot', v ? h('span.sv-wbar', { style: { height: `${v / top * 100}%` } }) : null),
    h('span.sv-wday', WD[weekday(d)]),
    h('span.sv-wv', v == null ? '' : v ? hm(v) : '–'));
    chart.append(col);
  });
  if (goal) chart.append(h('i.sv-wgoal', { style: { bottom: `calc(var(--wlab) + ${goal / top} * var(--wplot))` } }, h('span', `목표 ${hm(goal)}`)));
  return h('div.sv-body', hero(total, lines, 0), h('section.sv-sec', h('h3.sv-h', '날마다'), chart), subjectBars(days.filter((d) => d <= t), dark));
}

// ═════════ 월 ═════════
function monthBody(first, dark) {
  const t = today();
  const n = daysIn(first);
  const days = range(first, n);
  const vals = days.map((d) => (d > t ? null : study.total(d)));
  const past = vals.filter((v) => v != null);
  const total = past.reduce((a, b) => a + b, 0);
  const studied = past.filter((v) => v > 0);
  const goal = study.goal * 60000;
  const lines = [
    `공부한 날 ${studied.length}일${studied.length ? ` · 공부한 날 평균 ${hmText(total / studied.length)}` : ''}`,
    goal ? `목표(${hmText(goal)}) 채운 날 ${past.filter((v) => v >= goal).length}일` : null,
  ];
  // 진하기 4단계: 기준(목표, 없으면 이달 가장 많이 한 날)의 1/3 미만·2/3 미만·기준 미만·기준 이상
  const ref = goal || Math.max(3600e3, ...past);
  const level = (v) => (!v ? 0 : v >= ref ? 4 : 1 + Math.floor(v / ref * 3));
  const cal = h('div.sv-cal', ['월', '화', '수', '목', '금', '토', '일'].map((w) => h('span.sv-cal-w', w)));
  const lead = (weekday(first) + 6) % 7;
  for (let i = 0; i < lead; i++) cal.append(h('span.sv-cal-x'));
  days.forEach((d, i) => {
    const v = vals[i];
    const lv = v == null ? -1 : level(v);
    cal.append(h('button.sv-cell', {
      type: 'button', class: `sv-cell lv${lv < 0 ? 'f' : lv}${d === t ? ' today' : ''}`, disabled: v == null || null,
      dataset: { tip: v == null ? '' : `${md(d)} (${WD[weekday(d)]})\n${hmText(v)}${goal ? ` · 목표의 ${Math.round(v / goal * 100)}%` : ''}` },
      onclick: () => { st.mode = 'day'; kv.set('sp-study-mode', 'day'); st.day = d; render(); },
    }, h('span.sv-cell-d', Number(d.slice(8))), v ? h('span.sv-cell-v', hm(v)) : null, goal && v >= goal ? h('span.sv-cell-ok', { title: '목표 채움', html: icon('check') }) : null));
  });
  const scale = h('div.sv-scale', h('span', '적음'), [1, 2, 3, 4].map((l) => h(`i.lv${l}`)), h('span', goal ? '목표 이상' : '많음'));
  return h('div.sv-body', hero(total, lines, 0), h('section.sv-sec', h('h3.sv-h', '날마다'), cal, scale), subjectBars(days.filter((d) => d <= t), dark));
}

// ═════════ 풍선 도움말·살아 있는 숫자 ═════════
export function bindStudyView() {
  const box = $('#study-view');
  box.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest('[data-tip]');
    const tip = box.querySelector('.sv-tip');
    if (!tip) return;
    if (!el || !el.dataset.tip) { tip.hidden = true; return; }
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    const r = (el.getClientRects().length ? el : e.target).getBoundingClientRect(), b = box.getBoundingClientRect(); // 과목 줄은 display: contents
    const x = Math.min(b.width - tip.offsetWidth - 8, Math.max(8, r.left - b.left + r.width / 2 - tip.offsetWidth / 2));
    const y = r.top - b.top + box.scrollTop - tip.offsetHeight - 6;
    tip.style.left = `${x}px`;
    tip.style.top = `${y < box.scrollTop ? r.bottom - b.top + box.scrollTop + 6 : y}px`;
  });
  box.addEventListener('pointerleave', () => { const tip = box.querySelector('.sv-tip'); if (tip) tip.hidden = true; });
  box.addEventListener('focusout', () => { if (pending) setTimeout(() => { if (pending) render(); }, 0); });
  let n = 0;
  setInterval(() => {
    if (!isOpen() || document.hidden) return;
    const live = study.live?.();
    if (!live) return;
    n++;
    // 지금 재는 구간이 들어 있는 기간이면 숫자는 1초마다, 띠·막대는 30초마다
    const t = today();
    const inView = st.mode === 'day' ? st.day === t : st.mode === 'week' ? weekOf(st.day) === weekOf(t) : monthOf(st.day) === monthOf(t);
    if (!inView) return;
    if (n % 30 === 0) { render(); return; }
    const tot = box.querySelector('[data-live="total"]');
    if (tot) {
      const days = st.mode === 'day' ? [t] : st.mode === 'week' ? range(weekOf(t), 7) : range(monthOf(t), daysIn(t));
      tot.textContent = hm(days.filter((d) => d <= t).reduce((a, d) => a + study.total(d), 0));
    }
    const sg = box.querySelector('[data-live="seg"]');
    if (sg) sg.textContent = hmText(Date.now() - Math.max(live.s, dayStart(t)));
    renderMeta();
  }, 1000);
}

/** 다른 곳(타이머 창)에서 오늘로 열기 */
export function showToday() { st.mode = 'day'; st.day = today(); st.adding = false; kv.set('sp-study-mode', 'day'); }
