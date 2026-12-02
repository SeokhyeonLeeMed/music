// 로고 SVG → 앱 아이콘 PNG(일반·마스커블·애플·favicon)
//   node tools/render_icons.cjs web/icons/logo.svg web/icons           (만들기)
//   node tools/render_icons.cjs web/icons/logo.svg <폴더> preview     (확인 시트 logo-sheet.png)
const fs = require('fs');
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../fretaid/node_modules/playwright'));
const [src, outDir, mode] = process.argv.slice(2);
const svg = fs.readFileSync(src, 'utf8');
const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const BG = '#16120e';
// 배경을 깔고 가운데에 축소해 넣은 변형(마스커블·애플)
const wrap = (scale, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg ? `<rect width="512" height="512" fill="${bg}"/>` : ''}<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${inner}</g></svg>`;
const variants = {
  any: wrap(1, null),
  maskable: wrap(0.70, BG),
  apple: wrap(0.8, BG),
};
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const page = await b.newPage({ deviceScaleFactor: 1 });
  const shot = async (svgText, size, file) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent"><img style="display:block;width:${size}px;height:${size}px" src="data:image/svg+xml;base64,${Buffer.from(svgText).toString('base64')}"></body></html>`);
    await page.waitForTimeout(50);
    await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  };
  fs.mkdirSync(outDir, { recursive: true });
  if (mode === 'preview') {
    // 확인 시트: 밝은·어두운 바탕에 512/128/48/32/16, 그리고 마스커블을 원·둥근 사각형으로 잘라 본 것
    const sizes = [256, 128, 48, 32, 16];
    const cell = (bg) => sizes.map((s) => `<div style="display:flex;align-items:center;justify-content:center;width:270px;height:270px;background:${bg}"><img width="${s}" height="${s}" src="data:image/svg+xml;base64,${Buffer.from(variants.any).toString('base64')}"></div>`).join('');
    const mk = Buffer.from(variants.maskable).toString('base64');
    const html = `<html><body style="margin:0;font:12px sans-serif">
      <div style="display:flex">${cell('#ffffff')}</div><div style="display:flex">${cell('#202124')}</div>
      <div style="display:flex;gap:30px;padding:20px;background:#e9e9e9">
        <img width="200" style="border-radius:50%" src="data:image/svg+xml;base64,${mk}">
        <img width="200" style="border-radius:44px" src="data:image/svg+xml;base64,${mk}">
        <img width="200" style="border-radius:44px" src="data:image/svg+xml;base64,${Buffer.from(variants.apple).toString('base64')}">
      </div></body></html>`;
    await page.setViewportSize({ width: 1350, height: 780 });
    await page.setContent(html);
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(outDir, 'logo-sheet.png') });
  } else {
    await shot(variants.any, 512, path.join(outDir, 'icon-512.png'));
    await shot(variants.any, 192, path.join(outDir, 'icon-192.png'));
    await shot(variants.any, 32, path.join(outDir, 'favicon-32.png'));
    await shot(variants.maskable, 512, path.join(outDir, 'maskable-512.png'));
    await shot(variants.maskable, 192, path.join(outDir, 'maskable-192.png'));
    await shot(variants.apple, 180, path.join(outDir, 'apple-touch-icon.png'));
    fs.writeFileSync(path.join(outDir, 'logo-maskable.svg'), variants.maskable);
  }
  await b.close();
})();
