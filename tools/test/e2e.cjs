// 기능 점검 + 화면 사진. 서버 판(8790)과 사이트 판(8791)을 먼저 띄워 둔다(README "시험" 절).
//   node tools/test/e2e.cjs            (사이트 주소를 바꾸려면 SP_SITE=https://seokhyeonleemed.github.io/music/)
// 사진은 %TEMP%\study-player-shots 에 남는다.
const os = require('os');
const fs = require('fs');
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const out = path.join(os.tmpdir(), 'study-player-shots');
fs.mkdirSync(out, { recursive: true });
const MUSIC = process.env.SP_MUSIC || path.join(os.homedir(), 'Music', '공부용', 'The Best of Classical Piano');
const SERVER = process.env.SP_SERVER || 'http://127.0.0.1:8790/';
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };
const sp = (page, fn, arg) => page.evaluate(fn, arg);
// 비밀번호(General Assistant와 같음, 출력 금지): 잠금 화면이 뜨면 넣는다
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
async function unlock(page) {
  await page.waitForSelector('.lock input[type=password], #home .mix', { timeout: 30000 });
  if (!(await page.$('.lock'))) return false;
  await page.fill('.lock input[type=password]', 'wrong-password');
  await page.click('.lock-btn');
  await page.waitForFunction(() => document.querySelector('.lock-err')?.textContent, null, { timeout: 30000 });
  ok(true, '틀린 비밀번호는 막음');
  await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim());
  await page.click('.lock-btn');
  return true;
}
const LIB = '.link[data-view="library"]';
const home = async (page) => { await page.waitForFunction(() => window.__sp?.list, null, { timeout: 60000 }); await sp(page, () => { window.__sp.setTab('music'); window.__sp.list.setView('home'); }); await page.waitForSelector('#home .mix'); };
const library = async (page) => { await home(page); await page.click(LIB); await page.waitForSelector('#rows .row'); };
const pl = (page, name) => sp(page, (n) => window.__sp.store.s.playlists.find((p) => p.name === n), name);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

  // ═════ 서버 판 ═════
  if (!process.env.SKIP_SERVER) {
    const ctx = await browser.newContext({ viewport: { width: 1320, height: 820 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(SERVER);
    await unlock(page);
    await library(page);
    const lib = await sp(page, () => {
      const ts = [...window.__sp.store.tracks.values()];
      return { all: ts.length, local: ts.filter((t) => t.source === 'local').length, builtin: ts.filter((t) => t.source === 'builtin').length, rows: document.querySelectorAll('#rows .row').length };
    });
    ok(lib.local === 26 && lib.builtin > 0 && lib.rows === lib.all, `서버 판: 기본 곡 ${lib.builtin} + 내 폴더 ${lib.local} = 목록 ${lib.rows}`);
    ok(await sp(page, () => document.documentElement.dataset.backend === 'server'), '서버 판으로 감지');
    await home(page);
    const mix = await sp(page, () => { const { store } = window.__sp, M = store.mixes(), T = (id) => store.tracks.get(id), in_ = new Set(M.flatMap((m) => m.ids)); const g = (id) => M.find((m) => m.id === id)?.ids.map(T) || [];
      return { names: M.map((m) => `${m.name} ${m.ids.length}`), lost: [...store.tracks.keys()].filter((id) => !in_.has(id)).length, dup: M.some((m) => new Set(m.ids).size !== m.ids.length), jazz: g('jazz').length, carol: g('carol').length, mixed: g('jazz').filter((t) => t.category === 'christmas').length, calm: g('calm').some((t) => t.category === 'christmas') }; });
    ok(mix.lost === 0 && !mix.dup, `믹스: ${mix.names.join(', ')} (어디에도 안 든 곡 ${mix.lost})`);
    // 사용자 요구: 크리스마스 캐롤은 재즈풍이어도 재즈에 넣지 않는다
    ok(mix.carol > 0 && !mix.mixed && !mix.calm, `캐롤 ${mix.carol}곡은 캐롤에만(재즈에 ${mix.mixed})`);
    ok(await sp(page, () => window.__sp.store.s.playlists.length === 0), '플레이리스트는 비어 있음(기본 묶음은 믹스)');
    await library(page);

    // 재생(기본 곡)
    await page.dblclick('#rows .row:nth-child(1)');
    await page.waitForTimeout(1500);
    const t1 = await sp(page, () => window.__sp.player.time);
    await page.waitForTimeout(1000);
    const t2 = await sp(page, () => window.__sp.player.time);
    ok(t2 > t1 && await sp(page, () => window.__sp.player.playing), `기본 곡 재생, 시간 증가 (${t1.toFixed(2)} → ${t2.toFixed(2)})`);
    await page.screenshot({ path: `${out}/s1-turntable.png` });
    const id2 = await page.getAttribute('#rows .row:nth-child(2)', 'data-id');
    const id1 = await page.getAttribute('#rows .row:nth-child(1)', 'data-id');
    await page.click('#btn-next');
    await page.waitForTimeout(400);
    ok(await sp(page, (i) => window.__sp.player.cur === i, id2), '다음 곡 → 둘째 줄');
    await page.click('#btn-prev');
    await page.waitForTimeout(400);
    ok(await sp(page, (i) => window.__sp.player.cur === i, id1), '이전 곡 → 첫째 줄');
    const box = await page.locator('#seek').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(400);
    const half = await sp(page, () => window.__sp.player.time / window.__sp.player.duration);
    ok(Math.abs(half - 0.5) < 0.03, `탐색 막대 가운데 → ${(half * 100).toFixed(1)}% (기본 곡도 Range로 탐색)`);

    // 셔플·반복
    await page.click('#btn-shuffle');
    ok(await sp(page, () => window.__sp.store.s.shuffle && window.__sp.store.s.playback.order[0] === window.__sp.store.s.playback.list.indexOf(window.__sp.player.cur)), '셔플 켜면 지금 곡이 순서 맨 앞');
    await page.click('#btn-shuffle');
    await page.click('#btn-repeat');
    ok(await sp(page, () => window.__sp.store.s.repeat === 'one'), '반복: 전체 → 한 곡');
    await page.click('#btn-repeat');
    await page.click('#btn-repeat');

    // 클래식 믹스 → 피아노만 재생
    await home(page);
    await page.click('.mix[data-mix="classical"] .mix-open');
    await page.click('#filters button:has-text("피아노")');
    await page.waitForTimeout(200);
    ok(await sp(page, () => { const r = [...document.querySelectorAll('#rows .row')]; return r.length > 0 && r.every((x) => window.__sp.store.tracks.get(x.dataset.id).category === 'piano'); }), '클래식에서 피아노만 보기');
    await page.click('#btn-play-all');
    await page.waitForTimeout(400);
    ok(await sp(page, () => window.__sp.store.s.playback.ctx.type === 'mix' && window.__sp.store.s.playback.list.every((id) => window.__sp.store.tracks.get(id).category === 'piano')), '피아노 곡만 이어서 재생');
    await home(page);

    // 플레이리스트
    await page.click('#btn-new-playlist');
    await page.waitForTimeout(200);
    await page.keyboard.type('시험 목록');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    ok(!!(await pl(page, '시험 목록')), '새 플레이리스트 이름: 시험 목록');
    await library(page);
    await page.click('#rows .row:nth-child(4)');
    await page.click('#rows .row:nth-child(6)', { modifiers: ['Shift'] });
    await page.click('#rows .row:nth-child(6)', { button: 'right' });
    await page.click('#menu button:has-text("플레이리스트에 추가")');
    await page.click('#menu button:has-text("시험 목록")');
    ok((await pl(page, '시험 목록')).trackIds.length === 3, '오른쪽 클릭으로 3곡 추가');
    await page.click('#rows .row:nth-child(10)');
    await page.click('#rows .row:nth-child(10)', { button: 'right' });
    await page.click('#menu button:has-text("플레이리스트에 추가")');
    await page.click('#menu button:has-text("시험 목록")');
    await page.waitForTimeout(200);
    ok((await pl(page, '시험 목록')).trackIds.length === 4, '1곡 더 추가');
    await home(page);
    await page.click('#home-playlists .link:has-text("시험 목록")');
    await page.waitForTimeout(200);
    const before = (await pl(page, '시험 목록')).trackIds;
    const last = await page.locator('#rows .row:nth-child(4)').boundingBox();
    await page.locator('#rows .row:nth-child(1)').dragTo(page.locator('#rows .row:nth-child(4)'), { targetPosition: { x: 50, y: last.height - 6 } });
    await page.waitForTimeout(200);
    const after = (await pl(page, '시험 목록')).trackIds;
    ok(after[3] === before[0] && after[0] === before[1], '끌어서 순서 바꾸기');
    await page.click('#rows .row:nth-child(1)');
    await page.keyboard.press('Delete');
    await page.waitForTimeout(150);
    ok((await pl(page, '시험 목록')).trackIds.length === 3, 'Delete로 빼기');
    await page.click('#toast button');
    await page.waitForTimeout(150);
    ok((await pl(page, '시험 목록')).trackIds.length === 4, '되돌리기');

    // 대기열
    await library(page);
    const qid = await page.getAttribute('#rows .row:nth-child(20)', 'data-id');
    await page.click('#rows .row:nth-child(20)', { button: 'right' });
    await page.click('#menu button:has-text("다음에 재생")');
    await page.click('#btn-queue');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/s2-queue.png` });
    await page.click('#btn-next');
    await page.waitForTimeout(300);
    ok(await sp(page, (i) => window.__sp.player.cur === i && window.__sp.store.s.playback.fromQueue, qid), '다음 곡 = 대기열 곡');
    await page.click('#queue-close');
    await page.click('#btn-fav');
    ok(await sp(page, () => window.__sp.store.s.favorites.length === 1), '즐겨찾기 추가');

    // 집중 타이머: 시작해도 음악은 저절로 켜지지 않는다
    if (await sp(page, () => window.__sp.player.playing)) await page.click('#btn-play');
    await page.waitForTimeout(300);
    await page.keyboard.press('p');
    await page.waitForTimeout(600);
    ok(await sp(page, () => window.__sp.store.s.pomodoro.phase === 'focus' && window.__sp.store.s.pomodoro.running && !window.__sp.player.playing), '집중 타이머 시작: 음악은 저절로 켜지지 않음');
    await page.click('#btn-play');
    await page.waitForTimeout(300);
    await page.click('#pomo-skip');
    await page.waitForTimeout(600);
    ok(await sp(page, () => window.__sp.store.s.pomodoro.phase === 'short' && !window.__sp.player.playing), '쉬기 → 휴식, 음악 멈춤');
    await page.click('#pomo-skip');
    await page.waitForTimeout(600);
    ok(await sp(page, () => window.__sp.store.s.pomodoro.phase === 'focus' && window.__sp.player.playing), '휴식 끝 → 집중, 음악 다시');
    // 휴식 중에 직접 틀었다 멈췄으면 다음 집중에도 그대로 멈춰 있다
    await page.click('#pomo-skip');
    await page.waitForTimeout(600);
    await page.click('#btn-play');
    await page.waitForTimeout(400);
    await page.click('#btn-play');
    await page.waitForTimeout(400);
    await page.click('#pomo-skip');
    await page.waitForTimeout(600);
    ok(await sp(page, () => window.__sp.store.s.pomodoro.phase === 'focus' && !window.__sp.player.playing), '휴식 중 직접 멈춘 음악은 집중 때 저절로 켜지지 않음');
    await page.click('#btn-play');
    await page.waitForTimeout(300);
    await sp(page, () => window.__sp.timers.reset());

    await sp(page, () => window.__sp.pickStage('turntable'));
    // 배경 소리 → 풍경 테마 자동 전환 → 끄면 되돌아옴
    await page.click('.nav-btn[data-tab="sound"]');
    await page.click('.amb-tile[data-id="rain"]');
    await page.waitForFunction(() => window.__sp && document.querySelector('.amb-tile[data-id="rain"]').classList.contains('on') && !document.querySelector('.amb-tile[data-id="rain"]').classList.contains('loading'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    ok(await sp(page, () => window.__sp.store.s.settings.theme === 'scene' && window.__sp.store.s.settings.scene.view === 'mix'), '빗소리 켜면 소리 풍경으로');
    await page.screenshot({ path: `${out}/s3-scene-rain.png` });
    await page.click('.amb-tile[data-id="rain"]');
    await page.waitForTimeout(300);
    ok(await sp(page, () => window.__sp.store.s.settings.theme === 'turntable'), '끄면 원래 무대로');
    await page.keyboard.press('Escape');

    // 기본 곡 정보 창
    await library(page);
    await page.click('#rows .row:nth-child(1)', { button: 'right' });
    await page.click('#menu button:has-text("곡 정보")');
    await page.waitForTimeout(200);
    ok((await page.textContent('#dialog')).includes('라이선스'), '기본 곡 정보 창에 라이선스·출처');
    await page.screenshot({ path: `${out}/s4-builtin-info.png` });
    await page.keyboard.press('Escape');

    await sp(page, () => window.__sp.store.save.flush());
    await page.waitForTimeout(600);
    await page.reload();
    await page.waitForFunction(() => window.__sp?.store.s.playlists.length);
    ok(!!(await pl(page, '시험 목록')), '다시 열어도 플레이리스트 유지');
    console.log('서버 판 콘솔 오류:', errors.length ? errors : '없음');
    await ctx.close();
  }

  // ═════ 사이트 판 ═════
  {
    const ctx = await browser.newContext({ viewport: { width: 1320, height: 820 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/404|s\.bin|ERR_FAILED/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.route('**/music/p/s.bin*', (r) => r.abort()); // 실제 순공 기록은 건드리지 않는다
    await page.goto(SITE);
    const hadLock = await unlock(page);
    await library(page);
    ok(await sp(page, () => document.documentElement.dataset.backend === 'browser'), '사이트 판으로 감지');
    if (hadLock) { // 내 곡: 목록이 풀리고, 암호문을 받아 풀어 재생되고, 다음 곡을 미리 풀어 둔다
      const mine = await sp(page, () => [...window.__sp.store.tracks.values()].filter((t) => t.source === 'private').map((t) => t.id));
      ok(mine.length > 0, `내 곡 ${mine.length}곡이 풀림`);
      await sp(page, (ids) => window.__sp.player.playList({ kind: 'test' }, ids, 0, { shuffle: false }), mine);
      await page.waitForFunction(() => window.__sp.player.audio.currentTime > 1.5, null, { timeout: 30000 }).catch(() => {});
      ok(await sp(page, () => window.__sp.player.audio.currentTime > 1.5 && window.__sp.player.audio.src.startsWith('blob:')), '내 곡 재생(blob)');
      await page.waitForTimeout(3000);
      const before = await sp(page, () => window.__sp.player.audio.src);
      const sync = await sp(page, () => { window.__sp.player.next(); return window.__sp.player.audio.src; });
      ok(sync !== before && sync.startsWith('blob:'), '다음 내 곡을 미리 풀어 두어 누른 순간 바뀜');
      await sp(page, () => window.__sp.player.pause());
    }
    const nb = await sp(page, () => window.__sp.store.libraryIds.length);
    ok(nb > 0, `사이트 판: 기본 곡 ${nb}곡이 바로 보임`);
    await page.dblclick('#rows .row:nth-child(1)');
    await page.waitForTimeout(2500);
    ok(await sp(page, () => window.__sp.player.playing && window.__sp.player.time > 0.5), '사이트 판: 기본 곡 재생');
    await page.screenshot({ path: `${out}/b1-site.png` });
    if (fs.existsSync(MUSIC)) {
      await page.setInputFiles('#dir-input', MUSIC);
      await page.waitForFunction((n) => window.__sp.store.libraryIds.length >= n + 26, nb, { timeout: 30000 });
      const meta = await sp(page, () => [...window.__sp.store.tracks.values()].filter((t) => t.source === 'local').map((t) => [t.title, t.composer, t.performer, t.category, t.duration]));
      ok(meta.length === 26 && meta.every((m) => m[0] && m[1] && m[2] && m[3] === 'piano' && m[4] > 30), '내 폴더 26곡: ID3 제목·작곡가·연주자·분류·길이');
    }
    console.log('사이트 판 콘솔 오류:', errors.length ? errors : '없음');
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
