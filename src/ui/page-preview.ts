/**
 * 页面四：展开预览
 * - 大尺寸 WebGL2 展开图（与刻剪页同一套折叠映射 + 同一掩膜）。
 * - 检查叠加：碎片区域红色高亮 + 编号；细桥在最窄点画危险/偏细标记与实测宽度；
 *   可叠加折痕。点击右侧 finding 可镜头定位。
 * - 贴窗逆光模式：自研透光着色，剪缝/刻孔透出窗光，纸体红调透射。
 * - 细连接阈值可调；导出 SVG 剪线稿 / 打印。
 */
import { h, toast } from '../ui/dom';
import { store } from '../state';
import { checkArtwork, type BuiltCheck } from '../core/check';
import { PaperRenderer, sheetQuad } from '../render/paper-gl';
import { fitCamera, zoomAt, panBy, mmToScreen, type Camera } from '../render/camera';
import { downloadSVG, printCutSheet } from '../export/sheet';
import type { Artwork, CheckReport } from '../core/types';

export function mountPreview(root: HTMLElement): () => void {
  const currentArt = store.current();
  if (!currentArt) {
    root.appendChild(h('div', { class: 'panel', style: { padding: '60px', textAlign: 'center' } },
      h('h2', { style: { marginBottom: '10px' } }, '还没有可预览的作品'),
      h('button', { class: 'btn btn-primary', onClick: () => (location.hash = '#/gallery') }, '去作品库选择'),
    ));
    return () => {};
  }
  const art: Artwork = currentArt;

  let alive = true;
  let built: BuiltCheck | null = null;
  let cam: Camera = { scale: 1, ox: 0, oy: 0, cssW: 800, cssH: 600 };
  let colorLayer: HTMLCanvasElement | null = null;
  let raf = 0;
  let checkTimer: ReturnType<typeof setTimeout> | null = null;

  const page = h('div', { class: 'page' });
  root.appendChild(page);
  page.appendChild(h('div', { class: 'page-head' },
    h('div', {},
      h('h1', {}, '展开预览'),
      h('div', { class: 'desc' }, `「${art.name}」展开后的完整图案。折叠剪线经映射逐副本展开，与刻剪页同源；检查器在同一栅格上查找断开碎片与过细连接。`),
    ),
    h('div', { class: 'page-actions no-print' },
      h('button', { class: 'btn', onClick: () => { downloadSVG(art); toast('已导出剪线稿 SVG', 'ok'); } }, '⬇ 导出剪线稿'),
      h('button', { class: 'btn btn-primary', onClick: () => printCutSheet(art) }, '🖨 打印剪线稿'),
    ),
  ));

  const layout = h('div', { class: 'preview-layout' });
  page.appendChild(layout);

  // ---------- 舞台 ----------
  const stage = h('div', { class: 'preview-stage' });
  layout.appendChild(stage);
  const glCanvas = h('canvas', { class: 'gl-canvas' }) as HTMLCanvasElement;
  const overlay = h('canvas', { class: 'overlay-canvas' }) as HTMLCanvasElement;
  stage.append(glCanvas, overlay);
  const octx = overlay.getContext('2d')!;
  let dpr = Math.min(2, window.devicePixelRatio || 1);

  // 控制卡
  const controls = h('div', { class: 'preview-controls no-print' });
  stage.appendChild(controls);
  const lightSeg = h('div', { class: 'seg' },
    h('button', { class: 'seg-btn', id: 'modeNormal' }, '常规'),
    h('button', { class: 'seg-btn', id: 'modeBack' }, '贴窗逆光'),
  );
  const overlaySeg = h('div', { class: 'seg' },
    h('button', { class: 'seg-btn', id: 'ovCheck' }, '检查叠加'),
    h('button', { class: 'seg-btn', id: 'ovCrease' }, '折痕'),
  );
  const slider = h('input', { type: 'range', min: '0.8', max: '4', step: '0.1', value: String(store.settings.thinWidthMm), id: 'thinSlider' }) as HTMLInputElement;
  const sliderVal = h('span', { class: 'small', id: 'thinVal', style: { fontWeight: 700, color: 'var(--red-deep)' } }, `${store.settings.thinWidthMm.toFixed(1)} mm`);
  controls.appendChild(h('div', { class: 'control-card' },
    h('div', { class: 'cc-title' }, '观看模式'), lightSeg,
  ));
  controls.appendChild(h('div', { class: 'control-card' },
    h('div', { class: 'cc-title' }, '叠加层'), overlaySeg,
  ));
  controls.appendChild(h('div', { class: 'control-card' },
    h('div', { class: 'cc-title', style: { display: 'flex', justifyContent: 'space-between' } }, h('span', {}, '细连接阈值'), sliderVal),
    slider,
    h('div', { class: 'hint' }, '纸桥全宽小于该值即提示；危险阈值 0.9mm。'),
  ));

  const tools = h('div', { class: 'preview-tools no-print' },
    h('button', { class: 'btn btn-sm btn-icon', title: '放大', id: 'zIn' }, '＋'),
    h('button', { class: 'btn btn-sm btn-icon', title: '缩小', id: 'zOut' }, '－'),
    h('button', { class: 'btn btn-sm', title: '适应窗口', id: 'zFit' }, '适应'),
  );
  stage.appendChild(tools);
  const legend = h('div', { class: 'preview-legend' },
    h('span', {}, h('span', { class: 'legend-dot', style: { background: 'var(--danger)' } }), '断开碎片'),
    h('span', {}, h('span', { class: 'legend-dot', style: { background: 'var(--warn)' } }), '偏细连接'),
    h('span', {}, h('span', { class: 'legend-dot', style: { background: 'var(--gold)' } }), '镂空孔'),
  );
  stage.appendChild(legend);

  let gl: PaperRenderer | null = null;
  try { gl = new PaperRenderer(glCanvas); } catch (e) { console.error(e); }

  function resizeOverlay() {
    const w = stage.clientWidth, h = stage.clientHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    overlay.width = Math.round(w * dpr);
    overlay.height = Math.round(h * dpr);
  }
  function fitView(rect?: { x: number; y: number; w: number; h: number }) {
    const w = stage.clientWidth, h = stage.clientHeight;
    const r = rect ?? { x: 0, y: 0, w: art.paper.widthMm, h: art.paper.heightMm };
    cam = fitCamera(r, w, h, rect ? 60 : 46);
    resizeOverlay();
    scheduleRender();
  }

  // ---------- 检查 ----------
  const panel = h('aside', { class: 'check-panel' });
  layout.appendChild(panel);

  function runCheck() {
    if (!alive) return;
    built = checkArtwork(art, { thinWidthMm: store.settings.thinWidthMm, dangerWidthMm: store.settings.dangerWidthMm });
    if (gl) gl.setMask(built.mask);
    buildColorLayer(built.report);
    renderPanel(built.report);
    syncControls();
    scheduleRender();
  }
  function scheduleCheck() {
    if (checkTimer) clearTimeout(checkTimer);
    checkTimer = setTimeout(runCheck, 160);
  }

  function buildColorLayer(r: CheckReport) {
    const mask = built!.mask;
    const cv = document.createElement('canvas');
    cv.width = mask.gw; cv.height = mask.gh;
    const c = cv.getContext('2d')!;
    const img = c.createImageData(mask.gw, mask.gh);
    const fragSet = new Set(r.overlay.fragmentLabels);
    const labels = r.overlay.labels;
    for (let i = 0; i < mask.gw * mask.gh; i++) {
      const lab = labels[i];
      if (lab && fragSet.has(lab)) {
        const o = i * 4;
        img.data[o] = 214; img.data[o + 1] = 58; img.data[o + 2] = 42; img.data[o + 3] = 96;
      }
    }
    c.putImageData(img, 0, 0);
    colorLayer = cv;
  }

  function verdictBanner(r: CheckReport) {
    const map = {
      ok: { cls: 'verdict-ok', icon: '✓', title: '检查通过：连接完整', msg: `未发现断开碎片或低于 ${store.settings.thinWidthMm.toFixed(1)}mm 的细桥。` },
      warning: { cls: 'verdict-warning', icon: '!', title: '有需要留意的连接', msg: '存在偏细纸桥、碎屑或路径提示，建议按下方列表定位查看。' },
      danger: { cls: 'verdict-danger', icon: '✕', title: '发现断连 / 危险细桥', msg: '展开后可能有碎片脱落或纸桥撕裂，请回到刻剪调整刀路。' },
    }[r.verdict];
    return h('div', { class: `verdict-banner ${map.cls}` },
      h('div', { class: 'v-icon' }, map.icon),
      h('div', {}, h('h3', {}, map.title), h('p', {}, map.msg)),
    );
  }

  function renderPanel(r: CheckReport) {
    panel.innerHTML = '';
    panel.appendChild(verdictBanner(r));
    const stat = h('div', { class: 'stat-row' },
      statBox(r.fragments.length, '断开碎片', r.fragments.some((f) => !f.debris) ? 'danger' : r.fragments.length ? 'warn' : 'ok'),
      statBox(r.necks.length, '细连接', r.necks.some((n) => n.severity === 'danger') ? 'danger' : r.necks.length ? 'warn' : 'ok'),
      statBox(r.holes.length, '镂空孔', 'ok'),
      statBox(`${r.cutLengthMm.toFixed(0)}`, '刀路总长 mm', ''),
    );
    panel.appendChild(stat);

    const listPanel = h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, '检查发现'), h('span', { class: 'sub' }, '点击可定位')),
      h('div', { class: 'panel-body' }, h('div', { class: 'finding-list', id: 'findingList' })),
    );
    panel.appendChild(listPanel);
    const list = listPanel.querySelector('#findingList') as HTMLDivElement;

    const items: { dot: string; title: string; desc: string; focus: () => void }[] = [];
    r.fragments.forEach((f, idx) => items.push({
      dot: 'fragment',
      title: `${f.debris ? '碎屑' : '断开碎片'} #${idx + 1} · ${f.areaMm2.toFixed(0)} mm²`,
      desc: `位置 (${f.centroid.x.toFixed(0)}, ${f.centroid.y.toFixed(0)}) mm，展开后为独立纸件`,
      focus: () => focusRect(f.bbox),
    }));
    r.necks.forEach((n) => items.push({
      dot: n.severity === 'danger' ? 'danger' : 'thin',
      title: `${n.severity === 'danger' ? '危险细桥' : '偏细连接'} · 实测约 ${n.widthMm.toFixed(1)} mm`,
      desc: `最窄点 (${n.x.toFixed(0)}, ${n.y.toFixed(0)})，连接 ${n.cores} 个厚区；建议加宽到 ≥ ${store.settings.thinWidthMm.toFixed(1)}mm`,
      focus: () => focusPoint(n.x, n.y),
    }));
    r.issues.forEach((i) => items.push({
      dot: 'issue',
      title: i.name || '路径问题',
      desc: i.message,
      focus: () => { location.hash = '#/cut'; },
    }));
    if (!items.length) list.appendChild(h('div', { class: 'finding-empty' }, '✓ 未发现断连与细连接问题'));
    for (const it of items) {
      list.appendChild(h('div', { class: 'finding-item', onClick: it.focus },
        h('span', { class: `finding-dot ${it.dot}` }),
        h('div', {}, h('div', { class: 'f-title' }, it.title), h('div', { class: 'f-desc' }, it.desc)),
      ));
    }

    panel.appendChild(h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, '贴窗逆光 & 打印')),
      h('div', { class: 'panel-body' },
        h('p', { class: 'small muted', style: { marginTop: 0 } }, '切换到「贴窗逆光」可模拟作品贴在窗上：剪缝与刻孔透进天光，红宣呈暖红透射、蜡光纸更亮匀，刀口有纤维散射。'),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-sm', onClick: () => { store.updateSettings({ backlight: !store.settings.backlight }); } }, '切换逆光'),
          h('button', { class: 'btn btn-sm btn-primary', onClick: () => printCutSheet(art) }, '打印剪线稿'),
          h('button', { class: 'btn btn-sm', onClick: () => downloadSVG(art) }, '下载 SVG'),
        ),
      ),
    ));
  }

  function statBox(num: number | string, lbl: string, cls: string) {
    return h('div', { class: `stat-box ${cls}` }, h('div', { class: 'num' }, String(num)), h('div', { class: 'lbl' }, lbl));
  }

  function focusRect(b: { x: number; y: number; w: number; h: number }) {
    fitView({ x: b.x - b.w * 0.6, y: b.y - b.h * 0.6, w: b.w * 2.2, h: b.h * 2.2 });
    toast('已定位到问题区域', 'info', 1200);
  }
  function focusPoint(x: number, y: number) {
    fitView({ x: x - 22, y: y - 22, w: 44, h: 44 });
  }

  // ---------- 叠加绘制 ----------
  function drawOverlay() {
    const w = stage.clientWidth, h = stage.clientHeight;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, w, h);
    if (!built) return;
    const mask = built.mask;

    if (store.settings.showCreases) {
      const map = built.map;
      octx.lineWidth = 1.2;
      octx.setLineDash([6, 5]);
      octx.strokeStyle = store.settings.backlight ? 'rgba(255,240,220,0.75)' : 'rgba(176,131,47,0.8)';
      for (const c of map.creases) {
        const a = mmToScreen(cam, c.x1, c.y1), b = mmToScreen(cam, c.x2, c.y2);
        octx.beginPath(); octx.moveTo(a.x, a.y); octx.lineTo(b.x, b.y); octx.stroke();
      }
      octx.setLineDash([]);
    }

    if (store.settings.showOverlay && colorLayer) {
      const p0 = mmToScreen(cam, mask.ox, mask.oy);
      const p1 = mmToScreen(cam, mask.ox + mask.gw * mask.cellMm, mask.oy + mask.gh * mask.cellMm);
      octx.drawImage(colorLayer, p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
      // 碎片编号
      built.report.fragments.forEach((f, idx) => {
        const s = mmToScreen(cam, f.centroid.x, f.centroid.y);
        octx.beginPath(); octx.arc(s.x, s.y, 11, 0, Math.PI * 2);
        octx.fillStyle = 'rgba(192,57,43,0.92)'; octx.fill();
        octx.fillStyle = '#fff'; octx.font = '700 12px Microsoft YaHei, sans-serif';
        octx.textAlign = 'center'; octx.textBaseline = 'middle';
        octx.fillText(String(idx + 1), s.x, s.y + 0.5);
      });
      // 细桥标记
      for (const n of built.report.necks) {
        const s = mmToScreen(cam, n.x, n.y);
        const col = n.severity === 'danger' ? '#c0392b' : '#b9770e';
        octx.beginPath(); octx.arc(s.x, s.y, 10, 0, Math.PI * 2);
        octx.fillStyle = 'rgba(255,255,255,0.9)'; octx.fill();
        octx.lineWidth = 2.5; octx.strokeStyle = col; octx.stroke();
        octx.beginPath(); octx.arc(s.x, s.y, 4, 0, Math.PI * 2); octx.fillStyle = col; octx.fill();
        const label = `${n.widthMm.toFixed(1)}mm`;
        octx.font = '700 12px Microsoft YaHei, sans-serif';
        const tw = octx.measureText(label).width;
        octx.fillStyle = col;
        octx.fillRect(s.x + 12, s.y - 10, tw + 12, 19);
        octx.fillStyle = '#fff'; octx.textAlign = 'left'; octx.textBaseline = 'middle';
        octx.fillText(label, s.x + 18, s.y);
      }
    }
  }

  function renderGL() {
    if (!gl || !built) return;
    gl.render({
      paper: art.paper,
      camera: cam,
      mask: built.mask,
      backlight: store.settings.backlight,
      geometry: { points: sheetQuad(art.paper.widthMm, art.paper.heightMm), mode: 'strip' },
    });
  }
  function scheduleRender() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if (alive) { renderGL(); drawOverlay(); } });
  }

  // ---------- 控件同步与事件 ----------
  function syncControls() {
    (controls.querySelector('#modeNormal') as HTMLButtonElement).classList.toggle('active', !store.settings.backlight);
    (controls.querySelector('#modeBack') as HTMLButtonElement).classList.toggle('active', store.settings.backlight);
    (controls.querySelector('#ovCheck') as HTMLButtonElement).classList.toggle('active', store.settings.showOverlay);
    (controls.querySelector('#ovCrease') as HTMLButtonElement).classList.toggle('active', store.settings.showCreases);
    slider.value = String(store.settings.thinWidthMm);
    (controls.querySelector('#thinVal') as HTMLElement).textContent = `${store.settings.thinWidthMm.toFixed(1)} mm`;
  }
  (controls.querySelector('#modeNormal')!).addEventListener('click', () => { store.updateSettings({ backlight: false }); });
  (controls.querySelector('#modeBack')!).addEventListener('click', () => { store.updateSettings({ backlight: true }); });
  (controls.querySelector('#ovCheck')!).addEventListener('click', () => store.updateSettings({ showOverlay: !store.settings.showOverlay }));
  (controls.querySelector('#ovCrease')!).addEventListener('click', () => store.updateSettings({ showCreases: !store.settings.showCreases }));
  slider.addEventListener('input', () => {
    (controls.querySelector('#thinVal') as HTMLElement).textContent = `${Number(slider.value).toFixed(1)} mm`;
    store.updateSettings({ thinWidthMm: Number(slider.value) });
  });
  tools.querySelector('#zIn')!.addEventListener('click', () => { cam = zoomAt(cam, 1.25, stage.clientWidth / 2, stage.clientHeight / 2); scheduleRender(); });
  tools.querySelector('#zOut')!.addEventListener('click', () => { cam = zoomAt(cam, 1 / 1.25, stage.clientWidth / 2, stage.clientHeight / 2); scheduleRender(); });
  tools.querySelector('#zFit')!.addEventListener('click', () => fitView());

  // 舞台平移 / 滚轮
  let dragging = false;
  let last = { x: 0, y: 0 };
  glCanvas.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button, .control-card')) return;
    dragging = true; last = { x: e.clientX, y: e.clientY };
    glCanvas.setPointerCapture(e.pointerId);
  });
  glCanvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    cam = panBy(cam, e.clientX - last.x, e.clientY - last.y);
    last = { x: e.clientX, y: e.clientY };
    scheduleRender();
  });
  const endDrag = () => { dragging = false; };
  glCanvas.addEventListener('pointerup', endDrag);
  glCanvas.addEventListener('pointercancel', endDrag);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    cam = zoomAt(cam, e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - rect.left, e.clientY - rect.top);
    scheduleRender();
  }, { passive: false });

  const ro = new ResizeObserver(() => {
    cam = { ...cam, cssW: stage.clientWidth, cssH: stage.clientHeight };
    resizeOverlay();
    scheduleRender();
  });
  ro.observe(stage);
  const unsub = store.subscribe(() => { syncControls(); scheduleCheck(); scheduleRender(); });

  // 初始
  resizeOverlay();
  fitView();
  runCheck();

  return () => {
    alive = false;
    unsub();
    ro.disconnect();
    if (checkTimer) clearTimeout(checkTimer);
    if (raf) cancelAnimationFrame(raf);
    gl?.dispose();
  };
}
