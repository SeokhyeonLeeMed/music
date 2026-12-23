// 화면 어디에도 null·undefined·NaN 글자가 찍히지 않는지: 탭·목록·무대·창·메뉴를 모두 열고 글자와 툴팁·이름표를 훑는다.
//   python tools/test/serve.py   (또는 SP_SITE=사이트 주소)
//   node tools/test/null_text.cjs
const fs = require('fs');
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../../fretaid/node_modules/playwright'));
const SITE = process.env.SP_SITE || 'http://127.0.0.1:8791/';
const PWFILE = path.join(__dirname, '../../../general_assistant/_secret/password.txt');
let fails = 0;
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await (await browser.newContext({ viewport: { width: 1320, height: 820 } })).newPage();
  // 캔버스 글자(카세트 이름표·레코드 라벨)와 무대 그림에 쓰는 글자도 본다
  await page.addInitScript(() => {
    window.__drawn = new Set();
    for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) for (const k of ['fillText', 'strokeText']) { const f = C.prototype[k]; C.prototype[k] = function (s, ...a) { if (/(^|[^A-Za-z])(null|undefined|NaN)(?![A-Za-z])/.test(String(s))) window.__drawn.add(String(s).slice(0, 40)); return f.call(this, s, ...a); }; }
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/music/p/s.bin*', (r) => r.abort()); // 진짜 공부 기록은 건드리지 않는다
  await page.goto(SITE);
  await page.waitForFunction(() => window.__sp || document.querySelector('.lock input[type=password]'), null, { timeout: 30000 });
  if (await page.$('.lock')) {
    await page.fill('.lock input[type=password]', fs.readFileSync(PWFILE, 'utf8').trim()); // 출력 금지
    await page.click('.lock-btn');
    await page.waitForFunction(() => window.__sp, null, { timeout: 60000 });
  }
  const scan = async (where) => {
    await page.waitForTimeout(250);
    const bad = await page.evaluate(() => {
      const re = /(^|[^A-Za-z])(null|undefined|NaN)(?![A-Za-z])|\[object /, out = [];
      const at = (e) => { const p = []; for (; e && e !== document.body && p.length < 4; e = e.parentElement) p.unshift(e.id ? `#${e.id}` : `${e.localName}${e.classList[0] ? `.${e.classList[0]}` : ''}`); return p.join(' > '); };
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const n = w.currentNode; if (!/SCRIPT|STYLE/.test(n.parentElement.tagName) && re.test(n.data)) out.push(`${at(n.parentElement)}: ${n.data.trim().slice(0, 40)}`); }
      for (const e of document.body.querySelectorAll('*')) for (const a of e.attributes) if (/^(title|aria-label|placeholder|value|data-tip|src|href|alt)$/.test(a.name) && re.test(a.value)) out.push(`${at(e)}[${a.name}]`);
      for (const s of window.__drawn) out.push(`캔버스: ${s}`); window.__drawn.clear();
      if (re.test(document.title)) out.push(`문서 제목: ${document.title}`);
      return [...new Set(out)];
    });
    if (bad.length) fails++;
    console.log(`${bad.length ? '  틀림' : '  ok '} ${where}${bad.length ? `\n      ${bad.join('\n      ')}` : ''}`);
  };
  const run = (f, a) => page.evaluate(f, a);
  await scan('첫 화면');
  for (const t of ['music', 'sound', 'study', 'look']) { await run((x) => window.__sp.setTab(x), t); await scan(`탭 ${t}`); }
  for (const v of ['home', 'library', 'fav', 'recent', 'albums']) { await run((x) => { window.__sp.setTab('music'); window.__sp.list.setView(x); }, v); await scan(`목록 ${v}`); }
  const mixes = await run(() => window.__sp.store.mixes().map((m) => m.id));
  for (const m of mixes) { await run((x) => window.__sp.list.setView('mix', x), m); await scan(`믹스 ${m}`); }
  await page.locator('#rows .row').first().click({ button: 'right' }); await scan('곡 메뉴');
  // 곡 메뉴 항목을 하나씩: 정보·플레이리스트에 담기 같은 창
  const items = await page.locator('.menu button:visible, #menu button:visible').allTextContents(); await page.keyboard.press('Escape');
  for (const it of items.filter((x) => /정보|고치|편집|추가|담기/.test(x))) {
    await page.locator('#rows .row').first().click({ button: 'right' });
    await page.locator('.menu button:visible, #menu button:visible', { hasText: it }).first().click({ timeout: 1500 }).catch(() => {});
    await scan(`곡 메뉴 → ${it.trim()}`); await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape');
  }
  await run(() => window.__sp.setTab('look'));
  const stages = await page.$$eval('#pane-look .st-tile', (b) => b.map((x) => x.dataset.stage));
  for (const s of stages) for (const g of ['2D', '3D']) {
    await page.click(`#pane-look .st-tile[data-stage="${s}"]`);
    const b = page.locator('#look-mode button', { hasText: new RegExp(`^${g}$`) }); if (await b.count()) await b.click(); else if (g === '3D') continue;
    await page.waitForTimeout(500); await scan(`무대 ${s} ${g}`);
  }
  // 화면에 보이는 단추를 하나씩 눌러 뜨는 창·메뉴(설정은 탭마다)
  const ids = await page.$$eval('button[id]', (b) => b.map((x) => x.id));
  for (const id of ids.filter((x) => !/play|next|prev|shuffle|repeat|lock|full/i.test(x))) {
    for (const t of ['music', 'sound', 'study', 'look']) { await run((x) => window.__sp.setTab(x), t); if (await page.locator(`#${id}`).isVisible().catch(() => false)) break; }
    if (!(await page.locator(`#${id}`).isVisible().catch(() => false))) continue;
    await page.locator(`#${id}`).click({ timeout: 1500 }).catch(() => {});
    await scan(`단추 ${id}`);
    const tabs = page.locator('dialog button[role=tab]:visible, .dialog .tabs button:visible, .dlg-tabs button:visible');
    for (let i = 0; i < await tabs.count(); i++) { await tabs.nth(i).click(); await scan(`  ${id} 창의 탭 ${await tabs.nth(i).textContent()}`); }
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape');
  }
  if (errors.length) { fails++; console.log('  틀림 오류:', errors.join(' / ')); }
  await browser.close();
  console.log(fails ? `틀림 ${fails}곳` : '모두 맞음');
  process.exit(fails ? 1 : 0);
})();
