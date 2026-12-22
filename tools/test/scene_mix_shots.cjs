// ASMR(통합) 풍경 사진: 배경 소리 묶음마다 무대를 찍어 켠 소리의 것만 나오는지 본다.
//   python tools/test/serve.py
//   node tools/test/scene_mix_shots.cjs [사진 폴더]
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
const out = process.argv[2] || path.join(os.tmpdir(), 'study-player-shots', 'mix');
fs.mkdirSync(out, { recursive: true });
const COMBOS = [['fire'], ['rain'], ['waves'], ['stream'], ['wind'], ['night'], ['rain', 'waves'], ['storm'], ['fire', 'night'], ['stream', 'wind'], ['white'], ['pink', 'brown'], ['waves', 'fire', 'stream', 'night', 'wind', 'rain']];
const VIEWPORTS = (process.env.SHOT_VP || 'desk,phone').split(',');

async function unlock(page) {
  await page.waitForFunction(() => window.__sp || document.querySelector('.lock input[type=password]'), null, { timeout: 30000 });
  if (!(await page.$('.lock'))) return;
  await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim()); // 출력 금지
  await page.click('.lock-btn');
  await page.waitForFunction(() => window.__sp, null, { timeout: 60000 });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext(vp === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1320, height: 820 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/music/p/s.bin*', (r) => r.abort());
    await page.goto(SITE);
    await unlock(page);
    await page.waitForFunction(() => window.__sp);
    await page.evaluate(() => {
      const st = window.__sp.store.s.settings;
      st.theme = 'scene'; st.scene.view = 'mix'; st.ambient.autoScene = true;
      window.__sp.store.s.ui.focus = true;
      window.__sp.store.save(); window.__sp.store.save.flush?.();
    });
    await page.waitForTimeout(600);
    await page.reload();
    await unlock(page);
    await page.waitForFunction(() => window.__sp);
    for (const combo of COMBOS) {
      await page.evaluate(async (ids) => {
        const a = window.__sp.ambient;
        for (const id of a.active()) if (!ids.includes(id)) a.stop(id);
        for (const id of ids) if (!a.isOn(id)) await a.start(id);
        const sc = window.__sp.store.s.settings.scene;
        if (sc.view !== 'mix') { sc.view = 'mix'; window.__sp.store.save(); window.__sp.applyTheme(); }
      }, combo);
      await page.waitForTimeout(combo.includes('storm') ? 4000 : 2600);
      const name = combo.length ? combo.join('+') : 'none';
      await page.locator('#stage').screenshot({ path: path.join(out, `${vp}-${name}.png`) });
      console.log(vp, name, await page.evaluate(() => window.__sp.store.s.settings.scene.view));
    }
    console.log(vp, '오류:', errors.length ? errors.join(' / ') : '없음');
    await ctx.close();
  }
  await browser.close();
})();
