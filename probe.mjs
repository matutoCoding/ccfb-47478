import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await page.goto('http://localhost:5199/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

await page.locator('.art-card [data-act="open"]').first().click();
await page.waitForTimeout(1000);

const probe = await page.evaluate(() => {
  const out = {};
  const wrap = document.querySelector('.canvas-wrap');
  out.editorExists = !!document.querySelector('#editor');
  out.liveExists = !!document.querySelector('#live');
  out.wrapText = wrap ? wrap.textContent.slice(0, 200) : null;
  const allCanvases = [...document.querySelectorAll('canvas')].map((c) => ({
    id: c.id, w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight,
  }));
  out.canvases = allCanvases;
  // 缩略图取多个像素
  const t = document.querySelector('.art-card canvas');
  if (t) {
    const c = t.getContext('2d');
    const pts = [];
    for (const [x, y] of [[10, 10], [t.width / 2, t.height / 2], [2, 2], [t.width - 5, t.height - 5]]) {
      pts.push([x, y, Array.from(c.getImageData(x, y, 1, 1).data)]);
    }
    out.thumbPixels = pts;
  }
  out.webgl2 = !!document.createElement('canvas').getContext('webgl2');
  return out;
});
console.log(JSON.stringify(probe, null, 2));
await browser.close();
