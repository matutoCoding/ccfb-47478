// 刻剪工作台:左侧 Canvas2D 编辑折叠 packet 刀线,右侧 WebGL2 实时展开。
// 所有鼠标点先换算成 packet 毫米坐标再入库,渲染时再换算回像素,坐标语义单一、不会错位。

import type { Artwork, CutEntity, Pt, ToolType } from '../types';
import { buildFoldGeometry } from '../core/folds';
import { sampleArc, circleFrom3, pointInConvex } from '../core/math/shapes';
import { updateCuts, newCutId, navigate } from '../state/store';
import { mountPreview, type PreviewHandle } from '../render/mountPreview';

interface EditorState {
  tool: ToolType;
  drawing: Pt[];
  closed: boolean;
  arcPts: Pt[]; // 弧线三点
}

export function renderCutPage(root: HTMLElement, art: Artwork) {
  root.innerHTML = `
    <div class="card">
      <h2>刻剪工作台 · ${art.name} <span class="tag">${
        art.fold.type === 'half' ? '对折 2 层' : art.fold.type === 'tri' ? '三折 6 层' : '米字折 8 层'
      }</span></h2>
      <div class="toolbar">
        <button class="tool sel" data-tool="cut">✂️ 折线剪</button>
        <button class="tool" data-tool="arc">⌒ 弧线剪(三点定弧)</button>
        <button class="tool" data-tool="hole">● 刻孔(点击定位)</button>
        <label class="field" style="min-width:130px">刀宽/孔径 mm
          <input type="number" id="blade" min="0.5" max="8" step="0.1" value="${art.bladeWidth}" />
        </label>
        <label class="switch"><input type="checkbox" id="closed" /> 闭合环线</label>
        <button class="btn ghost" id="undo">撤销一笔</button>
        <button class="btn ghost" id="clear">清空刀线</button>
        <button class="btn" id="toPreview">展开预览 →</button>
      </div>
      <div class="grid2" style="grid-template-columns: 1fr 1fr;">
        <div>
          <div class="legend" style="margin-bottom:6px">折叠后的纸层(在此下剪),虚线为折痕/层边界</div>
          <div class="canvas-wrap editor"><canvas id="editor"></canvas></div>
        </div>
        <div>
          <div class="legend" style="margin-bottom:6px">实时展开(每一笔即时映射到全部 ${
            art.fold.type === 'half' ? 2 : art.fold.type === 'tri' ? 6 : 8
          } 层)</div>
          <div class="canvas-wrap"><canvas id="live"></canvas></div>
        </div>
      </div>
      <p class="hint" style="margin-top:12px">
        操作:折线剪 — 单击落点、双击结束;闭合环线勾选后双击自动封口。弧线剪 — 依次点起点、弧上点、终点。
        刻孔 — 在纸层内单击即生成圆孔。超出纸层边界的部分会在展开时自动裁掉。
      </p>
    </div>`;

  const geo = buildFoldGeometry(art.paper.width, art.paper.height, art.fold);
  const packet = geo.packetPolygon;
  const editor = root.querySelector<HTMLCanvasElement>('#editor')!;
  const ctx = editor.getContext('2d')!;
  const st: EditorState = { tool: 'cut', drawing: [], closed: false, arcPts: [] };
  let blade = art.bladeWidth;
  let cuts = structuredClone(art.cuts) as CutEntity[];
  let preview: PreviewHandle | null = null;

  // ---- 坐标换算 ----
  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = editor.getBoundingClientRect();
    editor.width = Math.floor(rect.width * dpr);
    editor.height = Math.floor(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function viewport() {
    const rect = editor.getBoundingClientRect();
    const xs = packet.map((p) => p.x);
    const ys = packet.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 26;
    const scale = Math.min((rect.width - pad * 2) / (maxX - minX), (rect.height - pad * 2) / (maxY - minY));
    const ox = rect.width / 2 - ((minX + maxX) / 2) * scale;
    const oy = rect.height / 2 + ((minY + maxY) / 2) * scale;
    return { scale, ox, oy, rect };
  }
  const toPx = (p: Pt, v = viewport()) => ({ x: p.x * v.scale + v.ox, y: -p.y * v.scale + v.oy });
  const toMm = (ev: MouseEvent, v = viewport()): Pt => {
    const r = editor.getBoundingClientRect();
    const px = ev.clientX - r.left;
    const py = ev.clientY - r.top;
    return { x: (px - v.ox) / v.scale, y: -(py - v.oy) / v.scale };
  };

  function drawEditor() {
    const v = viewport();
    const r = v.rect;
    ctx.clearRect(0, 0, r.width, r.height);
    // 背景
    ctx.fillStyle = '#2b2320';
    ctx.fillRect(0, 0, r.width, r.height);

    // packet 纸层
    ctx.beginPath();
    packet.forEach((p, i) => {
      const q = toPx(p, v);
      i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.fillStyle = art.paper.type === 'lazer' ? '#e8756a' : '#c93a31';
    ctx.fill();
    ctx.strokeStyle = '#ffd9c9';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 层边界折痕(从原点出发的边)
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(255,220,200,0.7)';
    ctx.lineWidth = 1;
    for (const p of packet) {
      const a = toPx({ x: 0, y: 0 }, v);
      const b = toPx(p, v);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 已有刀线
    const strokePath = (pts: Pt[], closed: boolean) => {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const q = toPx(p, v);
        i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
      });
      if (closed) ctx.closePath();
    };
    ctx.strokeStyle = '#fff4e8';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const c of cuts) {
      if (c.tool === 'hole') {
        const q = toPx(c.points[0], v);
        ctx.beginPath();
        ctx.arc(q.x, q.y, (c.width / 2) * v.scale, 0, Math.PI * 2);
        ctx.fillStyle = '#1d1817';
        ctx.fill();
        ctx.strokeStyle = '#fff4e8';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else {
        ctx.lineWidth = Math.max(1.4, c.width * v.scale * 0.18);
        strokePath(c.points, c.closed);
        ctx.stroke();
        for (const sub of c.subLoops ?? []) {
          strokePath(sub, true);
          ctx.stroke();
        }
      }
    }

    // 正在绘制
    if (st.drawing.length) {
      const pts = hover ? [...st.drawing, hover] : st.drawing;
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      strokePath(pts, st.closed);
      ctx.stroke();
      for (const p of st.drawing) {
        const q = toPx(p, v);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd166';
        ctx.fill();
      }
    }
    if (st.arcPts.length) {
      for (const p of st.arcPts) {
        const q = toPx(p, v);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#7ee0a3';
        ctx.fill();
      }
    }
  }

  // ---- 实时预览(给 mountPreview 一个随 cuts 变化的临时作品) ----
  const liveArt: Artwork = structuredClone(art);
  const live = root.querySelector<HTMLCanvasElement>('#live')!;
  preview = mountPreview(live, () => {
    liveArt.cuts = cuts;
    liveArt.bladeWidth = blade;
    return liveArt;
  });

  const save = async () => {
    await updateCuts(art.id, cuts, blade);
  };

  function addCut(entity: CutEntity) {
    cuts.push(entity);
    void save();
  }

  // ---- 鼠标交互 ----
  editor.addEventListener('click', (ev) => {
    const p = toMm(ev);
    if (st.tool === 'hole') {
      if (!pointInConvex(p, packet)) return;
      addCut({
        id: newCutId(), tool: 'hole', points: [p], subLoops: [], closed: true,
        width: blade, createdAt: Date.now(),
      });
      drawEditor();
      return;
    }
    if (st.tool === 'arc') {
      st.arcPts.push(p);
      if (st.arcPts.length === 3) {
        const circle = circleFrom3(st.arcPts[0], st.arcPts[1], st.arcPts[2]);
        if (circle) {
          const pts = sampleArc(circle.center, circle.radius, st.arcPts[0], st.arcPts[2], 24);
          addCut({
            id: newCutId(), tool: 'arc', points: pts, subLoops: [], closed: false,
            width: blade, createdAt: Date.now(),
          });
        }
        st.arcPts = [];
      }
      drawEditor();
      return;
    }
    // 折线
    st.drawing.push(p);
    drawEditor();
  });

  editor.addEventListener('dblclick', (ev) => {
    ev.preventDefault();
    if (st.tool !== 'cut' || st.drawing.length < 2) return;
    addCut({
      id: newCutId(), tool: 'cut', points: st.drawing.slice(0, -1),
      subLoops: [], closed: st.closed, width: blade, createdAt: Date.now(),
    });
    st.drawing = [];
    drawEditor();
  });

  let hover: Pt | null = null;
  editor.addEventListener('mousemove', (ev) => {
    if (st.tool === 'cut' && st.drawing.length) {
      hover = toMm(ev);
      drawEditor();
    }
  });
  editor.addEventListener('mouseleave', () => {
    hover = null;
    drawEditor();
  });

  // ---- 工具条 ----
  root.querySelectorAll<HTMLElement>('[data-tool]').forEach((el) =>
    el.addEventListener('click', () => {
      st.tool = el.dataset.tool as ToolType;
      st.drawing = [];
      st.arcPts = [];
      root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('sel', b === el));
      drawEditor();
    })
  );
  root.querySelector<HTMLInputElement>('#blade')!.addEventListener('input', (e) => {
    blade = Number((e.target as HTMLInputElement).value) || 1.5;
    void save();
  });
  root.querySelector<HTMLInputElement>('#closed')!.addEventListener('change', (e) => {
    st.closed = (e.target as HTMLInputElement).checked;
  });
  root.querySelector('#undo')!.addEventListener('click', () => {
    cuts.pop();
    void save();
    drawEditor();
  });
  root.querySelector('#clear')!.addEventListener('click', () => {
    cuts = [];
    void save();
    drawEditor();
  });
  root.querySelector('#toPreview')!.addEventListener('click', () => {
    void save().then(() => navigate('preview'));
  });

  const ro = new ResizeObserver(() => {
    fit();
    drawEditor();
  });
  ro.observe(editor);
  fit();
  drawEditor();

  return () => {
    ro.disconnect();
    preview?.dispose();
  };
}
