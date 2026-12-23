// 곡과 곡 사이: 앞 곡의 소리가 끝나고 다음 곡의 소리가 날 때까지 빈 시간, 그리고 앨범 표지 막대 48개가 모두 움직이는지, 트랙 번호, 재생 단추 모양.
//   python tools/test/serve.py
//   node tools/test/gapless.cjs [direct]      (direct = iOS처럼 <audio>만 쓰는 방식)
const fs = require('fs'), path = require('path');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/', PW = path.join(__dirname, '../../../general_assistant/_secret/password.txt'), direct = process.argv[2] === 'direct';
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'PASS' : '틀림'}  ${m}`); if (!c) fails++; };
(async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] }), page = await (await b.newContext({ viewport: { width: 1180, height: 820 } })).newPage(), errs = []; page.on('pageerror', (e) => errs.push(e.message));
  if (direct) await page.addInitScript(() => { Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }); Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }); });
  await page.route('**/music/p/s.bin*', (r) => r.abort()); await page.goto(SITE); await page.waitForSelector('.lock input[type=password]'); await page.fill('.lock input[type=password]', fs.readFileSync(PW, 'utf8').trim()); await page.click('.lock-btn'); await page.waitForFunction(() => window.__sp?.list, null, { timeout: 60000 }); // 비밀번호 출력 금지
  ok(await page.evaluate((d) => window.__sp.player.direct === d, direct), `방식: ${direct ? '직접 재생' : 'Web Audio'}`);
  const run = (mine) => page.evaluate(async (mine) => {
    const { store, player: P } = window.__sp, wait = (ms) => new Promise((r) => setTimeout(r, ms)); store.s.settings.graphics = '2d'; store.s.shuffle = false; store.s.repeat = 'off';
    const all = [...store.tracks.values()].filter((t) => t.cut && t.duration < 400 && (t.source === 'private' && !t.shard) === mine && (mine || t.source !== 'private')).slice(0, 4); if (all.length < 4) return null;
    // 앞 곡의 끝 6초부터 듣는다(파일을 통째로 받아 어디로든 옮길 수 있게)
    const { backend } = await import('./js/backend.js'); const url0 = backend.audioUrl.bind(backend), made = {}; for (const t of all) { const u = await url0(t.id); made[t.id] = URL.createObjectURL(await (await fetch(u)).blob()); } backend.audioUrl = (id) => made[id] || url0(id);
    P.pb.list = all.map((t) => t.id); P.pb.order = all.map((_, i) => i); P.pb.pos = 0; P.pb.queue = []; const out = [];
    P.load(all[0].id, { autoplay: true }); await wait(1200);
    for (let i = 0; i < 3; i++) {
      P.seek(P.endAt - 6); const cur = P.cur, A = P.audio; let end = 0, begin = 0, t0 = performance.now();
      const cutOut = P.endAt, nx = all[i + 1];
      while (performance.now() - t0 < 11000 && !begin) { await wait(4); const n = performance.now(); if (!end && (A.currentTime >= cutOut || A.ended)) end = n - Math.max(0, A.currentTime - cutOut) * 1000; if (P.cur !== cur && P.audio.currentTime > (nx.cut[0] || 0) + 0.005) begin = n - (P.audio.currentTime - nx.cut[0]) * 1000; }
      while (!end && performance.now() - t0 < 12000) { await wait(4); if (A.currentTime >= cutOut || A.ended || A.paused) end = performance.now(); }
      out.push([P.cur === nx.id, Math.round(begin - end), Math.round((all[i].duration - all[i].cut[1] + nx.cut[0]) * 1000), P.playing]); await wait(900);
    }
    P.lagNow = P.lag; return out;
  }, mine);
  for (const [name, mine] of [['기본 곡', false], ['내 곡', true]]) { const r = await run(mine); if (!r) { console.log(`  ${name}: 시험할 곡 없음`); continue; } for (const [next, gap, file, pl] of r) ok(next && pl && gap < 150 && gap > -400, `${name} 곡 사이 ${gap} ms (파일 속 빈 시간 ${file} ms는 건너뜀)`); }
  // 멈추면 앞 곡의 꼬리도 멈춘다
  ok(await page.evaluate(async () => { const P = window.__sp.player; P.pause(); await new Promise((r) => setTimeout(r, 400)); return P.audio.paused && P.alt.paused; }), '멈추면 둘 다 멈춤');
  // 앨범 표지 막대
  const bars = await page.evaluate(async () => { const { player: P } = window.__sp, s = window.__sp; s.pickStage('cover'); P.seek(20); P.play(); await new Promise((r) => setTimeout(r, 3000)); const mx = new Float32Array(48), t0 = performance.now(); while (performance.now() - t0 < 14000) { await new Promise((r) => setTimeout(r, 40)); const v = s.stage.v; for (let i = 0; i < 48; i++) mx[i] = Math.max(mx[i], v[i]); } return [...mx].map((x) => +x.toFixed(2)); });
  ok(Math.min(...bars) > 0.25, `막대 48개의 가장 높은 값: 최소 ${Math.min(...bars)}, 오른쪽 9개 ${bars.slice(-9).join(' ')}`);
  // 재생 단추: 삼각형 무게중심 = 원의 중심
  const c = await page.evaluate(async () => { window.__sp.player.pause(); await new Promise((r) => setTimeout(r, 200)); const B = document.querySelector('#btn-play'), r = B.getBoundingClientRect(), p = B.querySelector('path'), m = p.getScreenCTM(), pts = [[7.8, 4.5], [7.8, 19.5], [20.4, 12]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m)); return [pts.reduce((a, q) => a + q.x, 0) / 3 - r.x - r.width / 2, pts.reduce((a, q) => a + q.y, 0) / 3 - r.y - r.height / 2]; });
  ok(Math.hypot(...c) < 0.3, `재생 삼각형과 원의 중심 차이 ${c.map((x) => x.toFixed(2))} px`);
  ok(!errs.length, `스크립트 오류 ${errs.length} ${errs[0] || ''}`); await b.close(); console.log(fails ? `틀림 ${fails}` : '모두 통과'); process.exit(fails ? 1 : 0);
})();
