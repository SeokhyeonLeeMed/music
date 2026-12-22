// 앨범 보기·노래 믹스 확인: 앨범 격자 → 앨범 한 장(첫 앨범, 여러 장짜리 앨범의 디스크 머리) 사진을 찍고,
// 노래 믹스에 가사 없는 곡(group이 casual이 아닌 내 곡)이 없는지 본다.
//   python tools/test/serve.py
//   node tools/test/album_view.cjs [사진 폴더]
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
const out = process.argv[2] || path.join(os.tmpdir(), 'study-player-shots', 'album');
fs.mkdirSync(out, { recursive: true });

async function unlock(page) {
  await page.waitForFunction(() => window.__sp || document.querySelector('.lock input[type=password]'), null, { timeout: 30000 });
  if (!(await page.$('.lock'))) return;
  await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim()); // 출력 금지
  await page.click('.lock-btn');
  await page.waitForFunction(() => window.__sp, null, { timeout: 60000 });
}
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ok ' : '  틀림'} ${msg}`); if (!cond) fails++; };

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  for (const vp of (process.env.SHOT_VP || 'desk,phone').split(',')) {
    const ctx = await browser.newContext(vp === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1320, height: 820 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/music/p/s.bin*', (r) => r.abort());
    await page.goto(SITE);
    await unlock(page);
    const r1 = await page.evaluate(() => { const { store } = window.__sp, m = store.mixes().find((x) => x.id === 'song'), T = m.ids.map((id) => store.tracks.get(id)); return { n: T.length, bad: T.filter((t) => t.group !== 'casual').length, miss: [...store.tracks.values()].filter((t) => t.group === 'casual' && !m.ids.includes(t.id)).length }; });
    ok(r1.n > 0 && !r1.bad && !r1.miss, `노래 믹스 ${r1.n}곡: 가사 없는 곡 ${r1.bad}, 빠진 노래 ${r1.miss}`);

    // 앨범 격자
    await page.evaluate(() => { window.__sp.setTab('music'); window.__sp.list.setView('home'); });
    await page.click('#btn-albums');
    await page.waitForTimeout(1500);
    const g = await page.evaluate(() => ({ cards: document.querySelectorAll('.al-card:not([hidden] *)').length, imgs: document.querySelectorAll('.al-card:not([hidden] *) .al-cover img').length,
      meta: document.querySelector('#list-meta').textContent, title: document.querySelector('#list-title').textContent }));
    ok(g.cards > 25, `앨범 ${g.cards}장, 표지 ${g.imgs}장 · ${g.title} · ${g.meta}`);
    await page.locator('#pane-music').screenshot({ path: path.join(out, `${vp}-albums.png`) });
    // 첫 앨범과 여러 장짜리 앨범(디스크 머리) — 곡 목록이 드러나지 않게 이름은 적지 않는다
    const nCards = await page.locator('.al-card:visible').count();
    let multi = -1;
    for (let i = 1; i < nCards && multi < 0; i++) {
      await page.locator('.al-card:visible').nth(i).click();
      await page.waitForTimeout(250);
      if (await page.$('#rows .row.disc-start')) multi = i;
      await page.click('#list-crumb');
      await page.waitForTimeout(150);
    }
    ok(multi > 0, '여러 장짜리 앨범을 찾음');
    for (const [k, i] of [['first', 0], ['multi', Math.max(0, multi)]]) {
      const name = await page.locator('.al-card:visible .al-t1').nth(i).textContent();
      await page.locator('.al-card:visible').nth(i).click();
      await page.waitForTimeout(1200);
      const a = await page.evaluate(() => ({ title: document.querySelector('#list-title').textContent, meta: document.querySelector('#list-meta').textContent,
        nos: [...document.querySelectorAll('#rows .row .n')].slice(0, 40).map((x) => x.textContent).join(','),
        discs: [...document.querySelectorAll('#rows .row.disc-start')].map((x) => x.dataset.disc).join('/'), art: !!document.querySelector('.list-art img') }));
      ok(a.title === name, `${a.title} · ${a.meta} · 표지 ${a.art ? '있음' : '없음'} · 번호 ${a.nos}${a.discs ? ` · ${a.discs}` : ''}`);
      await page.locator('#pane-music').screenshot({ path: path.join(out, `${vp}-album-${k}.png`) });
      await page.click('#list-crumb');
      await page.waitForTimeout(500);
    }
    // 앨범에서 재생하면 재생 출처가 그 앨범
    await page.locator('.al-card:visible').first().click();
    await page.waitForTimeout(400);
    await page.click('#btn-play-all');
    await page.waitForTimeout(1500);
    const pb = await page.evaluate(() => ({ ctx: window.__sp.store.s.playback.ctx, cur: window.__sp.player.track()?.title }));
    ok(pb.ctx?.type === 'album' && pb.cur, `앨범 재생: ${pb.cur} (${pb.ctx?.type})`);
    await page.evaluate(() => window.__sp.player.pause?.());
    ok(!errors.length, `${vp} 오류: ${errors.length ? errors.join(' / ') : '없음'}`);
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `틀림 ${fails}개` : '모두 맞음');
  process.exit(fails ? 1 : 0);
})();
