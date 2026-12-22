// 직접 재생 배경 소리 "이어 틀기"(2026-12-12) 점검 — 서비스 워커가 한 바퀴를 이어 붙인 긴 WAV를 내주고 <audio> 하나가 되감기 없이 도는지.
//   python tools/test/serve.py
//   node tools/test/amb_stream.cjs [소리 id=rain] [지켜볼 초=75]
// 확인: ① 서비스 워커 응답 바이트가 한 바퀴마다 똑같다(머리 44바이트 + PCM, 바퀴 경계도 이어짐)
//       ② 실제 소리(captureStream → 분석기)가 반복 길이를 넘겨도 끊기지 않고, 시각이 되감기지 않는다
//       ③ 크기를 바꿔 다시 섞으면 새 <audio>로 넘어가고 옛 것은 멈춘다
//       ④ 서비스 워커가 메모리를 잃어도(다시 켜진 것처럼) Cache Storage에서 같은 바이트를 내준다
//       ⑤ 서비스 워커를 막으면 A·B로, A·B에서 B가 죽으면(12-12 iPad처럼 시각 0에서 안 움직임) 하나로 바뀐다
const fs = require('fs');
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
const [id = 'rain', watchS = '75'] = process.argv.slice(2);
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };

async function unlock(page) {
  await page.waitForFunction(() => window.__sp?.list || document.querySelector('.lock input[type=password]'), null, { timeout: 60000 });
  if (!(await page.$('.lock'))) return;
  await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim()); // 출력 금지
  await page.click('.lock-btn');
  await page.waitForFunction(() => window.__sp?.list, null, { timeout: 60000 });
}
async function openDirect(ctx, mode) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(SITE);
  await unlock(page);
  await page.waitForFunction(() => window.__sp);
  await page.evaluate((m) => {
    window.__sp.store.s.settings.audioMode = 'element'; window.__sp.store.save(); window.__sp.store.save.flush?.();
    localStorage.removeItem('sp-amblog');
    if (m) localStorage.setItem('sp-amb-mode', m); else localStorage.removeItem('sp-amb-mode');
  }, mode);
  await page.waitForTimeout(800);
  await page.reload();
  await unlock(page);
  await page.waitForFunction(() => window.__sp && window.__sp.player.direct);
  return page;
}
const log = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sp-amblog') || '[]'));

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

  // ── 이어 틀기 ──
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await openDirect(ctx, null);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  check(true, '서비스 워커가 화면을 맡음');
  await page.evaluate((i) => window.__sp.ambient.start(i), id);
  await page.waitForFunction(() => window.__sp.ambient.mixOn?.started, null, { timeout: 30000 });
  const info = await page.evaluate(() => { const m = window.__sp.ambient.mixOn; return { mode: m.mode, src: m.src, secs: m.secs, dur: m.A.duration }; });
  check(info.mode === 'stream', `방식 ${info.mode}, 주소 ${info.src}, 반복 ${info.secs}초, <audio> 길이 ${(info.dur / 3600).toFixed(2)}시간`);

  // ① 바이트
  const bytes = await page.evaluate(async (secs) => {
    const src = window.__sp.ambient.mixOn.src;
    const get = async (a, b) => { const r = await fetch(src, { headers: { Range: `bytes=${a}-${b}` } }); return { st: r.status, cr: r.headers.get('content-range'), b: new Uint8Array(await r.arrayBuffer()) }; };
    const loop = secs * 44100 * 4;
    const h = await get(0, 43);
    const total = Number(h.cr.split('/')[1]);
    const dv = new DataView(h.b.buffer);
    const head = { riff: String.fromCharCode(...h.b.slice(0, 4)), sr: dv.getUint32(24, true), ch: dv.getUint16(22, true), bits: dv.getUint16(34, true), data: dv.getUint32(40, true) };
    const k = Math.floor((total - 44) / loop);
    const first = (await get(44, 44 + 65535)).b;
    const same = [];
    for (const i of [1, 2, 57, k - 1]) { const x = (await get(44 + i * loop, 44 + i * loop + 65535)).b; same.push(x.length === first.length && x.every((v, j) => v === first[j])); }
    // 바퀴 경계: [끝 2048바이트][처음 2048바이트]가 그대로 이어지는지
    const tail = (await get(44 + loop - 2048, 44 + loop - 1)).b;
    const across = (await get(44 + 3 * loop - 2048, 44 + 3 * loop + 2047)).b;
    const seam = across.slice(0, 2048).every((v, j) => v === tail[j]) && across.slice(2048).every((v, j) => v === first[j]);
    // 끝까지 이어 받기(bytes=N-): 앞 1 MB만 읽고 끊는다
    const r = await fetch(src, { headers: { Range: `bytes=${44 + loop - 100}-` } });
    const rd = r.body.getReader(); let got = 0;
    while (got < (1 << 20)) { const c = await rd.read(); if (c.done) break; got += c.value.length; }
    rd.cancel();
    return { head, total, k, loop, same, seam, open: { st: r.status, cr: r.headers.get('content-range'), got } };
  }, info.secs);
  check(bytes.head.riff === 'RIFF' && bytes.head.sr === 44100 && bytes.head.ch === 2 && bytes.head.bits === 16 && bytes.head.data === bytes.total - 44,
    `WAV 머리: ${JSON.stringify(bytes.head)}, 전체 ${(bytes.total / 2 ** 30).toFixed(2)} GB = 한 바퀴 × ${bytes.k}`);
  check(bytes.same.every(Boolean), `1·2·57·${bytes.k - 1}번째 바퀴 첫 64 KB가 첫 바퀴와 같음: ${bytes.same.join(',')}`);
  check(bytes.seam, '바퀴 경계(끝 → 처음)가 그대로 이어짐');
  check(bytes.open.st === 206 && bytes.open.got >= 1 << 20, `열린 범위(bytes=N-) 응답 ${bytes.open.st} ${bytes.open.cr}, 1 MB 받음`);

  // ② 실제 소리: captureStream으로 받아 46 ms 창 세기를 잰다 — 반복 길이를 넘는 동안 끊김이 없는지
  await page.evaluate(() => {
    const A = window.__sp.ambient.mixOn.A;
    const ac = new AudioContext();
    const an = ac.createAnalyser(); an.fftSize = 2048;
    ac.createMediaStreamSource(A.captureStream()).connect(an);
    const buf = new Float32Array(an.fftSize);
    window.__lv = [];
    window.__lvT = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let s = 0; for (const v of buf) s += v * v;
      window.__lv.push({ t: A.currentTime, db: 10 * Math.log10(s / buf.length + 1e-12) });
    }, 25);
  });
  const t0 = Date.now(), times = [];
  while (Date.now() - t0 < Number(watchS) * 1000) {
    await page.waitForTimeout(1000);
    times.push(await page.evaluate(() => window.__sp.ambient.mixOn.A.currentTime));
  }
  const lv = await page.evaluate(() => { clearInterval(window.__lvT); return window.__lv; });
  const dbs = lv.map((x) => x.db).sort((a, b) => a - b), med = dbs[Math.floor(dbs.length / 2)];
  const low = lv.filter((x) => x.db < med - 20 && x.t > 1);
  const back = times.some((t, i) => i && t < times[i - 1]);
  check(times[times.length - 1] > info.secs && !back, `시각 ${times[0].toFixed(1)} → ${times[times.length - 1].toFixed(1)}초(반복 ${info.secs}초를 넘김, 되감김 ${back ? '있음' : '없음'})`);
  check(low.length === 0, `소리 세기: 창 ${lv.length}개 중앙값 ${med.toFixed(1)} dB, 중앙값보다 20 dB 넘게 낮은 창 ${low.length}개${low.length ? ` (처음 ${low[0].t.toFixed(2)}초)` : ''}`);

  // ③ 다시 섞기(크기 바꾸기)
  const before = await page.evaluate(() => window.__sp.ambient.mixOn.A);
  await page.evaluate((i) => window.__sp.ambient.setVolume(i, 0.4), id);
  await page.waitForFunction((oldSrc) => { const m = window.__sp.ambient.mixOn; return m && m.started && m.src !== oldSrc; }, info.src, { timeout: 15000 });
  const sw = await page.evaluate(() => { const a = window.__sp.ambient, m = a.mixOn; return { mode: m.mode, pausedOthers: a.els.filter((e) => e !== m.A).every((e) => e.paused), t: m.A.currentTime }; });
  check(sw.mode === 'stream' && sw.pausedOthers, `다시 섞음: 방식 ${sw.mode}, 나머지 <audio> 모두 멈춤 ${sw.pausedOthers}`);
  void before;

  // ④ 서비스 워커 메모리 비우기 → Cache Storage에서
  const again = await page.evaluate(async () => {
    const m = window.__sp.ambient.mixOn;
    const a = await (await fetch(m.src, { headers: { Range: 'bytes=1000044-1065579' } })).arrayBuffer();
    navigator.serviceWorker.controller.postMessage({ type: 'amb-forget' });
    await new Promise((r) => setTimeout(r, 300));
    const b = await (await fetch(m.src, { headers: { Range: 'bytes=1000044-1065579' } })).arrayBuffer();
    const x = new Uint8Array(a), y = new Uint8Array(b);
    const pos = m.A.currentTime;
    m.A.src = `${m.src}?r=t`; // <audio>도 다시 받게
    await new Promise((r) => m.A.addEventListener('loadedmetadata', r, { once: true }));
    m.A.currentTime = pos; await m.A.play();
    await new Promise((r) => setTimeout(r, 2500));
    return { same: x.length === y.length && x.every((v, i) => v === y[i]), len: y.length, moved: m.A.currentTime - pos };
  });
  check(again.same && again.moved > 1.5, `메모리를 비운 뒤 같은 바이트 ${again.same}(${again.len} B), 다시 받은 <audio>가 2.5초에 ${again.moved.toFixed(2)}초 진행`);
  const L1 = await log(page);
  check(!L1.some((e) => /fail|stuck|reload|dead/.test(e.kind)), `기록: ${L1.map((e) => e.kind + (e.mode ? `(${e.mode})` : '')).join(' · ')}`);
  await page.evaluate(() => window.__sp.ambient.stopAll());
  await ctx.close();

  // ⑤-1 서비스 워커를 막으면 A·B
  const ctx2 = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
  const p2 = await openDirect(ctx2, null);
  await p2.evaluate((i) => window.__sp.ambient.start(i), id);
  await p2.waitForFunction(() => window.__sp.ambient.mixOn, null, { timeout: 30000 });
  check(await p2.evaluate(() => window.__sp.ambient.mixOn.mode) === 'pair', '서비스 워커가 없으면 A·B');
  await ctx2.close();

  // ⑤-2 A·B에서 B가 죽으면 하나로: B의 시각을 0에 묶고 자리 옮기기를 무시한다(12-12 iPad 기록과 같은 모습)
  const ctx3 = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await ctx3.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      get() { return this.__dead ? 0 : d.get.call(this); },
      set(v) { if (!this.__dead) d.set.call(this, v); },
    });
  });
  const p3 = await openDirect(ctx3, 'pair');
  await p3.evaluate((i) => window.__sp.ambient.start(i), id);
  await p3.waitForFunction(() => window.__sp.ambient.mixOn?.mode === 'pair', null, { timeout: 30000 });
  await p3.waitForTimeout(6000);
  await p3.evaluate(() => { localStorage.removeItem('sp-amb-mode'); const B = window.__sp.ambient.mixOn.B; B.__dead = true; B.pause(); Object.defineProperty(B, 'paused', { get: () => false }); });
  // 서비스 워커가 있어도 이번엔 A·B 다음은 하나로(이어 틀기가 실패한 뒤 A·B였던 상황) — swBad를 켜 둔다
  await p3.evaluate(() => { window.__sp.ambient.swBad = true; });
  await p3.waitForFunction(() => window.__sp.ambient.mixOn?.mode === 'solo' && window.__sp.ambient.mixOn.started, null, { timeout: 90000 }).catch(() => {});
  const L3 = await log(p3);
  const m3 = await p3.evaluate(() => { const m = window.__sp.ambient.mixOn; return m && { mode: m.mode, started: !!m.started }; });
  check(m3?.mode === 'solo' && L3.some((e) => e.kind === 'B-dead'), `B가 죽으면 하나로: 지금 ${JSON.stringify(m3)}, 기록 ${L3.map((e) => e.kind + (e.why ? `(${e.why})` : '')).join(' · ')}`);
  await ctx3.close();
  await browser.close();
  console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과');
  process.exit(fails ? 1 : 0);
})();
