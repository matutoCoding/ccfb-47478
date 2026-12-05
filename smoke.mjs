// 无头浏览器冒烟测试:验证页面加载、IndexedDB 灌库、WebGL2 渲染与各页面切换无控制台错误。
import { chromium } from 'playwright-core';

const errors = [];
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('CONSOLE: ' + m.text());
});
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

await page.goto('http://localhost:5199/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

// 作品库应灌入 20 个种子
const cardCount = await page.locator('.art-card').count();
console.log('art-card count =', cardCount);

// WebGL 缩略图 canvas 是否有内容(取像素)
const thumbOk = await page.evaluate(() => {
  const c = document.querySelector('.art-card canvas');
  if (!c) return 'no canvas';
  const gl = c.getContext('2d');
  const d = gl.getImageData(c.width / 2, c.height / 2, 1, 1).data;
  return Array.from(d).join(',');
});
console.log('thumb center pixel =', thumbOk);

// 打开第一件作品进刻剪页
await page.locator('.art-card [data-act="open"]').first().click();
await page.waitForTimeout(800);
const editorVisible = await page.locator('#editor').count();
console.log('editor mounted =', editorVisible);

// 实时预览 canvas 的 WebGL 绘制结果
const glPixel = await page.evaluate(() => {
  const c = document.querySelector('#live');
  if (!c) return 'no live canvas';
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  // canvas 已被渲染器占用 context,这里只能读尺寸
  return `${c.width}x${c.height}`;
});
console.log('live canvas size =', glPixel);

// 切到展开预览并打开逆光
await page.click('#toPreview');
await page.waitForTimeout(800);
await page.check('#backlight');
await page.waitForTimeout(700);
const issues = await page.locator('.issue').count();
console.log('preview issue blocks =', issues);

// 走新建流程:纸样 -> 折法 -> 工作台
await page.click('[data-tab="paper"]');
await page.waitForTimeout(300);
await page.click('[data-paper="lazer"]');
await page.click('#next');
await page.waitForTimeout(300);
await page.click('[data-fold="mi"]');
await page.click('#create');
await page.waitForTimeout(800);
const newEditor = await page.locator('#editor').count();
console.log('new mi artwork editor =', newEditor);

// 在编辑画布上点击刻一个孔
const box = await page.locator('#editor').boundingBox();
await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.5);
await page.waitForTimeout(600);
const cutCount = await page.evaluate(async () => {
  const { getAllArtworks } = await import('/src/data/db.ts');
  const all = await getAllArtworks();
  return all.map((a) => a.cuts.length);
});
console.log('cuts after hole click, max =', Math.max(...cutCount));

// 教学页
await page.click('[data-tab="teach"]');
await page.waitForTimeout(400);
const steps = await page.locator('.teach-step').count();
console.log('teach steps =', steps);

// 截图存档:作品库、刻剪、逆光预览
await page.click('[data-tab="gallery"]');
await page.waitForTimeout(600);
await page.screenshot({ path: 'shots/gallery.png', fullPage: true });
await page.locator('.art-card [data-act="open"]').first().click();
await page.waitForTimeout(700);
await page.screenshot({ path: 'shots/cut.png' });
await page.click('#toPreview');
await page.waitForTimeout(600);
await page.check('#backlight');
await page.waitForTimeout(700);
await page.screenshot({ path: 'shots/preview-backlight.png' });
console.log('screenshots saved');

// 复制改版
await page.click('[data-tab="gallery"]');
await page.waitForTimeout(500);
const before = await page.locator('.art-card').count();
await page.locator('.art-card [data-act="copy"]').first().click();
await page.waitForTimeout(600);
const after = await page.locator('.art-card').count();
console.log('copy: cards', before, '->', after);

// SVG 导出:拦截下载,验证返回的是合法 SVG
const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('.art-card [data-act="open"]').first().click().then(() => page.waitForTimeout(500)).then(() => page.click('#toPreview')).then(() => page.waitForTimeout(500)).then(() => page.click('#export')),
]);
const path = await download.path();
const fs = await import('node:fs');
const svg = fs.readFileSync(path, 'utf8');
console.log('svg export bytes =', svg.length, 'has <svg> =', svg.includes('<svg'), 'has cut path =', svg.includes('<path'));

console.log('CONSOLE/PAGE ERRORS:', errors.length ? errors : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
