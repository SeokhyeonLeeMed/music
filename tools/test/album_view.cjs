// 앨범 보기·Casual(가사 없는 곡 빼기) 확인: 앨범 격자 → 앨범 한 장(첫 앨범, 여러 장짜리 앨범의 디스크 머리) 사진을 찍고,
// Casual에 가사 없는 곡(group이 casual이 아닌 내 곡)이 없는지, 예전에 들어간 것은 한 번만 빠지는지 본다.
//   (web 폴더에서) python -m http.server 8791 --bind 127.0.0.1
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
    await page.goto(SITE);
    await unlock(page);
    // Casual: 가사 없는 곡을 예전처럼 넣어 둔 상태를 만든 뒤 새로 고쳐 한 번만 빠지는지
    const inst = await page.evaluate(() => {
      const { store } = window.__sp;
      store.s.ui.focus = false;
      const ids = [...store.tracks.values()].filter((t) => t.source === 'private' && !t.yt && t.category !== 'jazz' && t.group !== 'casual').map((t) => t.id);
      const p = store.s.playlists.find((x) => x.name === 'Casual');
      if (p) { for (const id of ids) if (!p.trackIds.includes(id)) p.trackIds.push(id); }
      store.s.groupSeen.Casual = [...new Set([...(store.s.groupSeen.Casual || []), ...ids])];
      delete store.s.groupOut;
      store.save(); store.save.flush?.();
      return ids;
    });
    console.log(vp, '가사 없는 내 곡', inst.length);
    await page.waitForTimeout(500);
    await page.reload();
    await unlock(page);
    const r1 = await page.evaluate((ids) => {
      const { store } = window.__sp;
      const p = store.s.playlists.find((x) => x.name === 'Casual');
      const left = ids.filter((id) => p.trackIds.includes(id));
      p.trackIds.push(ids[0]); // 사용자가 하나 다시 넣음
      store.save(); store.save.flush?.();
      const lyr = p.trackIds.filter((id) => store.tracks.get(id)?.group === 'casual').length;
      return { left: left.length, n: p.trackIds.length, lyr };
    }, inst);
    ok(r1.left === 0, `Casual에서 가사 없는 곡이 빠짐(남은 ${r1.left}, Casual ${r1.n}곡 중 가사 있는 곡 ${r1.lyr})`);
    await page.waitForTimeout(500);
    await page.reload();
    await unlock(page);
    const back = await page.evaluate((id) => window.__sp.store.s.playlists.find((x) => x.name === 'Casual').trackIds.includes(id), inst[0]);
    ok(back, '사용자가 다시 넣은 곡은 그대로 둠');
    await page.evaluate((id) => { // 시험으로 넣은 것 되돌리기
      const { store } = window.__sp;
      const p = store.s.playlists.find((x) => x.name === 'Casual');
      p.trackIds = p.trackIds.filter((x) => x !== id);
      store.save(); store.save.flush?.();
    }, inst[0]);

    // 앨범 격자
    if (vp === 'phone') { await page.click('#btn-side2'); await page.waitForTimeout(300); }
    await page.click('#nav-library .nav-item[data-icon="album"]');
    await page.waitForTimeout(1500);
    const g = await page.evaluate(() => ({ cards: document.querySelectorAll('.al-card').length, imgs: document.querySelectorAll('.al-cover img').length,
      meta: document.querySelector('#list-meta').textContent, title: document.querySelector('#list-title').textContent }));
    ok(g.cards > 30, `앨범 ${g.cards}장, 표지 ${g.imgs}장 · ${g.title} · ${g.meta}`);
    await page.locator('#list').screenshot({ path: path.join(out, `${vp}-albums.png`) });
    // 첫 앨범과 여러 장짜리 앨범(디스크 머리) — 곡 목록이 드러나지 않게 이름은 적지 않는다
    const nCards = await page.locator('.al-card').count();
    let multi = -1;
    for (let i = 1; i < nCards && multi < 0; i++) {
      await page.locator('.al-card').nth(i).click();
      await page.waitForTimeout(250);
      if (await page.$('#rows .row.disc-start')) multi = i;
      await page.click('#list-crumb');
      await page.waitForTimeout(150);
    }
    ok(multi > 0, '여러 장짜리 앨범을 찾음');
    for (const [k, i] of [['first', 0], ['multi', Math.max(0, multi)]]) {
      const name = await page.locator('.al-card .al-t1').nth(i).textContent();
      await page.locator('.al-card').nth(i).click();
      await page.waitForTimeout(1200);
      const a = await page.evaluate(() => ({ title: document.querySelector('#list-title').textContent, meta: document.querySelector('#list-meta').textContent,
        nos: [...document.querySelectorAll('#rows .row .n')].slice(0, 40).map((x) => x.textContent).join(','),
        discs: [...document.querySelectorAll('#rows .row.disc-start')].map((x) => x.dataset.disc).join('/'), art: !!document.querySelector('.list-art img') }));
      ok(a.title === name, `${a.title} · ${a.meta} · 표지 ${a.art ? '있음' : '없음'} · 번호 ${a.nos}${a.discs ? ` · ${a.discs}` : ''}`);
      await page.locator('#list').screenshot({ path: path.join(out, `${vp}-album-${k}.png`) });
      await page.click('#list-crumb');
      await page.waitForTimeout(500);
    }
    // 앨범에서 재생하면 재생 출처가 그 앨범
    await page.locator('.al-card').first().click();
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
