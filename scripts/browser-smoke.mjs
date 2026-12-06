/**
 * 无头浏览器冒烟测试（puppeteer-core + 系统 Chrome）：
 * 逐路由加载、收集控制台/页面错误、验证关键 DOM 与 WebGL、
 * 在教学页运行浏览器内引擎自检、在刻剪页模拟手绘、在预览页切换逆光。
 * 运行：node scripts/browser-smoke.mjs
 */
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';

const errors = [];
const consoleErrors = [];
const log = (m) => console.log(`[smoke] ${m}`);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-dev-shm-usage',
  ],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  page.on('console', (msg) => {
    const t = msg.type();
    if (t === 'error') consoleErrors.push(msg.text());
    if (t === 'error' || t === 'warning') console.log(`  console.${t}: ${msg.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log(`  PAGEERROR: ${String(e).slice(0, 300)}`); });
  await page.evaluateOnNewDocument(() => {
    window.addEventListener('unhandledrejection', (e) => {
      console.log('  UNHANDLED REJECTION:', String(e.reason).slice(0, 300));
    });
  });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function gotoRoute(hash, waitMs = 900) {
    await page.goto(BASE + hash, { waitUntil: 'networkidle0', timeout: 30000 });
    await sleep(waitMs);
  }

  // 1. 纸样页
  await gotoRoute('#/paper');
  const paperCards = await page.$$eval('.paper-card', (els) => els.length);
  log(`纸样页 paper-cards=${paperCards}`);
  if (paperCards !== 2) errors.push(`纸样卡片数 ${paperCards} != 2`);
  const sizeInput = await page.$eval('#widthInput', (el) => el.value);
  log(`纸样页当前宽=${sizeInput}`);

  // 2. 折法页
  await gotoRoute('#/fold');
  const foldCards = await page.$$eval('.fold-card', (els) => els.length);
  const foldSvgs = await page.$$eval('.fold-diagram svg', (els) => els.length);
  log(`折法页 fold-cards=${foldCards} diagrams=${foldSvgs}`);
  if (foldCards !== 3 || foldSvgs !== 3) errors.push('折法页卡片/图数量错误');
  // 切换米字折（会把当前作品 seed-07 已是 mi；点第三张卡的卡片体）
  await page.$$eval('.fold-card', (els) => els[2].click());
  await sleep(400);

  // 3. 作品库
  await gotoRoute('#/gallery', 1200);
  await page.waitForFunction(() => document.querySelectorAll('.work-card').length >= 20, { timeout: 15000 });
  const workCards = await page.$$eval('.work-card', (els) => els.length);
  const thumbImgs = await page.$$eval('.thumb-wrap img', (els) => els.filter((i) => i.src.startsWith('data:')).length);
  log(`作品库 work-cards=${workCards} dataURL 缩略图=${thumbImgs}`);
  if (workCards < 20) errors.push(`作品库卡片 ${workCards} < 20`);
  if (thumbImgs < 20) errors.push(`缩略图 dataURL ${thumbImgs} < 20`);

  // 4. 教学页 + 浏览器内自检
  await gotoRoute('#/learn', 800);
  await page.click('#runTest');
  await page.waitForFunction(() => {
    const t = document.querySelector('#selftestBox')?.textContent || '';
    return t.includes('自检结果：') && t.includes('0 失败');
  }, { timeout: 30000 });
  const testText = await page.$eval('#selftestBox', (el) => el.textContent);
  const m = testText.match(/自检结果：(\d+) 通过 \/ (\d+) 失败/);
  log(`教学页自检: ${m ? `${m[1]} 通过 / ${m[2]} 失败` : '未找到结果'}`);
  if (!m || m[2] !== '0') errors.push('浏览器内自检存在失败');
  const caseCards = await page.$$eval('.case-card', (els) => els.length);
  log(`教学页案例卡=${caseCards}`);
  if (caseCards !== 20) errors.push(`案例卡 ${caseCards} != 20`);
  const mapSvgs = await page.$$eval('.panel svg', (els) => els.length);
  log(`教学页映射/图解 SVG 数=${mapSvgs}`);

  // 5. 刻剪页 + 手绘交互
  await gotoRoute('#/cut', 1400);
  const glInfo = await page.evaluate(() => {
    const c = document.querySelector('.stage .gl-canvas');
    if (!c) return { ok: false, reason: 'no gl canvas' };
    const gl = c.getContext('webgl2') || c.getContext('webgl2');
    return { ok: !!gl, w: c.width, h: c.height, clientW: c.clientWidth, clientH: c.clientHeight };
  });
  log(`刻剪页 WebGL 画布: ${JSON.stringify(glInfo)}`);
  if (!glInfo.ok) errors.push('刻剪页 WebGL2 上下文不可用');
  const toolCount = await page.$$eval('.tool-btn', (els) => els.length);
  log(`工具按钮=${toolCount}`);

  // 模拟手绘：在舞台中央拖一条线（当前工具默认 cut）
  const stage = await page.$('.stage');
  const box = await stage.boundingBox();
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  await page.mouse.move(cx - 60, cy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(cx - 60 + i * 10, cy + Math.sin(i * 0.9) * 26, { steps: 2 });
    await sleep(12);
  }
  await page.mouse.up();
  await sleep(700);
  const pathRows = await page.$$eval('.path-row', (els) => els.length);
  log(`手绘后刀路列表行数=${pathRows}`);
  if (pathRows < 1) errors.push('手绘提交后未出现刀路');
  const miniBadge = await page.$eval('#miniBadge', (el) => el.textContent.trim());
  log(`迷你检查徽标=${miniBadge}`);

  // 撤销
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await sleep(400);
  const pathRowsAfterUndo = await page.$$eval('.path-row', (els) => els.length);
  log(`撤销后刀路行数=${pathRowsAfterUndo}`);

  // 6. 展开预览页 + 逆光切换 + 检查面板
  await gotoRoute('#/preview', 1600);
  const verdict = await page.$eval('.verdict-banner h3', (el) => el.textContent).catch(() => '');
  const findingCount = await page.$$eval('.finding-item', (els) => els.length);
  const statNums = await page.$$eval('.stat-box .num', (els) => els.map((e) => e.textContent));
  log(`预览页判定=${verdict} findings=${findingCount} stats=${JSON.stringify(statNums)}`);
  const previewGl = await page.evaluate(() => {
    const c = document.querySelector('.preview-stage .gl-canvas');
    return c ? { w: c.width, h: c.height } : null;
  });
  log(`预览 GL 画布=${JSON.stringify(previewGl)}`);
  await page.click('#modeBack');
  await sleep(700);
  const backActive = await page.$eval('#modeBack', (el) => el.classList.contains('active'));
  log(`逆光模式激活=${backActive}`);
  if (!backActive) errors.push('逆光开关未激活');
  await page.click('#ovCheck');
  await sleep(300);
  await page.click('#ovCheck');
  await sleep(300);
  // 阈值滑块
  await page.evaluate(() => {
    const s = document.querySelector('#thinSlider');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(s, '3.2');
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(700);
  const thinVal = await page.$eval('#thinVal', (el) => el.textContent);
  log(`阈值调节后=${thinVal}`);

  // 7. 作品库复制改版流程（回到库点第一张卡的「复制改版」，轮询跳转）
  await gotoRoute('#/gallery', 1200);
  await page.waitForFunction(() => document.querySelectorAll('.work-card').length >= 20, { timeout: 15000 });
  const firstCard = (await page.$$('.work-card'))[0];
  const cardBtns = await firstCard.$$('.work-actions .btn');
  const cardName = await firstCard.$eval('h3', (el) => el.textContent);
  log(`复制改版目标首张卡=${cardName}，按钮数=${cardBtns.length}`);
  await cardBtns[2].click();
  let navigated = false;
  let copyRows = 0;
  for (let i = 0; i < 20; i++) {
    await sleep(300);
    if (page.url().includes('#/cut')) {
      navigated = true;
      copyRows = await page.$$eval('.path-row', (els) => els.length).catch(() => 0);
      if (copyRows > 0) break;
    }
  }
  log(`复制改版后 navigated=${navigated} 刻剪页刀路行=${copyRows}`);
  if (!navigated) errors.push('复制改版后未跳转到刻剪页');
  if (copyRows < 1) errors.push('改版作品未携带原刀路');

  await sleep(500);
  log(`\n=== 结果: ${errors.length} 页面错误, ${consoleErrors.length} console.error ===`);
  if (consoleErrors.length) {
    // 过滤掉 SwiftShader/GPU 相关噪声
    const meaningful = consoleErrors.filter((t) => !/swiftshader|GPU|gpu|WebGL.*fallback|ANGLE|D3D|font/i.test(t));
    for (const t of meaningful.slice(0, 15)) console.log('  CONSOLE-ERR:', t.slice(0, 300));
    if (meaningful.length) errors.push(...meaningful.map((t) => `console: ${t.slice(0, 200)}`));
  }
  if (errors.length) {
    console.error('\nSMOKE FAILURES:\n' + errors.map((e) => `- ${e}`).join('\n'));
    process.exitCode = 1;
  } else {
    console.log('\nSMOKE OK ✅');
  }
} catch (e) {
  console.error('SMOKE CRASH:', e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
