// 기능 점검 + 화면 사진. 서버 판(8790)과 사이트 판(8791)을 먼저 띄워 둔다(README "시험" 절).
//   node tools/test/e2e.cjs
// 사진은 %TEMP%\study-player-shots 에 남는다.
const os = require('os');
const fs = require('fs');
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const out = path.join(os.tmpdir(), 'study-player-shots');
fs.mkdirSync(out, { recursive: true });
const MUSIC = process.env.SP_MUSIC || path.join(os.homedir(), 'Music', '공부용', 'The Best of Classical Piano');
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };
const sp = (page, fn) => page.evaluate(fn);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

  // ═════ 서버 판 ═════
  {
    const ctx = await browser.newContext({ viewport: { width: 1320, height: 820 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto('http://127.0.0.1:8790/');
    await page.waitForSelector('#rows .row');
    ok((await page.$$('#rows .row')).length === 26, '서버 판: 26곡 표시');
    ok(await sp(page, () => document.documentElement.dataset.backend === 'server'), '서버 판으로 감지');
    ok(await sp(page, () => window.__sp.store.s.playlists[0]?.name === '잔잔한 곡' && window.__sp.store.s.playlists[0].trackIds.length === 14), '처음 실행: "잔잔한 곡" 14곡');

    // 재생
    await page.dblclick('#rows .row:nth-child(1)');
    await page.waitForTimeout(1500);
    const t1 = await sp(page, () => window.__sp.player.time);
    await page.waitForTimeout(1000);
    const t2 = await sp(page, () => window.__sp.player.time);
    ok(t2 > t1 && await sp(page, () => window.__sp.player.playing), `재생 중 시간 증가 (${t1.toFixed(2)} → ${t2.toFixed(2)})`);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/s1-turntable.png` });

    // 다음/이전
    await page.click('#btn-next');
    await page.waitForTimeout(400);
    ok(await sp(page, () => window.__sp.player.track().trackNo === 2), '다음 곡 → 2번');
    await page.click('#btn-prev');
    await page.waitForTimeout(400);
    ok(await sp(page, () => window.__sp.player.track().trackNo === 1), '이전 곡 → 1번');

    // 탐색(막대 가운데 누르기)
    const box = await page.locator('#seek').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    const half = await sp(page, () => window.__sp.player.time / window.__sp.player.duration);
    ok(Math.abs(half - 0.5) < 0.03, `탐색 막대 가운데 → ${(half * 100).toFixed(1)}%`);

    // 셔플·반복
    await page.click('#btn-shuffle');
    ok(await sp(page, () => window.__sp.store.s.shuffle && window.__sp.store.s.playback.order[0] === 0), '셔플 켜면 지금 곡이 순서 맨 앞');
    await page.click('#btn-shuffle');
    await page.click('#btn-repeat');
    ok(await sp(page, () => window.__sp.store.s.repeat === 'one'), '반복: 전체 → 한 곡');
    await page.click('#btn-repeat');
    await page.click('#btn-repeat');
    ok(await sp(page, () => window.__sp.store.s.repeat === 'all'), '반복: 끔 → 전체');

    // 플레이리스트 만들기 + 이름 바꾸기
    await page.click('#btn-new-playlist');
    await page.waitForTimeout(200);
    await page.keyboard.type('시험 목록');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    ok(await sp(page, () => window.__sp.store.s.playlists.some((p) => p.name === '시험 목록')), '새 플레이리스트 이름: 시험 목록');
    // 보관함에서 세 곡 골라 오른쪽 클릭 → 플레이리스트에 추가
    await page.click('#nav-library .nav-item:nth-child(1)');
    await page.click('#rows .row:nth-child(4)');
    await page.click('#rows .row:nth-child(6)', { modifiers: ['Shift'] });
    await page.click('#rows .row:nth-child(6)', { button: 'right' });
    await page.click('#menu button:has-text("플레이리스트에 추가")');
    await page.click('#menu button:has-text("시험 목록")');
    const pl = await sp(page, () => window.__sp.store.s.playlists.find((p) => p.name === '시험 목록'));
    ok(pl.trackIds.length === 3, `오른쪽 클릭으로 3곡 추가 (${pl.trackIds.length})`);
    // 끌어서 왼쪽 플레이리스트에 놓기
    await page.click('#rows .row:nth-child(10)');
    await page.dragAndDrop('#rows .row:nth-child(10)', '#nav-playlists .nav-item:has-text("시험 목록")');
    await page.waitForTimeout(200);
    ok(await sp(page, () => window.__sp.store.s.playlists.find((p) => p.name === '시험 목록').trackIds.length === 4), '끌어 놓기로 1곡 더 추가');
    // 플레이리스트 보기 → 순서 바꾸기(첫 줄을 마지막 뒤로)
    await page.click('#nav-playlists .nav-item:has-text("시험 목록")');
    await page.waitForTimeout(200);
    const before = await sp(page, () => window.__sp.store.s.playlists.find((p) => p.name === '시험 목록').trackIds.slice());
    const last = await page.locator('#rows .row:nth-child(4)').boundingBox();
    await page.locator('#rows .row:nth-child(1)').dragTo(page.locator('#rows .row:nth-child(4)'), { targetPosition: { x: 50, y: last.height - 6 } });
    await page.waitForTimeout(200);
    const after = await sp(page, () => window.__sp.store.s.playlists.find((p) => p.name === '시험 목록').trackIds.slice());
    ok(after[3] === before[0] && after[0] === before[1], '끌어서 순서 바꾸기');
    // 빼기 + 되돌리기
    await page.click('#rows .row:nth-child(1)');
    await page.keyboard.press('Delete');
    await page.waitForTimeout(150);
    ok(await sp(page, () => window.__sp.store.s.playlists.find((p) => p.name === '시험 목록').trackIds.length === 3), 'Delete로 빼기');
    await page.click('#toast button');
    await page.waitForTimeout(150);
    ok(await sp(page, () => window.__sp.store.s.playlists.find((p) => p.name === '시험 목록').trackIds.length === 4), '되돌리기');
    // 플레이리스트 재생 → 컨텍스트
    await page.click('#btn-play-all');
    await page.waitForTimeout(400);
    ok(await sp(page, () => window.__sp.store.s.playback.ctx.type === 'playlist'), '플레이리스트 재생');
    // 다음에 재생 → 대기열
    await page.click('#nav-library .nav-item:nth-child(1)');
    await page.click('#rows .row:nth-child(20)', { button: 'right' });
    await page.click('#menu button:has-text("다음에 재생")');
    await page.click('#btn-queue');
    await page.waitForTimeout(200);
    ok((await page.textContent('#queue-body')).includes('Waltzes, Op. 64: No. 2'), '대기열에 "다음에 재생" 곡 표시');
    await page.screenshot({ path: `${out}/s2-queue.png` });
    await page.click('#btn-next');
    await page.waitForTimeout(300);
    ok(await sp(page, () => window.__sp.player.track().trackNo === 20 && window.__sp.store.s.playback.fromQueue), '다음 곡 = 대기열 곡');
    await page.click('#queue-close');

    // 즐겨찾기
    await page.click('#btn-fav');
    ok(await sp(page, () => window.__sp.store.s.favorites.length === 1), '즐겨찾기 추가');

    // 뽀모도로: P → 집중 시작, 건너뛰기 → 휴식 + 음악 일시정지
    await page.keyboard.press('p');
    await page.waitForTimeout(300);
    ok(await sp(page, () => window.__sp.store.s.pomodoro.phase === 'focus' && window.__sp.store.s.pomodoro.running), '뽀모도로 집중 시작');
    await page.screenshot({ path: `${out}/s3-pomodoro.png` });
    await page.click('#pomo-skip');
    await page.waitForTimeout(600);
    ok(await sp(page, () => window.__sp.store.s.pomodoro.phase === 'short' && !window.__sp.player.playing), '건너뛰기 → 짧은 휴식, 음악 멈춤');
    await page.click('#pomo-skip');
    await page.waitForTimeout(600);
    ok(await sp(page, () => window.__sp.store.s.pomodoro.phase === 'focus' && window.__sp.player.playing), '휴식 끝 → 집중, 음악 다시 재생');

    // 이퀄라이저·타이머 팝오버
    await page.click('#btn-eq');
    await page.selectOption('#pop-eq select', 'warm');
    ok(await sp(page, () => window.__sp.store.s.settings.eq.on && window.__sp.store.s.settings.eq.gains[0] === 3), '이퀄라이저 프리셋 적용');
    await page.screenshot({ path: `${out}/s4-eq.png` });
    await page.click('#btn-timer');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/s5-timer.png` });
    await page.keyboard.press('Escape');

    // 곡 정보 창
    await page.click('#rows .row:nth-child(2)', { button: 'right' });
    await page.click('#menu button:has-text("곡 정보")');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/s6-info.png` });
    await page.keyboard.press('Escape');

    // 설정(테마) · 카세트 · 모던(어둡게) · 집중 화면 · 좁은 창
    await page.click('#btn-theme');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/s7-settings.png` });
    await page.click('.theme-card:nth-child(2)');
    await page.waitForTimeout(200);
    await page.click('.tabs button:has-text("단축키")');
    await page.screenshot({ path: `${out}/s8-keys.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/s9-cassette.png` });
    await sp(page, () => { const s = window.__sp.store.s.settings; s.theme = 'modern'; s.modern.mode = 'dark'; });
    await page.click('#btn-theme');
    await page.click('.theme-card:nth-child(3)');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${out}/s10-modern-dark.png` });
    await sp(page, () => { window.__sp.store.s.settings.theme = 'turntable'; });
    await page.keyboard.press('t'); // turntable → cassette
    await page.keyboard.press('t'); // → modern
    await page.keyboard.press('t'); // → turntable
    await page.keyboard.press('f');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/s11-focus.png` });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 820, height: 760 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/s12-narrow.png` });
    await page.setViewportSize({ width: 1100, height: 760 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/s13-mid.png` });

    // 저장 확인: 다시 불러오기
    await sp(page, () => window.__sp.store.save.flush());
    await page.waitForTimeout(600);
    await page.reload();
    await page.waitForSelector('#rows .row');
    ok(await sp(page, () => window.__sp.store.s.playlists.some((p) => p.name === '시험 목록' && p.trackIds.length === 4)), '다시 열어도 플레이리스트 유지');
    ok(await sp(page, () => !!window.__sp.player.cur), '다시 열면 지난 곡이 올라와 있음');
    console.log('서버 판 콘솔 오류:', errors.length ? errors : '없음');
    await ctx.close();
  }

  // ═════ 사이트 판(정적) ═════
  {
    const ctx = await browser.newContext({ viewport: { width: 1320, height: 820 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto('http://127.0.0.1:8791/');
    await page.waitForSelector('#empty:not([hidden])');
    ok(await sp(page, () => document.documentElement.dataset.backend === 'browser'), '사이트 판으로 감지');
    await page.screenshot({ path: `${out}/b1-empty.png` });
        await page.setInputFiles('#dir-input', MUSIC);
    await page.waitForSelector('#rows .row');
    await page.waitForTimeout(500);
    const n = (await page.$$('#rows .row')).length;
    ok(n === 26, `사이트 판: 파일 26개 읽음 (${n})`);
    const meta = await sp(page, () => window.__sp.store.lib.tracks.map((t) => [t.trackNo, t.title, t.composer, t.performer, Math.round(t.duration * 10) / 10]));
    ok(meta.every((m) => m[1] && m[2] && m[3] && m[4] > 30), 'ID3 태그(제목·작곡가·연주자)와 길이 읽음');
    console.log('  예:', JSON.stringify(meta[2]), JSON.stringify(meta[23]));
    ok(await sp(page, () => window.__sp.store.s.playlists[0]?.name === '잔잔한 곡'), '사이트 판도 "잔잔한 곡" 만듦');
    await page.dblclick('#rows .row:nth-child(5)');
    await page.waitForTimeout(2000);
    ok(await sp(page, () => window.__sp.player.playing && window.__sp.player.time > 0.5), '사이트 판 재생');
    const durA = await sp(page, () => [window.__sp.player.audio.duration, window.__sp.player.track().duration]);
    ok(Math.abs(durA[0] - durA[1]) < 1, `읽은 길이와 실제 길이 비교 (${durA[0].toFixed(2)} / ${durA[1].toFixed(2)})`);
    await page.screenshot({ path: `${out}/b2-playing.png` });
    await page.reload();
    await page.waitForTimeout(800);
    ok(await sp(page, () => window.__sp.store.s.playlists.length === 1), '사이트 판: 상태가 localStorage에 남음');
    console.log('사이트 판 콘솔 오류:', errors.length ? errors : '없음');
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
