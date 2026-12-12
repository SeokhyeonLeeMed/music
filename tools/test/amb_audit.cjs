// 배경 소리 전수 조사(2026-12-11 사용자: "싹 다 전수조사"): 소리 10가지(+ 묶음 몇 개)를 두 재생 방식으로 점검한다.
//  1) 보통(Web Audio, PC): 소리마다 반복 버퍼를 이어 붙인 그대로 0.1초 창 세기를 재서, 이음매가 원래 굴곡보다 꺼지지 않는지
//  2) 직접 재생(iPhone·iPad): 앱이 만든 A·B WAV를 받아 둔다 → amb_direct_check.py가 어긋남·되감김 틈·B 멈춤·메아리를 본다
//   (web 폴더에서) python -m http.server 8791 --bind 127.0.0.1
//   node tools/test/amb_audit.cjs [WAV 폴더]   →   python tools/test/amb_direct_check.py <WAV 폴더> all
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
const outDir = process.argv[2] || path.join(os.tmpdir(), 'sp-amb-audit');
fs.mkdirSync(outDir, { recursive: true });
const IDS = ['white', 'pink', 'brown', 'rain', 'storm', 'waves', 'fire', 'wind', 'stream', 'night'];
const COMBOS = [['rain', 'stream'], ['rain', 'night'], ['waves', 'fire', 'wind'], ['white', 'storm']];

async function unlock(page) {
  await page.waitForFunction(() => window.__sp || document.querySelector('.lock input[type=password]'), null, { timeout: 60000 });
  if (!(await page.$('.lock'))) return;
  await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim()); // 출력 금지
  await page.click('.lock-btn');
  await page.waitForFunction(() => window.__sp, null, { timeout: 60000 });
}

async function open(browser, mode) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('오류:', e.message));
  await page.goto(SITE);
  await unlock(page);
  // 직접 재생은 A·B 방식을 직접 고른다(2026-12-12부터 기본은 서비스 워커 이어 틀기 — amb_stream.cjs)
  await page.evaluate((m) => { window.__sp.store.s.settings.audioMode = m; window.__sp.store.save(); window.__sp.store.save.flush?.(); if (m === 'element') localStorage.setItem('sp-amb-mode', 'pair'); else localStorage.removeItem('sp-amb-mode'); }, mode);
  await page.waitForTimeout(600);
  await page.reload();
  await unlock(page);
  return { ctx, page };
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

  // ── 1) 보통 재생: 반복 버퍼 이음매 ──
  {
    const { ctx, page } = await open(browser, 'webaudio');
    console.log('[보통 재생] 0.1초 창 세기, 중앙값 대비 dB (전체 최소/최대 · 이음매 앞뒤 1초 최소)');
    for (const id of IDS) {
      const r = await page.evaluate(async (sid) => {
        const a = window.__sp.ambient, p = window.__sp.player;
        a.ensure();
        const d = await a.request(sid), sr = p.ctx.sampleRate, n = d.left.length, k = Math.round(0.1 * sr), hop = Math.round(k / 2);
        const db = [], at = [];
        for (let s0 = -k * 4; s0 < n; s0 += hop) { // 이음매(자리 0)를 가로지르는 창도 넣는다
          let sum = 0;
          for (let i = 0; i < k; i += 2) { const j = ((s0 + i) % n + n) % n; sum += d.left[j] * d.left[j] + d.right[j] * d.right[j]; }
          db.push(10 * Math.log10(sum / k + 1e-20)); at.push(s0 / sr);
        }
        const med = [...db].sort((x, y) => x - y)[db.length >> 1];
        const rel = db.map((v) => v - med);
        const seam = rel.filter((_, i) => Math.abs(at[i]) < 1 || Math.abs(at[i] - n / sr) < 1);
        return { secs: n / sr, min: Math.min(...rel), max: Math.max(...rel), seamMin: Math.min(...seam) };
      }, id);
      console.log(`  ${id.padEnd(7)} ${r.secs.toFixed(0).padStart(3)}초  전체 ${r.min.toFixed(1)}/${r.max.toFixed(1)}  이음매 ${r.seamMin.toFixed(1)}`);
    }
    await ctx.close();
  }

  // ── 2) 직접 재생: 앱이 만든 A·B WAV ──
  {
    const { ctx, page } = await open(browser, 'element');
    console.log('[직접 재생] direct =', await page.evaluate(() => window.__sp.player.direct));
    for (const ids of [...IDS.map((x) => [x]), ...COMBOS]) {
      const name = ids.join('+');
      const wav = await page.evaluate(async (list) => {
        const a = window.__sp.ambient;
        a.stopAll();
        await new Promise((r) => setTimeout(r, 300));
        for (const id of list) await a.start(id);
        for (let i = 0; i < 200 && !(a.mixOn && a.mixTok && a.mixOn.urls); i++) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 1500)); // 묶음이면 마지막 섞음이 자리 잡을 때까지
        const m = a.mixOn, out = [];
        for (const u of m.urls) {
          const b = new Uint8Array(await (await fetch(u)).arrayBuffer());
          let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
          out.push(btoa(s));
        }
        return { out, secs: m.secs };
      }, ids);
      wav.out.forEach((b64, i) => fs.writeFileSync(path.join(outDir, `${name}-${'AB'[i]}.wav`), Buffer.from(b64, 'base64')));
      console.log(`  ${name}: ${wav.secs}초 섞음 받음`);
    }
    await page.evaluate(() => window.__sp.ambient.stopAll());
    await ctx.close();
  }
  await browser.close();
  console.log('WAV 폴더:', outDir);
})();
