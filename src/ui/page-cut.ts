/**
 * 页面三：刻剪工作台
 * - 左侧工具：剪线（自由）、刻孔（闭合环）、直线、选择、平移；撤销/重做/删除/清空。
 * - 中央：WebGL2 渲染折叠纸包（rect/triangle），其上 Canvas2D 叠加层负责
 *   折痕引导、刀路绘制与指针交互；坐标全程为折叠包毫米。
 * - 右侧：实时展开 WebGL 小预览 + 检查摘要 + 刀路列表 + 导出。
 */
import { h, toast, confirmDialog } from '../ui/dom';
import { store } from '../state';
import { buildFoldMap, packetBounds } from '../core/fold';
import { makePath, smoothHand, simplifyPolyline, clampToPacket } from '../core/geometry';
import { checkArtwork, previewMask } from '../core/check';
import { PaperRenderer, packetGeometry, sheetQuad } from '../render/paper-gl';
import { fitCamera, zoomAt, panBy, mmToScreen, screenToMm, type Camera } from '../render/camera';
import { downloadSVG } from '../export/sheet';
import type { Artwork, CutPath, Vec2 } from '../core/types';

type Tool = 'cut' | 'hole' | 'line' | 'select' | 'pan';

const ICONS: Record<string, string> = {
  cut: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.5" y2="15.5"/><line x1="20" y1="20" x2="8.5" y2="8.5"/></svg>',
  hole: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.4"/></svg>',
  line: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="4" y1="20" x2="20" y2="4"/><circle cx="4" cy="20" r="1.6" fill="currentColor"/><circle cx="20" cy="4" r="1.6" fill="currentColor"/></svg>',
  select: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 3l14 8-6 1.5L10 19z"/></svg>',
  pan: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V5.5a1.5 1.5 0 013 0V12m0-1.5v-6a1.5 1.5 0 013 0V12m0-1a1.5 1.5 0 013 0v5c0 3.5-2.5 6-6 6s-5-1.5-6.5-4L3 14.5c-.8-1.2.2-2.7 1.6-2.2L8 14"/></svg>',
  undo: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/></svg>',
  redo: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3m-8 0l1 13h8l1-13"/></svg>',
  zoomIn: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/><line x1="20" y1="20" x2="16.5" y2="16.5"/></svg>',
  zoomOut: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="8" y1="11" x2="14" y2="11"/><line x1="20" y1="20" x2="16.5" y2="16.5"/></svg>',
  fit: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
};

const TOOL_HINTS: Record<Tool, string> = {
  cut: '按住拖动绘制剪线（开放刀路），松开自动平滑抽稀',
  hole: '按住拖动圈出刻孔闭合环，松开自动闭合为镂空',
  line: '按住拖动绘制直线剪线',
  select: '点击刀路选中，按 Delete 删除；也可在右侧列表管理',
  pan: '按住拖动平移纸包；滚轮缩放；右上角可适应窗口',
};

function pointInPolygon(p: Vec2, pts: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function mountCut(root: HTMLElement): () => void {
  const currentArt = store.current();
  if (!currentArt) {
    root.appendChild(h('div', { class: 'panel', style: { padding: '60px', textAlign: 'center' } },
      h('h2', { style: { marginBottom: '10px' } }, '还没有可编辑的作品'),
      h('p', { class: 'muted', style: { marginBottom: '20px' } }, '先从纸样页新建一件作品，或到作品库打开内置测试作品。'),
      h('button', { class: 'btn btn-primary', onClick: async () => { await store.createWork(); location.hash = '#/cut'; } }, '＋ 新建作品'),
      h('button', { class: 'btn', style: { marginLeft: '10px' }, onClick: () => (location.hash = '#/gallery') }, '去作品库'),
    ));
    return () => {};
  }
  const art: Artwork = currentArt;

  let alive = true;
  let tool: Tool = 'cut';
  let selectedId: string | null = null;
  const undoStack: CutPath[][] = [];
  const redoStack: CutPath[][] = [];

  const page = h('div', { class: 'page' });
  root.appendChild(page);
  page.appendChild(h('div', { class: 'page-head' },
    h('div', {},
      h('h1', {}, '刻剪工作台'),
      h('div', { class: 'desc' }, `正在编辑「${art.name}」：在折叠好的纸包上画剪线与刻孔，右侧实时展开完整图案。所有坐标按折法映射，与展开图严格一一对应。`),
    ),
    h('div', { class: 'page-actions' },
      h('button', { class: 'btn', onClick: () => downloadSVG(art) }, '导出剪线稿'),
      h('button', {
        class: 'btn btn-primary',
        onClick: async () => { await store.flushCurrent(); location.hash = '#/preview'; },
      }, '检查并预览展开 →'),
    ),
  ));

  const layout = h('div', { class: 'cut-layout' });
  page.appendChild(layout);

  // ---------- 工具轨 ----------
  const rail = h('div', { class: 'tool-rail' });
  layout.appendChild(rail);
  const toolButtons = new Map<Tool, HTMLButtonElement>();
  const toolDefs: { id: Tool; icon: string; label: string; key?: string }[] = [
    { id: 'cut', icon: ICONS.cut, label: '剪线（自由）', key: 'S' },
    { id: 'hole', icon: ICONS.hole, label: '刻孔（闭合环）', key: 'K' },
    { id: 'line', icon: ICONS.line, label: '直线剪线', key: 'L' },
    { id: 'select', icon: ICONS.select, label: '选择 / 删除', key: 'V' },
    { id: 'pan', icon: ICONS.pan, label: '平移画布', key: 'H' },
  ];
  for (const t of toolDefs) {
    const btn = h('button', {
      class: 'tool-btn',
      title: t.label,
      onClick: () => setTool(t.id),
    }, h('span', { html: t.icon }), h('span', { class: 'tip' }, `${t.label}${t.key ? ` (${t.key})` : ''}`));
    toolButtons.set(t.id, btn as HTMLButtonElement);
    rail.appendChild(btn);
  }
  rail.appendChild(h('div', { class: 'tool-sep' }));
  const undoBtn = h('button', { class: 'tool-btn', title: '撤销 (Ctrl+Z)', onClick: () => undo() }, h('span', { html: ICONS.undo }), h('span', { class: 'tip' }, '撤销 Ctrl+Z'));
  const redoBtn = h('button', { class: 'tool-btn', title: '重做 (Ctrl+Shift+Z)', onClick: () => redo() }, h('span', { html: ICONS.redo }), h('span', { class: 'tip' }, '重做'));
  const delBtn = h('button', { class: 'tool-btn', title: '删除选中 (Delete)', onClick: () => deleteSelected() }, h('span', { html: ICONS.trash }), h('span', { class: 'tip' }, '删除选中 Delete'));
  rail.append(undoBtn, redoBtn, delBtn);
  rail.appendChild(h('div', { class: 'tool-sep' }));
  rail.appendChild(h('button', {
    class: 'tool-btn', title: '清空全部刀路',
    onClick: async () => {
      if (!art.paths.length) return;
      const ok = await confirmDialog({ title: '清空全部刀路？', message: '将删除当前作品在折叠包上的所有剪线与刻孔（可撤销恢复）。', confirmText: '清空', danger: true });
      if (!ok || !alive) return;
      pushUndo();
      store.mutateCurrent((a) => { a.paths = []; });
      selectedId = null;
      toast('已清空，可 Ctrl+Z 撤销', 'info');
    },
  }, h('span', { html: ICONS.trash }), h('span', { class: 'tip' }, '清空刀路')));

  function setTool(t: Tool) {
    tool = t;
    for (const [id, b] of toolButtons) b.classList.toggle('active', id === t);
    overlay.classList.toggle('pan-mode', t === 'pan');
    hintEl.textContent = TOOL_HINTS[t];
    scheduleRender();
  }

  // ---------- 中央舞台 ----------
  const stage = h('div', { class: 'stage' });
  layout.appendChild(h('div', { class: 'stage-wrap' }, stage));
  const glCanvas = h('canvas', { class: 'gl-canvas' }) as HTMLCanvasElement;
  const overlay = h('canvas', { class: 'overlay-canvas' }) as HTMLCanvasElement;
  stage.append(glCanvas, overlay);

  const hud = h('div', { class: 'stage-hud' },
    h('span', { id: 'hudFold' }), h('span', { class: 'muted' }, '|'), h('span', { id: 'hudCoord' }, 'u —, v —'),
  );
  stage.appendChild(hud);
  const hudFold = hud.querySelector('#hudFold') as HTMLSpanElement;
  const hudCoord = hud.querySelector('#hudCoord') as HTMLSpanElement;

  const stageTools = h('div', { class: 'stage-tools' },
    h('button', { class: 'btn btn-sm btn-icon', title: '放大', onClick: () => zoomStage(1.25) }, h('span', { html: ICONS.zoomIn })),
    h('button', { class: 'btn btn-sm btn-icon', title: '缩小', onClick: () => zoomStage(1 / 1.25) }, h('span', { html: ICONS.zoomOut })),
    h('button', { class: 'btn btn-sm btn-icon', title: '适应窗口', onClick: () => fitView() }, h('span', { html: ICONS.fit })),
  );
  stage.appendChild(stageTools);
  const hintEl = h('div', { class: 'stage-bottom-hint' }, TOOL_HINTS.cut);
  stage.appendChild(hintEl);

  let gl: PaperRenderer | null = null;
  let miniGl: PaperRenderer | null = null;
  try {
    gl = new PaperRenderer(glCanvas);
  } catch (e) {
    stage.appendChild(h('div', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 30, textAlign: 'center', color: '#922b21', zIndex: 9 }, }, '当前浏览器不支持 WebGL2，无法渲染纸张。请使用最新版 Chrome/Edge/Firefox。'));
    console.error(e);
  }

  let cam: Camera = { scale: 1, ox: 0, oy: 0, cssW: 800, cssH: 600 };
  const ctx2d = overlay.getContext('2d')!;
  let dpr = Math.min(2, window.devicePixelRatio || 1);

  function stageSize() {
    return { w: stage.clientWidth, h: stage.clientHeight };
  }
  function resizeOverlay() {
    const { w, h } = stageSize();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    overlay.width = Math.round(w * dpr);
    overlay.height = Math.round(h * dpr);
  }
  function fitView() {
    const map = buildFoldMap(art.paper, art.fold);
    const { w, h } = stageSize();
    cam = fitCamera(packetBounds(map), w, h, 26);
    resizeOverlay();
    scheduleRender();
  }
  function zoomStage(f: number) {
    const { w, h } = stageSize();
    cam = zoomAt(cam, f, w / 2, h / 2);
    scheduleRender();
  }

  // ---------- 右侧栏 ----------
  const side = h('div', { class: 'cut-side' });
  layout.appendChild(side);

  const miniPanel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, '实时展开'), h('span', { class: 'sub' }, '每一笔都按折法映射到全部叠层'))),
    h('div', { class: 'panel-body', style: { padding: '12px' } },
      h('div', { class: 'mini-preview' },
        (() => { const c = h('canvas') as HTMLCanvasElement; c.style.position = 'absolute'; c.style.inset = '0'; c.style.width = '100%'; c.style.height = '100%'; return c; })(),
        h('div', { class: 'mini-badge', id: 'miniBadge' }),
      ),
    ),
  );
  side.appendChild(miniPanel);
  const miniCanvas = miniPanel.querySelector('canvas') as HTMLCanvasElement;
  const miniBadge = miniPanel.querySelector('#miniBadge') as HTMLDivElement;
  try { miniGl = new PaperRenderer(miniCanvas); } catch (e) { console.error(e); }

  const summaryPanel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', {}, '断连检查摘要')),
    h('div', { class: 'panel-body', id: 'checkSummary' }, h('div', { class: 'muted small' }, '绘制刀路后自动检查…')),
  );
  side.appendChild(summaryPanel);

  const listPanel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', {}, '刀路列表'), h('span', { class: 'sub', id: 'pathCount' })),
    h('div', { class: 'panel-body', style: { padding: '12px' } }, h('div', { class: 'path-list', id: 'pathList' })),
  );
  side.appendChild(listPanel);
  const pathList = listPanel.querySelector('#pathList') as HTMLDivElement;
  const pathCount = listPanel.querySelector('#pathCount') as HTMLSpanElement;
  side.appendChild(h('div', { class: 'side-actions' },
    h('button', {
      class: 'btn btn-primary',
      onClick: async () => { await store.flushCurrent(); location.hash = '#/preview'; },
    }, '完整检查 · 逆光预览 →'),
    h('button', { class: 'btn', onClick: () => { downloadSVG(art); toast('已导出剪线稿 SVG', 'ok'); } }, '导出剪线稿'),
  ));

  // ---------- 渲染 ----------
  let raf = 0;
  let miniDirty = true;
  let miniMask: ReturnType<typeof previewMask> | null = null;
  function scheduleRender() {
    miniDirty = true;
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if (alive) renderAll(); });
  }

  function drawOverlay() {
    const { w, h } = stageSize();
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.clearRect(0, 0, w, h);
    const map = buildFoldMap(art.paper, art.fold);

    // 引导线（折痕 / 纸边）
    for (const g of map.packetGuides) {
      const a = mmToScreen(cam, g.x1, g.y1);
      const b = mmToScreen(cam, g.x2, g.y2);
      ctx2d.beginPath();
      ctx2d.moveTo(a.x, a.y);
      ctx2d.lineTo(b.x, b.y);
      if (g.kind === 'crease') {
        ctx2d.strokeStyle = 'rgba(255,228,176,0.95)';
        ctx2d.lineWidth = 1.6;
        ctx2d.setLineDash([7, 5]);
      } else {
        ctx2d.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx2d.lineWidth = 1.2;
        ctx2d.setLineDash([3, 4]);
      }
      ctx2d.stroke();
    }
    ctx2d.setLineDash([]);

    // 纸包外形描边
    const pb = packetBounds(map);
    const c0 = mmToScreen(cam, 0, 0);
    const c1 = mmToScreen(cam, pb.w, pb.h);
    ctx2d.strokeStyle = 'rgba(90,20,16,0.55)';
    ctx2d.lineWidth = 1.5;
    ctx2d.strokeRect(c0.x, c0.y, c1.x - c0.x, c1.y - c0.y);

    const drawPath = (p: CutPath, selected: boolean, active = false) => {
      if (p.points.length === 0) return;
      const pts = p.points.map((q) => mmToScreen(cam, q.x, q.y));
      const trace = () => {
        ctx2d.beginPath();
        ctx2d.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx2d.lineTo(pts[i].x, pts[i].y);
        if (p.closed) ctx2d.closePath();
      };
      if (p.closed && p.tool === 'hole') {
        trace();
        ctx2d.fillStyle = selected ? 'rgba(255,214,110,0.28)' : 'rgba(255,238,205,0.16)';
        ctx2d.fill();
      }
      trace();
      ctx2d.strokeStyle = active ? 'rgba(120,60,10,0.5)' : 'rgba(70,12,8,0.55)';
      ctx2d.lineWidth = selected ? 6 : 4.6;
      ctx2d.lineCap = 'round';
      ctx2d.lineJoin = 'round';
      ctx2d.stroke();
      trace();
      ctx2d.strokeStyle = selected ? '#ffd75e' : active ? '#fff3c4' : 'rgba(255,246,232,0.96)';
      ctx2d.lineWidth = selected ? 3 : 2.2;
      ctx2d.stroke();
      if (selected) {
        for (const q of pts) {
          ctx2d.beginPath();
          ctx2d.arc(q.x, q.y, 3.2, 0, Math.PI * 2);
          ctx2d.fillStyle = '#ffd75e';
          ctx2d.fill();
        }
      }
    };

    for (const p of art.paths) drawPath(p, p.id === selectedId);
    if (drawing) drawPath({ id: '__active__', tool: activeTool === 'hole' ? 'hole' : 'cut', points: activePoints, closed: activeTool === 'hole', kerfMm: 0.5 }, false, true);
  }

  function renderAll() {
    if (!alive) return;
    const map = buildFoldMap(art.paper, art.fold);
    hudFold.textContent = `${art.fold.kind === 'mi' ? '米字折' : art.fold.kind === 'third' ? '三折' : '对折'}${art.fold.axis === 'h' ? '·横' : '·竖'} · ${map.layerCount}层 · 纸包 ${map.packet.w.toFixed(0)}×${map.packet.h.toFixed(0)}mm`;
    drawOverlay();
    if (gl) {
      gl.render({ paper: art.paper, camera: cam, mask: null, backlight: false, geometry: packetGeometry(map) });
    }
    if (miniGl) {
      if (miniDirty) {
        miniMask = previewMask(art, 420);
        miniGl.setMask(miniMask);
        miniDirty = false;
      }
      const mc = fitCamera(
        { x: 0, y: 0, w: art.paper.widthMm, h: art.paper.heightMm },
        miniCanvas.clientWidth || 280,
        miniCanvas.clientHeight || 240,
        14,
      );
      miniGl.render({
        paper: art.paper,
        camera: mc,
        mask: miniMask,
        backlight: false,
        geometry: { points: sheetQuad(art.paper.widthMm, art.paper.heightMm), mode: 'strip' },
      });
    }
  }

  // ---------- 路径列表 ----------
  function refreshPathList() {
    pathCount.textContent = `${art.paths.length} 条`;
    pathList.innerHTML = '';
    if (!art.paths.length) {
      pathList.appendChild(h('div', { class: 'muted small', style: { padding: '8px 4px' } }, '还没有刀路，从左侧选择工具开始画。'));
      return;
    }
    art.paths.map((p, i) => ({ p, i })).reverse().forEach(({ p, i }) => {
      const row = h('div', {
        class: `path-row ${p.id === selectedId ? 'selected' : ''}`,
        onClick: () => { selectedId = p.id; refreshPathList(); scheduleRender(); },
      },
        h('span', { class: `p-kind ${p.tool}` }, p.tool === 'hole' ? '刻孔' : '剪线'),
        h('span', { class: 'p-name' }, p.name || `${p.tool === 'hole' ? '刻孔' : '剪线'} ${i + 1}`),
        h('span', { class: 'muted' }, `${p.points.length}点`),
        h('button', {
          class: 'btn btn-sm btn-ghost', title: '删除',
          onClick: (e: Event) => { e.stopPropagation(); selectedId = p.id; deleteSelected(); },
        }, '✕'),
      );
      pathList.appendChild(row);
    });
  }

  // ---------- 检查摘要（防抖） ----------
  let checkTimer: ReturnType<typeof setTimeout> | null = null;
  function runMiniCheck() {
    if (!alive) return;
    const built = checkArtwork(art, { thinWidthMm: store.settings.thinWidthMm, dangerWidthMm: store.settings.dangerWidthMm });
    const r = built.report;
    const vClass = r.verdict === 'ok' ? 'verdict-ok' : r.verdict === 'warning' ? 'verdict-warning' : 'verdict-danger';
    const vText = r.verdict === 'ok' ? '连接完整' : r.verdict === 'warning' ? '需要留意' : '存在断连风险';
    miniBadge.innerHTML = '';
    miniBadge.appendChild(h('span', { class: `tag red`, style: { background: r.verdict === 'ok' ? 'var(--ok)' : r.verdict === 'warning' ? 'var(--warn)' : 'var(--danger)', color: '#fff', border: 'none', padding: '4px 12px' } }, vText));
    summaryPanel.querySelector('#checkSummary')!.innerHTML = '';
    const box = summaryPanel.querySelector('#checkSummary')!;
    box.appendChild(h('div', { class: `verdict-banner ${vClass}`, style: { marginBottom: '10px', padding: '10px 12px' } },
      h('div', { class: 'v-icon', style: { width: '32px', height: '32px', fontSize: '16px' } }, r.verdict === 'ok' ? '✓' : '!'),
      h('div', {}, h('h3', { style: { fontSize: '15px' } }, vText), h('p', { style: { fontSize: '12px' } }, `纸连通域 ${r.paperComponents} · 刀长 ${r.cutLengthMm.toFixed(0)} mm`)),
    ));
    const stat = h('div', { class: 'stat-row', style: { gridTemplateColumns: 'repeat(3,1fr)', marginBottom: '10px' } },
      statBox(r.fragments.length, '断开碎片', r.fragments.length ? 'danger' : 'ok'),
      statBox(r.necks.length, '细连接', r.necks.some((n) => n.severity === 'danger') ? 'danger' : r.necks.length ? 'warn' : 'ok'),
      statBox(r.holes.length, '镂空孔', 'ok'),
    );
    box.appendChild(stat);
    const top: string[] = [];
    for (const f of r.fragments.slice(0, 3)) top.push(`碎片 ${f.areaMm2.toFixed(0)}mm² @(${f.centroid.x.toFixed(0)},${f.centroid.y.toFixed(0)})`);
    for (const n of r.necks.slice(0, 3)) top.push(`细桥 ${n.widthMm.toFixed(1)}mm ${n.severity === 'danger' ? '危险' : '偏细'} @(${n.x.toFixed(0)},${n.y.toFixed(0)})`);
    if (r.issues.length) top.push(...r.issues.slice(0, 2).map((i) => i.message));
    box.appendChild(h('div', { class: 'small', style: { color: top.length ? 'var(--danger)' : 'var(--ok)' } }, top.length ? top.join('；') : '未发现断片、窄桥或未闭合问题。'));
  }
  function statBox(num: number, lbl: string, cls: string) {
    return h('div', { class: `stat-box ${cls}` }, h('div', { class: 'num' }, String(num)), h('div', { class: 'lbl' }, lbl));
  }
  function scheduleCheck() {
    if (checkTimer) clearTimeout(checkTimer);
    checkTimer = setTimeout(runMiniCheck, 240);
  }

  // ---------- 历史 ----------
  function pushUndo() {
    undoStack.push(structuredClone(art.paths));
    if (undoStack.length > 60) undoStack.shift();
    redoStack.length = 0;
  }
  function undo() {
    if (!undoStack.length) { toast('没有可撤销的操作', 'info'); return; }
    redoStack.push(structuredClone(art.paths));
    const prev = undoStack.pop()!;
    store.mutateCurrent((a) => { a.paths = structuredClone(prev); });
    selectedId = null;
    toast('已撤销', 'info', 1200);
  }
  function redo() {
    if (!redoStack.length) { toast('没有可重做的操作', 'info'); return; }
    undoStack.push(structuredClone(art.paths));
    const next = redoStack.pop()!;
    store.mutateCurrent((a) => { a.paths = structuredClone(next); });
    selectedId = null;
    toast('已重做', 'info', 1200);
  }
  function deleteSelected() {
    if (!selectedId) { toast('请先点击选择一条刀路', 'info'); return; }
    pushUndo();
    store.mutateCurrent((a) => { a.paths = a.paths.filter((p) => p.id !== selectedId); });
    selectedId = null;
  }

  // ---------- 指针绘制 ----------
  let drawing = false;
  let activeTool: Tool = 'cut';
  let activePoints: Vec2[] = [];
  let lineStart: Vec2 | null = null;
  let panning = false;
  let panLast = { x: 0, y: 0 };
  let pointerId: number | null = null;

  function eventMm(e: PointerEvent): Vec2 {
    const rect = overlay.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const m = screenToMm(cam, sx, sy);
    const map = buildFoldMap(art.paper, art.fold);
    return clampToPacket(m, map.packet.w, map.packet.h, map.packet.shape === 'triangle');
  }

  overlay.addEventListener('pointerdown', (e) => {
    if (e.button === 1) e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    pointerId = e.pointerId;
    const p = eventMm(e);
    hudCoord.textContent = `u ${p.x.toFixed(1)} · v ${p.y.toFixed(1)} mm`;
    if (tool === 'pan' || e.button === 1 || e.button === 2) {
      panning = true;
      panLast = { x: e.clientX, y: e.clientY };
      overlay.classList.add('panning');
      return;
    }
    if (tool === 'select') {
      const hit = hitTest(p, e);
      selectedId = hit;
      refreshPathList();
      scheduleRender();
      return;
    }
    if (tool === 'line') {
      drawing = true; activeTool = 'line'; lineStart = p; activePoints = [p, p];
    } else {
      drawing = true; activeTool = tool; activePoints = [p];
    }
    scheduleRender();
  });

  overlay.addEventListener('pointermove', (e) => {
    const p = eventMm(e);
    hudCoord.textContent = `u ${p.x.toFixed(1)} · v ${p.y.toFixed(1)} mm`;
    if (panning) {
      cam = panBy(cam, e.clientX - panLast.x, e.clientY - panLast.y);
      panLast = { x: e.clientX, y: e.clientY };
      scheduleRender();
      return;
    }
    if (!drawing) return;
    if (activeTool === 'line' && lineStart) {
      activePoints = [lineStart, p];
    } else {
      const last = activePoints[activePoints.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 0.35) activePoints.push(p);
    }
    scheduleRender();
  });

  function endPointer(e: PointerEvent) {
    if (pointerId !== null) { try { overlay.releasePointerCapture(pointerId); } catch { /* ignore */ } pointerId = null; }
    overlay.classList.remove('panning');
    if (panning) { panning = false; return; }
    if (!drawing) return;
    drawing = false;
    const pts = activePoints;
    activePoints = [];
    lineStart = null;
    if (pts.length < 2) { scheduleRender(); return; }
    commitStroke(pts, activeTool === 'hole' ? 'hole' : 'cut');
    scheduleRender();
  }
  overlay.addEventListener('pointerup', endPointer);
  overlay.addEventListener('pointercancel', () => { drawing = false; panning = false; activePoints = []; scheduleRender(); });
  overlay.addEventListener('contextmenu', (e) => e.preventDefault());
  overlay.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = overlay.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    cam = zoomAt(cam, e.deltaY < 0 ? 1.12 : 1 / 1.12, sx, sy);
    scheduleRender();
  }, { passive: false });

  function hitTest(p: Vec2, e: PointerEvent): string | null {
    const rect = overlay.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const tolMm = Math.max(1.6, 7 / cam.scale);
    for (let i = art.paths.length - 1; i >= 0; i--) {
      const path = art.paths[i];
      if (path.closed && pointInPolygon(p, path.points)) return path.id;
      for (let k = 0; k < path.points.length - 1; k++) {
        const a = path.points[k], b = path.points[k + 1];
        const dx = b.x - a.x, dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
        t = Math.max(0, Math.min(1, t));
        if (Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= tolMm) return path.id;
      }
      void sx; void sy;
    }
    return null;
  }

  function commitStroke(raw: Vec2[], kind: 'cut' | 'hole') {
    let pts = raw;
    if (kind === 'hole') {
      pts = simplifyPolyline(smoothHand(raw, 1), 0.5);
      if (pts.length < 3) return;
    } else if (tool === 'line') {
      pts = [raw[0], raw[raw.length - 1]];
    } else {
      pts = simplifyPolyline(smoothHand(raw, 1), 0.45);
      if (pts.length < 2) return;
    }
    const count = art.paths.filter((p) => p.tool === kind).length + 1;
    const path = makePath(kind, pts, {
      closed: kind === 'hole',
      kerfMm: kind === 'hole' ? 0.5 : 0.5,
      name: `${kind === 'hole' ? '刻孔' : '剪线'} ${count}`,
    });
    pushUndo();
    store.mutateCurrent((a) => { a.paths.push(path); });
    selectedId = path.id;
    toast(kind === 'hole' ? '刻孔已加入，展开可见镂空' : '剪线已加入，展开实时对称', 'ok', 1400);
  }

  // ---------- 键盘 ----------
  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
    else if (e.key === 'Escape') { selectedId = null; drawing = false; activePoints = []; refreshPathList(); scheduleRender(); }
    else if (e.key === 's' || e.key === 'S') setTool('cut');
    else if (e.key === 'k' || e.key === 'K') setTool('hole');
    else if (e.key === 'l' || e.key === 'L') setTool('line');
    else if (e.key === 'v' || e.key === 'V') setTool('select');
    else if (e.key === 'h' || e.key === 'H') setTool('pan');
  }
  window.addEventListener('keydown', onKey);

  // ---------- 尺寸观察 ----------
  const ro = new ResizeObserver(() => {
    const { w, h } = stageSize();
    cam = { ...cam, cssW: w, cssH: h };
    resizeOverlay();
    scheduleRender();
  });
  ro.observe(stage);
  const roMini = new ResizeObserver(() => { miniDirty = true; scheduleRender(); });
  roMini.observe(miniCanvas);

  const unsub = store.subscribe(() => { refreshPathList(); scheduleRender(); scheduleCheck(); });

  // ---------- 初始 ----------
  setTool('cut');
  fitView();
  refreshPathList();
  scheduleCheck();
  scheduleRender();

  return () => {
    alive = false;
    unsub();
    window.removeEventListener('keydown', onKey);
    ro.disconnect();
    roMini.disconnect();
    if (checkTimer) clearTimeout(checkTimer);
    if (raf) cancelAnimationFrame(raf);
    gl?.dispose();
    miniGl?.dispose();
  };
}
