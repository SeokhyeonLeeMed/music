// 직접 재생(iPhone·iPad) 배경 소리 점검: A·B 두 <audio>가 같은 소리 자리를 지키는지, B 자리 옮기기가 iPad처럼
// 0.3~0.6초 빗나가도 빠르기로 맞추는지, 만든 A·B WAV를 받아 둔다(세기 분석은 amb_direct_check.py).
//   (web 폴더에서) python -m http.server 8791 --bind 127.0.0.1
//   node tools/test/amb_direct.cjs [소리 id=white] [지켜볼 초=75] [WAV 둘 폴더]
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
const [id = 'white', watchS = '75', outDir = path.join(os.tmpdir(), 'sp-amb')] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });

async function unlock(page) {
  await page.waitForSelector('.lock input[type=password], #rows .row', { timeout: 30000 });
  if (!(await page.$('.lock'))) return;
  await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim()); // 출력 금지
  await page.click('.lock-btn');
  await page.waitForSelector('#rows .row', { timeout: 60000 });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  // iPad 흉내: blob 소리의 자리 옮기기가 0.3~0.6초 빗나간다(앞뒤 무작위). window.__seekErr = false로 끈다
  await ctx.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
    window.__seekErr = true;
    window.__seeks = 0;
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      get() { return d.get.call(this); },
      set(v) {
        if (window.__seekErr && this.src.startsWith('blob:') && v > 0) { window.__seeks++; v = Math.max(0, v + (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3)); }
        d.set.call(this, v);
      },
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(SITE);
  await unlock(page);
  await page.waitForFunction(() => window.__sp);
  await page.evaluate(() => { window.__sp.store.s.settings.audioMode = 'element'; window.__sp.store.save(); window.__sp.store.save.flush?.(); });
  await page.waitForTimeout(800);
  await page.reload();
  await unlock(page);
  await page.waitForFunction(() => window.__sp);
  console.log('direct =', await page.evaluate(() => window.__sp.player.direct));
  await page.evaluate((i) => window.__sp.ambient.start(i), id);
  await page.waitForFunction(() => window.__sp.ambient.mixOn, null, { timeout: 30000 });
  const t0 = Date.now();
  const rows = [];
  let maxAfter = 0, firstGood = null;
  while (Date.now() - t0 < Number(watchS) * 1000) {
    await page.waitForTimeout(250);
    const r = await page.evaluate(() => { const a = window.__sp.ambient, m = a.mixOn; return { a: m.A.currentTime, b: m.B.currentTime, d: a.pairDrift(), rate: m.B.playbackRate, pa: m.A.paused, pb: m.B.paused }; });
    const s = (Date.now() - t0) / 1000;
    rows.push({ s, ...r });
    if (firstGood === null && Math.abs(r.d) < 0.01) firstGood = s;
    if (firstGood !== null && s > firstGood + 3) maxAfter = Math.max(maxAfter, Math.abs(r.d));
  }
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('sp-amblog') || '[]').slice(-30));
  const seeks = await page.evaluate(() => window.__seeks);
  // 만든 A·B WAV를 받아 둔다
  const wav = await page.evaluate(async () => {
    const m = window.__sp.ambient.mixOn, out = [];
    for (const u of m.urls) {
      const b = new Uint8Array(await (await fetch(u)).arrayBuffer());
      let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      out.push(btoa(s));
    }
    return { out, p0: m.p0, secs: m.secs, hs: m.hs };
  });
  wav.out.forEach((b64, i) => fs.writeFileSync(path.join(outDir, `${id}-${'AB'[i]}.wav`), Buffer.from(b64, 'base64')));
  fs.writeFileSync(path.join(outDir, `${id}-trace.json`), JSON.stringify({ rows, log, meta: { p0: wav.p0, secs: wav.secs, hs: wav.hs } }, null, 1));
  const sample = rows.filter((_, i) => i % 8 === 0).map((r) => `${r.s.toFixed(1)}s A ${r.a.toFixed(2)} d ${(r.d * 1000).toFixed(0)}ms rate ${r.rate}`);
  console.log(sample.join('\n'));
  console.log(`자리 옮기기(빗나감 흉내) ${seeks}번, 10 ms 안으로 들어온 때 ${firstGood}s, 그 3초 뒤부터 최대 어긋남 ${(maxAfter * 1000).toFixed(1)} ms`);
  console.log('기록:', log.map((e) => `${e.kind}${e.d != null ? ` d=${e.d}` : ''}`).join(' | '));
  console.log('오류:', errors.length ? errors.join(' / ') : '없음');
  await browser.close();
})();
