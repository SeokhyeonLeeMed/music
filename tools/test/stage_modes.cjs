// 무대 2D/3D 시험: 전환·기본값, 2D 턴테이블·카세트의 누르기와 톤암 끌기, 실제 L/R 세기, WebGL이 없을 때 2D로, 그리는 부담.
//   python tools/test/serve.py
//   node tools/test/stage_modes.cjs [--load]   (--load는 무대마다 메인 스레드 사용률을 잰다)
const fs = require('fs');
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/', PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'PASS' : '틀림'}  ${m}`); if (!c) fails++; }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(browser, init) {
  const page = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage(); page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message));
  if (init) await page.addInitScript(init);
  await page.route('**/music/p/s.bin*', (r) => r.abort()); await page.goto(SITE); await page.waitForSelector('.lock input[type=password]'); await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim()); // 출력 금지
  await page.click('.lock-btn'); await page.waitForFunction(() => window.__sp?.list, null, { timeout: 60000 }); return page;
}
const pick = async (page, id, mode) => { await page.evaluate(([id, mode]) => { const s = window.__sp.store.s.settings; if (mode) s.graphics = mode; window.__sp.setTab(null); window.__sp.pickStage(id); window.__sp.applyTheme(); }, [id, mode]); await page.waitForFunction(() => document.querySelector('.flat.ready, .world-canvas.ready'), null, { timeout: 30000 }); await wait(400); };
const kind = (page) => page.evaluate(() => (document.querySelector('.flat') ? '2d' : document.querySelector('.world-canvas') ? '3d' : '?'));
const S = (page) => page.evaluate(() => ({ playing: window.__sp.player.playing, f: window.__sp.player.time / window.__sp.player.duration }));
(async () => {
  const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'], b = await chromium.launch({ channel: 'chrome', args });
  const page = await open(b);
  await pick(page, 'live'); ok(await kind(page) === '3d', '풍경 기본은 3D'); await pick(page, 'turntable'); ok(await kind(page) === '3d', '턴테이블 기본은 3D');
  await page.evaluate(() => window.__sp.setTab('look')); const seg = page.locator('#look-mode .opt', { hasText: '그림' }).first(); await seg.getByText('3D', { exact: true }).click(); await wait(1500); ok(await kind(page) === '3d', '화면 탭에서 3D로');
  await page.locator('#look-mode .opt', { hasText: '그림' }).first().getByText('2D', { exact: true }).click(); await wait(800); ok(await kind(page) === '2d', '다시 2D로');
  // 2D 턴테이블
  await pick(page, 'turntable'); await page.evaluate(async () => { const { store, player } = window.__sp, t = [...store.tracks.values()].find((x) => x.group === 'classical' || x.builtin) || [...store.tracks.values()][0]; await player.playList?.([t.id], 0); if (!player.track()) await player.play(t.id); }).catch(() => {});
  if (!(await page.evaluate(() => !!window.__sp.player.track()))) { await page.click('#btn-play'); }
  await page.waitForFunction(() => window.__sp.player.playing && window.__sp.player.duration > 0, null, { timeout: 20000 }); await wait(1800);
  const at = (x, y) => page.evaluate(([x, y]) => { const a = window.__sp.stage.art, r = document.querySelector('.flat').getBoundingClientRect(); return [r.left + a.X(x), r.top + a.Z(y)]; }, [x, y]);
  let p = await at(-1.2, 0.3); await page.mouse.click(...p); await wait(300); ok((await S(page)).playing, '판을 눌러도 멈추지 않음');
  const tip = () => page.evaluate(async () => { const { TT, angOf } = await import('./js/deck-layout.js'), g = angOf(window.__sp.stage.art.r); return [TT.piv[0] + Math.cos(g) * 2.4, TT.piv[1] + Math.sin(g) * 2.4]; });
  let t = await at(...await tip()); await page.mouse.click(...t); await wait(300); ok((await S(page)).playing && (await S(page)).f < 0.2, '톤암을 누르기만 하면 그대로');
  // serve.py는 Range를 주지 않아 실제 자리는 안 옮겨진다. 플레이어에 전한 값을 본다(실제 탐색은 e2e.cjs)
  await page.evaluate(() => { const P = window.__sp.player, o = P.seek.bind(P); P.seek = (t) => { window.__seek = t / P.duration; o(t); }; });
  const q = await at(0.12, 0.62); await page.mouse.move(...t); await page.mouse.down(); await page.mouse.move((t[0] + q[0]) / 2, (t[1] + q[1]) / 2, { steps: 4 }); await page.mouse.move(...q, { steps: 4 }); await page.mouse.up(); await wait(900); const f = await page.evaluate(() => window.__seek ?? 0); ok(f > 0.4 && f < 0.99, `톤암을 안쪽으로 끌면 이동 (${(f * 100).toFixed(0)}%)`);
  p = await page.evaluate(() => { const h = window.__sp.stage.art.hits[0], x = h.x + h.w / 2, y = h.y + h.h / 2, r = document.querySelector('.flat').getBoundingClientRect(); return [r.left + x, r.top + y]; }); await page.mouse.click(...p); await wait(500); ok(!(await S(page)).playing, '재생 단추로 멈춤'); await page.mouse.click(...p); await wait(700); ok((await S(page)).playing, '다시 재생');
  // 피치 조절: 2D와 3D가 같은 자리, 같은 값
  const fader = async (mode) => {
    await page.evaluate(() => window.__sp.player.setRate(1)); await pick(page, 'turntable', mode); await wait(900);
    const pt = (rate) => page.evaluate(async ([rate, mode]) => { const { TT, faderZ } = await import('./js/deck-layout.js'), s = window.__sp.stage, z = faderZ(rate); if (mode === '2d') { const r = document.querySelector('.flat').getBoundingClientRect(); return [r.left + s.art.X(TT.fader.x), r.top + s.art.Z(z)]; } const r = s.el.getBoundingClientRect(), v = s.w.knob.position.clone().set(TT.fader.x, 0.72, z).project(s.w.cam); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }, [rate, mode]);
    const a = await pt(1), z = await pt(1.05); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...z, { steps: 5 }); const hint = await page.evaluate(() => document.querySelector('.seek-hint')?.textContent); await page.mouse.up(); await wait(150);
    const r = await page.evaluate(() => { const P = window.__sp.player; return [P.rate, P.audio.playbackRate, P.audio.preservesPitch, P.playing]; }); ok(Math.abs(r[0] - 1.05) < 0.004 && Math.abs(r[1] - r[0]) < 1e-6 && r[2] === false && r[3], `${mode} 피치 손잡이를 당기면 빨라진다 (${r[0]}, 표시 ${hint})`);
    await page.mouse.dblclick(...z); await wait(150); ok(await page.evaluate(() => window.__sp.player.rate) === 1, `${mode} 두 번 누르면 제 속도`); await page.evaluate(() => window.__sp.player.setRate(1.03));
  };
  await fader('2d'); await fader('3d'); await pick(page, 'cassette', '2d'); ok(await page.evaluate(() => window.__sp.player.rate) === 1, '턴테이블을 떠나면 제 속도로'); if (!(await S(page)).playing) await page.evaluate(() => window.__sp.player.play());
  // 카세트: 왼쪽·오른쪽 세기를 따로
  await pick(page, 'cassette'); await wait(800); const lv = await page.evaluate(() => window.__sp.player.levels(true)); ok(lv && (lv.l > 0 || lv.r > 0), `실제 세기 L ${lv.l.toFixed(3)} R ${lv.r.toFixed(3)}`);
  await page.evaluate(() => { const P = window.__sp.player; P.__l = P.levels; P.levels = () => ({ l: 0.5, r: 0 }); }); await wait(2500); const m = await page.evaluate(() => window.__sp.stage.art.lv.slice()); ok(m[0] > 0.7 && m[1] < 0.02, `왼쪽만 소리 나면 L만 (${m.map((x) => x.toFixed(2))})`); await page.evaluate(() => { window.__sp.player.levels = window.__sp.player.__l; });
  const box = await page.evaluate(() => { const h = window.__sp.stage.art.hits, r = document.querySelector('.flat').getBoundingClientRect(); return h.map((b) => [r.left + b.x + b.w / 2, r.top + b.y + b.h / 2]); }); await page.mouse.click(...box[1]); await wait(400); ok(!(await S(page)).playing, '카세트 가운데 단추로 멈춤');
  ok(!page.errs.length, `스크립트 오류 ${page.errs.length} ${page.errs[0] || ''}`);
  if (process.argv.includes('--load')) {
    const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable'); const met = async () => { const m = (await cdp.send('Performance.getMetrics')).metrics, g = (n) => m.find((x) => x.name === n).value; return [g('Timestamp'), g('TaskDuration')]; }; await page.evaluate(() => window.__sp.player.play());
    for (const [id, mode, still] of [['live', '3d'], ['live', '2d'], ['live', '3d', 1], ['turntable', '3d'], ['turntable', '2d'], ['cassette', '2d']]) { await page.evaluate((v) => { window.__sp.store.s.settings.reduceMotion = v; }, !!still); await pick(page, id, mode); await wait(still ? 9500 : 4000); const a = await met(); await wait(3000); const z = await met(); console.log(`부하  ${id} ${mode}${still ? ' 움직임 끔' : ''}: 메인 스레드 ${((z[1] - a[1]) / (z[0] - a[0]) * 100).toFixed(1)}%`); }
  }
  const p2 = await open(b, () => { const o = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : o.call(this, t, ...a); }; }); await pick(p2, 'autumn'); ok(await kind(p2) === '2d' && !p2.errs.length, `WebGL이 없으면 2D로 ${p2.errs[0] || ''}`);
  await b.close(); console.log(fails ? `\n틀림 ${fails}` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
