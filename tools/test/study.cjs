// 순공 시간 점검: 타이머 → 구간, 새벽 5시 경계, 합치기, 무대 표시, 공부 기록(일·주·월), 과목, 서버 맞추기.
// 사이트 판(8791)을 먼저 띄워 둔다(README "시험" 절).   node tools/test/study.cjs
// 실제 기록(study/log.json)은 건드리지 않는다: 저장 계정 파일(s.bin)을 막고 이 기기에서만 적은 뒤,
// 서버 맞추기는 시험용 줄(study/test-e2e.json)로 하고 처음과 끝에 비운다(이 계정은 줄을 지울 권한이 없어 빈 줄로 남는다). 사진은 %TEMP%\study-player-shots\study-*.png
const os = require('os');
const fs = require('fs');
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const out = path.join(os.tmpdir(), 'study-player-shots');
fs.mkdirSync(out, { recursive: true });
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt'); // 출력 금지
const TEST_PATH = 'study/test-e2e.json';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const shot = (page, name) => page.screenshot({ path: path.join(out, `study-${name}.png`) });

async function open(ctx, { blockStore = true } = {}) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/s\.bin|ERR_FAILED|net::|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && !/s\.bin|api\/ping/.test(r.url())) errors.push(`${r.status()} ${r.url().replace(SITE, '')}`); });
  if (blockStore) await page.route('**/music/p/s.bin*', (r) => r.abort());
  await page.goto(SITE);
  await page.waitForSelector('.lock input[type=password], #home .mix', { timeout: 30000 });
  if (await page.$('.lock')) {
    await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim());
    await page.click('.lock-btn');
  }
  await page.waitForSelector('#home .mix', { timeout: 30000 });
  await page.waitForFunction(() => window.__sp?.study);
  return { page, errors };
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1320, height: 820 } });
  const { page, errors } = await open(ctx);

  // ── 날짜 계산(새벽 5시) ──
  const dates = await ev(page, async () => {
    const m = await import('./js/study.js');
    const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
    return {
      a: m.dayOf(at(2026, 12, 12, 4, 59)), b: m.dayOf(at(2026, 12, 12, 5, 0)), c: m.weekOf('2026-12-13'), d: m.weekOf('2026-12-07'),
      hm: m.hm(3723000, true), txt: m.hmText(3723000), txt2: m.hmText(45 * 60000),
    };
  });
  ok(dates.a === '2026-12-11' && dates.b === '2026-12-12', `새벽 4:59는 전날, 5:00부터 그날 (${dates.a}, ${dates.b})`);
  ok(dates.c === '2026-12-07' && dates.d === '2026-12-07', `주는 월요일부터 (${dates.c})`);
  ok(dates.hm === '1:02:03' && dates.txt === '1시간 2분' && dates.txt2 === '45분', `시간 글자 ${dates.hm} · ${dates.txt} · ${dates.txt2}`);

  // ── 과목 없이: 타이머 집중 → 구간 ──
  await page.click('.nav-btn[data-tab="study"]');
  ok(await ev(page, () => !document.querySelector('#pane-study').hidden && !!document.querySelector('#tm-toggle') && !!document.querySelector('.sv-hero')), '공부 판에 타이머와 기록이 함께');
  ok(await ev(page, () => !document.querySelector('#study-hud').hidden && document.querySelector('#sh-time').textContent === '0:00:00'), '무대 위 순공 0:00:00');
  ok(await ev(page, () => document.querySelector('#pomo-sub').hidden), '과목이 없으면 과목 고르기 숨김');
  await ev(page, () => { window.__sp.timers.start(); window.__sp.store.s.pomodoro.seg.s -= 10 * 60000; });
  await page.waitForTimeout(700);
  const live = await ev(page, () => ({ hud: document.querySelector('#sh-time').textContent, cls: document.querySelector('#study-hud').className, sub: document.querySelector('#sh-sub').textContent }));
  ok(/^0:10:0\d$/.test(live.hud) && live.cls.includes('live') && live.sub === '', `집중 중 무대 표시 ${live.hud} (${live.sub})`);
  await ev(page, () => window.__sp.timers.pause());
  const segs1 = await ev(page, () => window.__sp.study.all(false).map((x) => ({ d: x.e - x.s, sub: x.sub, src: x.src })));
  ok(segs1.length === 1 && Math.abs(segs1[0].d - 600000) < 3000 && segs1[0].sub === null, `일시정지 → 구간 1개 ${Math.round(segs1[0]?.d / 1000)}초, 과목 없음`);
  await ev(page, () => { window.__sp.timers.start(); });
  await page.waitForTimeout(300);
  await ev(page, () => window.__sp.timers.reset());
  ok(await ev(page, () => window.__sp.study.all(false).length) === 1, '10초 안 되는 구간은 버림');

  // ── 과목: 설정 → 공부 ──
  await page.click('#btn-settings');
  await page.click('.tabs button[data-k="study"]');
  for (const n of ['국어', '수학', '영어']) {
    await page.fill('.dlg-body input[placeholder="새 과목 이름"]', n);
    await page.keyboard.press('Enter');
  }
  ok(await ev(page, () => document.querySelectorAll('.sub-list > div').length) === 3, '과목 3개 더함');
  await page.fill('.dlg-body input[type=number]', '4');
  await page.dispatchEvent('.dlg-body input[type=number]', 'change');
  ok(await ev(page, () => window.__sp.study.goal) === 240, '하루 목표 4시간');
  await shot(page, 'settings');
  await page.click('.sub-list > div:nth-child(3) .text-btn'); // 영어 빼기
  ok(await ev(page, () => window.__sp.study.subjects().length === 2 && window.__sp.study.subjects(true).length === 3), '과목 빼기(지난 기록용으로 남김)');
  await page.keyboard.press('Escape');

  // ── 과목 바꾸기: 집중 중 바꾸면 구간이 나뉜다 ──
  const ids = await ev(page, () => window.__sp.study.subjects().map((x) => x.id));
  ok(await ev(page, () => !document.querySelector('#pomo-sub').hidden && document.querySelector('#pomo-sub').options.length === 4), '과목이 생기면 타이머 상자에 과목 고르기(없음 + 2 + 편집)');
  await ev(page, () => { window.__sp.store.s.ui.pomoVisible = true; window.__sp.timers.emit('change'); });
  await page.selectOption('#pomo-sub', ids[0]);
  ok(await ev(page, () => window.__sp.store.s.pomodoro.subject) === ids[0], '타이머 상자에서 과목 고름');
  await ev(page, () => { window.__sp.timers.start(); window.__sp.store.s.pomodoro.seg.s -= 30 * 60000; });
  await ev(page, (id) => { window.__sp.timers.setSubject(id); window.__sp.store.s.pomodoro.seg.s -= 20 * 60000; }, ids[1]);
  await page.waitForTimeout(400);
  ok(await ev(page, () => document.querySelector('#sh-sub').textContent) === '수학', '무대 표시에 지금 과목');
  await ev(page, () => window.__sp.timers.pause());
  ok(await ev(page, () => window.__sp.study.all(false).length) === 3, '과목을 바꾸면 구간이 나뉨(3개)');

  // ── 새벽 5시 경계에서 자르기 + 합계 ──
  const clip = await ev(page, async () => {
    const m = await import('./js/study.js');
    const S = window.__sp.study;
    const y = m.addDays(m.today(), -1);
    const [Y, M, D] = y.split('-').map(Number);
    const id = S.addSeg(new Date(Y, M - 1, D, 4, 0).getTime(), new Date(Y, M - 1, D, 6, 0).getTime(), null, 'manual'); // 어제 4시~6시
    const r = { before: S.total(m.addDays(y, -1)), day: S.total(y) };
    S.delSeg(id);
    r.after = S.total(y);
    return r;
  });
  ok(clip.before === 3600e3 && clip.day === 3600e3 && clip.after === 0, `밤을 넘긴 구간은 5시에서 나뉨(그 전날 ${clip.before / 60000}분, 그날 ${clip.day / 60000}분), 지우면 0`);

  // ── 합치기 규칙 ──
  const mg = await ev(page, async () => {
    const { mergeData } = await import('./js/study.js');
    const L = { segs: { a: { s: 1, e: 2, m: 5 }, b: { s: 1, e: 9, m: 1 } }, cfg: { subjects: [{ id: 'x', name: 'L' }], upd: 10 } };
    const R = { segs: { a: { s: 1, e: 3, m: 4 }, b: { s: 1, e: 8, m: 2 }, c: { s: 5, e: 6, m: 1 } }, cfg: { subjects: [{ id: 'x', name: 'R' }], upd: 20 } };
    const r = mergeData(L, R);
    return { a: r.segs.a.e, b: r.segs.b.e, c: !!r.segs.c, cfg: r.cfg.subjects[0].name, changed: r.changed };
  });
  ok(mg.a === 2 && mg.b === 8 && mg.c && mg.cfg === 'R' && mg.changed, '합치기: 구간은 늦게 고친 쪽, 설정은 upd가 늦은 쪽');

  // ── 지난 2주 기록을 넣고 공부 기록 보기 ──
  await ev(page, async () => {
    const m = await import('./js/study.js');
    const S = window.__sp.study;
    const subs = S.subjects(true).map((x) => x.id);
    let k = 7;
    for (let back = 1; back <= 20; back++) {
      const day = m.addDays(m.today(), -back);
      if (back % 6 === 0) continue; // 쉰 날
      const a = m.dayStart(day);
      for (let j = 0; j < 3; j++) {
        k = (k * 1103515245 + 12345) % 2147483648;
        const st = a + (4 + j * 4) * 3600e3 + (k % 60) * 60000, len = (35 + (k % 90)) * 60000;
        S.addSeg(st, st + len, j === 2 ? null : subs[(back + j) % subs.length], 'manual');
      }
    }
  });
  await page.waitForSelector('#study-view:not([hidden]) .sv-hero');
  const day = await ev(page, () => ({ segs: document.querySelectorAll('.sv-tl-seg').length, rows: document.querySelectorAll('.sv-seg').length, subs: document.querySelectorAll('.sv-sub').length, total: document.querySelector('.sv-total-n').textContent, meta: document.querySelector('#study-meta').textContent }));
  ok(day.segs === 3 && day.rows === 3 && day.subs === 3 && day.total === '1:00', `일: 띠 ${day.segs}, 구간 ${day.rows}, 과목 ${day.subs}, 합계 ${day.total}`);
  ok(/이 기기에만 저장/.test(day.meta), `머리 줄: ${day.meta}`);
  await page.hover('.sv-tl-seg >> nth=-1');
  await page.waitForTimeout(100);
  ok(await ev(page, () => { const t = document.querySelector('.sv-tip'); return !t.hidden && /–/.test(t.textContent); }), '띠에 마우스를 올리면 시각·과목 풍선');
  await shot(page, 'day');
  // 지우기 → 되돌리기
  await page.click('.sv-seg:not(.live) .icon-btn');
  ok(await ev(page, () => document.querySelectorAll('.sv-seg').length) === 2, '구간 지우기');
  await page.click('#toast button');
  ok(await ev(page, () => document.querySelectorAll('.sv-seg').length) === 3, '되돌리기');
  // 직접 더하기
  await page.click('.sv-sec .sv-h .text-btn');
  const hm0 = await ev(page, () => { const d = new Date(Date.now() - 3 * 3600e3); return d.getHours() >= 5 ? `${String(d.getHours()).padStart(2, '0')}:00` : null; });
  if (hm0) {
    const h1 = `${String(Number(hm0.slice(0, 2)) + 1).padStart(2, '0')}:00`;
    await page.fill('.sv-add input[type=time] >> nth=0', hm0);
    await page.fill('.sv-add input[type=time] >> nth=1', h1);
    await page.click('.sv-add .btn.primary');
    const r = await ev(page, () => ({ n: document.querySelectorAll('.sv-seg').length, src: !!document.querySelector('.sv-seg-src') }));
    ok(r.n === 4 && r.src || /겹칩니다/.test(await ev(page, () => document.querySelector('#toast').textContent)), `직접 더하기(${hm0}–${h1})`);
  }
  // 어제로
  await page.click('.sv-prev');
  ok(await ev(page, () => document.querySelectorAll('.sv-tl-seg').length) === 3, '어제: 띠 3개');
  await shot(page, 'yesterday');
  // 주
  await page.click('.sv-modes button:nth-child(2)');
  const wk = await ev(page, () => ({ cols: document.querySelectorAll('.sv-wcol').length, bars: document.querySelectorAll('.sv-wbar').length, goal: !!document.querySelector('.sv-wgoal'), label: document.querySelector('.sv-label').textContent }));
  ok(wk.cols === 7 && wk.bars >= 1 && wk.goal, `주: ${wk.label}, 막대 ${wk.bars}, 목표 선`);
  await shot(page, 'week');
  await page.click('.sv-prev');
  ok(await ev(page, () => document.querySelectorAll('.sv-wbar').length) >= 5, '지난주 막대');
  // 월
  await page.click('.sv-modes button:nth-child(3)');
  const mo = await ev(page, () => ({ cells: document.querySelectorAll('.sv-cell').length, lit: document.querySelectorAll('.sv-cell.lv1, .sv-cell.lv2, .sv-cell.lv3, .sv-cell.lv4').length, label: document.querySelector('.sv-label').textContent }));
  ok(mo.cells >= 28 && mo.lit >= 5, `월: ${mo.label}, 칸 ${mo.cells}, 공부한 날 ${mo.lit}`);
  await shot(page, 'month');
  await page.click('.sv-cell.lv1, .sv-cell.lv2, .sv-cell.lv3, .sv-cell.lv4 >> nth=0');
  ok(await ev(page, () => document.querySelector('.sv-modes .on').textContent) === '일', '달력 칸을 누르면 그날로');
  await page.click('.sv-nav .text-btn');

  // ── 무대 표시 크기·끄기 ──
  await shot(page, 'pane');
  await ev(page, () => { const r = document.querySelector('#hud-size'); r.value = '2'; r.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(150);
  const big = await ev(page, () => parseFloat(getComputedStyle(document.querySelector('#sh-time')).fontSize));
  ok(Math.abs(big - 68) < 1, `크기 200% → 글자 ${big}px`);
  await shot(page, 'hud-big');
  await page.click('#hud-on');
  ok(await ev(page, () => document.querySelector('#study-hud').hidden), '무대 표시 끄기');
  await page.click('#hud-on');
  await ev(page, () => { const r = document.querySelector('#hud-size'); r.value = '1'; r.dispatchEvent(new Event('input')); });
  await page.keyboard.press('Escape');

  // ── 앱을 닫은 사이 집중 시간이 지나도 계속 세고, 다시 열면 쉴지 묻는다(2026-12-23 요구: 쉰다고 할 때까지 카운트) ──
  const n0 = await ev(page, () => window.__sp.study.all(false).length);
  await ev(page, () => { window.__sp.timers.reset(); window.__sp.timers.start(); window.__sp.timers.ready = false; const p = window.__sp.store.s.pomodoro; p.seg.s -= 30 * 60000; p.endsAt = Date.now() - 5.5 * 60000; window.__sp.store.save(); window.__sp.store.save.flush?.(); });
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForFunction(() => window.__sp?.study);
  await page.waitForSelector('#ask:not([hidden])', { timeout: 8000 });
  await page.waitForTimeout(600);
  const re = await ev(page, () => ({ phase: window.__sp.store.s.pomodoro.phase, run: window.__sp.store.s.pomodoro.running, live: window.__sp.study.live(), trim: document.querySelector('#ask-trim').hidden, t: document.querySelector('#pomo-time').textContent }));
  ok(re.phase === 'focus' && re.run && Date.now() - re.live.s > 29 * 60000 && !re.trim && /^\+5:3/.test(re.t), `다시 열면 계속 세는 중이고 쉴지 물음(${re.t})`);
  await shot(page, 'ask');
  await page.click('#ask-keep');
  await page.waitForTimeout(400);
  const kp = await ev(page, () => ({ ask: document.querySelector('#ask').hidden, left: window.__sp.timers.left(), live: window.__sp.study.live(), n: window.__sp.study.all(false).length }));
  ok(kp.ask && kp.left > 24 * 60000 && Date.now() - kp.live.s > 29 * 60000 && kp.n === n0, '계속 집중: 물음이 닫히고 구간은 이어짐');
  await ev(page, () => { window.__sp.store.s.pomodoro.endsAt = Date.now() + 300; });
  await page.waitForSelector('#ask:not([hidden])', { timeout: 5000 });
  await page.waitForTimeout(1500);
  ok(await ev(page, () => window.__sp.store.s.pomodoro.phase === 'focus' && window.__sp.timers.over() > 1000), '묻는 동안 저절로 쉬지 않고 계속 셈');
  await page.click('#ask-rest');
  await page.waitForTimeout(300);
  const rs = await ev(page, () => { const a = window.__sp.study.all(false).sort((p, q) => q.m - p.m)[0]; return { phase: window.__sp.store.s.pomodoro.phase, d: a.e - a.s, n: window.__sp.study.all(false).length }; });
  ok(rs.phase !== 'focus' && rs.phase !== 'idle' && rs.n === n0 + 1 && rs.d > 30 * 60000, `쉬기를 누른 때까지 적음(${Math.round(rs.d / 60000)}분) → ${rs.phase}`);
  // 지난 시간 빼고 쉬기
  await ev(page, () => { const T = window.__sp.timers; T.reset(); T.start(); const p = window.__sp.store.s.pomodoro; p.seg.s -= 40 * 60000; p.endsAt = Date.now() - 15 * 60000; });
  await page.waitForSelector('#ask-trim:not([hidden])', { timeout: 5000 });
  await page.click('#ask-trim');
  await page.waitForTimeout(300);
  const tr = await ev(page, () => { const a = window.__sp.study.all(false).sort((p, q) => q.m - p.m)[0]; return a.e - a.s; });
  ok(Math.abs(tr - 25 * 60000) < 5000, `지난 시간 빼고 쉬기: ${Math.round(tr / 60000)}분만 적음`);
  await ev(page, () => window.__sp.timers.reset());

  // 좁은 화면(세로 iPad)
  await ev(page, () => window.__sp.setTab('study'));
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForTimeout(400);
  await shot(page, 'ipad-portrait');
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.click('.sv-modes button:nth-child(1)');
  await page.waitForTimeout(300);
  await shot(page, 'ipad-landscape');
  ok(!errors.length, `화면 오류 없음${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);

  // ── 서버 맞추기(시험용 줄) — 두 기기 ──
  // 시험용 줄 비우기(로그인부터 이 화면 안에서 — 계정 정보는 밖으로 꺼내지 않는다)
  const emptyRow = (pg) => ev(pg, async (p) => {
    const c = await (await import('./js/private.js')).studyStore();
    if (!c) return 'no-store';
    const tok = await (await fetch(`${c.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: c.anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: c.email, password: c.password }) })).json();
    const H = { apikey: c.anon, Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' };
    const q = `${c.url}/rest/v1/user_files?user_id=eq.${c.uid}&path=eq.${encodeURIComponent(p)}`;
    const rows = await (await fetch(`${q}&select=ver`, { headers: H })).json();
    if (!rows.length) return 'none';
    const r = await fetch(q, { method: 'PATCH', headers: H, body: JSON.stringify({ data: { v: 1, segs: {}, cfg: { subjects: [], goal: 0, upd: 0 } }, ver: rows[0].ver + 1 }) });
    return r.ok ? 'emptied' : `err ${r.status}`;
  }, TEST_PATH);
  const remote = async (pg, reset = false) => {
    await pg.unroute('**/music/p/s.bin*');
    if (reset) console.log(`      시험용 줄 처음 상태: ${await emptyRow(pg)}`);
    return ev(pg, async (p) => {
      const c = await (await import('./js/private.js')).studyStore();
      if (!c) return false;
      window.__sp.study.setRemote({ ...c, path: p });
      return true;
    }, TEST_PATH);
  };
  const waitSync = (pg) => pg.waitForFunction(() => window.__sp.study.sy.state !== 'busy' && window.__sp.study.sy.last > 0, null, { timeout: 30000 });
  ok(await remote(page, true), '저장 계정(s.bin)을 비밀번호로 풂');
  await waitSync(page);
  const s1 = await ev(page, () => ({ st: window.__sp.study.sy.state, err: window.__sp.study.sy.err, n: window.__sp.study.all(false).length }));
  ok(s1.st === 'ok', `기기 1 → 서버 (${s1.st}${s1.err ? ` ${s1.err}` : ''}, 구간 ${s1.n})`);
  const ctx2 = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const dev2 = await open(ctx2);
  ok(await remote(dev2.page), '기기 2도 풂');
  await waitSync(dev2.page);
  const s2 = await ev(dev2.page, () => ({ n: window.__sp.study.all(false).length, subs: window.__sp.study.subjects(true).length, goal: window.__sp.study.goal }));
  ok(s2.n === s1.n && s2.subs === 3 && s2.goal === 240, `기기 2가 기록·과목·목표를 받음 (구간 ${s2.n}, 과목 ${s2.subs}, 목표 ${s2.goal}분)`);
  // 기기 2에서 더하고 지우기 → 기기 1이 받음
  await ev(dev2.page, () => { const S = window.__sp.study; const a = S.all(false)[0]; S.delSeg(a.id); S.addSeg(Date.now() - 50 * 60000, Date.now() - 20 * 60000, null, 'manual'); });
  await dev2.page.waitForFunction(() => window.__sp.study.sy.state === 'ok' && window.__sp.study.sy.last > Date.now() - 4000, null, { timeout: 30000 });
  await ev(page, () => window.__sp.study.syncNow());
  await page.waitForFunction(() => window.__sp.study.sy.state === 'ok' && !window.__sp.study.sy.busy, null, { timeout: 30000 });
  const s3 = await ev(page, () => window.__sp.study.all(false).length);
  ok(s3 === s1.n, `기기 2의 지우기·더하기가 기기 1에 (구간 ${s3})`);
  const e2 = await emptyRow(page);
  ok(e2 === 'emptied', `시험용 줄 비움 (${e2})`);
  ok(!dev2.errors.length, `기기 2 화면 오류 없음${dev2.errors.length ? `: ${dev2.errors.slice(0, 3).join(' | ')}` : ''}`);

  await browser.close();
  console.log(fails ? `\n${fails}개 실패` : '\n모두 통과');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
