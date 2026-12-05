// 作品库缩略图:Canvas2D 绘制展开镂空(避免大量 WebGL 上下文超出浏览器限制)。

import type { Artwork } from '../types';
import { buildFoldGeometry } from '../core/folds';
import { unfoldCutPolygons } from '../core/unfold';

export function drawThumb(canvas: HTMLCanvasElement, art: Artwork) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 240;
  const h = canvas.clientHeight || 150;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#241f1d';
  ctx.fillRect(0, 0, w, h);

  const hw = art.paper.width / 2;
  const hh = art.paper.height / 2;
  const pad = 12;
  const scale = Math.min((w - pad * 2) / art.paper.width, (h - pad * 2) / art.paper.height);
  const ox = w / 2;
  const oy = h / 2;
  const px = (x: number) => ox + x * scale;
  const py = (y: number) => oy - y * scale;

  // 纸张
  ctx.beginPath();
  ctx.moveTo(px(-hw), py(-hh));
  ctx.lineTo(px(hw), py(-hh));
  ctx.lineTo(px(hw), py(hh));
  ctx.lineTo(px(-hw), py(hh));
  ctx.closePath();
  ctx.fillStyle = art.paper.type === 'lazer' ? '#e8756a' : '#c93a31';
  ctx.fill();

  // 折痕
  const geo = buildFoldGeometry(art.paper.width, art.paper.height, art.fold);
  ctx.strokeStyle = 'rgba(255,220,200,0.45)';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  for (const f of geo.foldLines) {
    ctx.beginPath();
    ctx.moveTo(px(f.a.x), py(f.a.y));
    ctx.lineTo(px(f.b.x), py(f.b.y));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 刀路镂空:用 evenodd 复合路径一次挖空
  const pieces = unfoldCutPolygons(geo, art.cuts);
  ctx.beginPath();
  for (const pc of pieces) {
    pc.polygon.forEach((p, i) => {
      const x = px(p.x);
      const y = py(p.y);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
  }
  ctx.fillStyle = '#241f1d';
  ctx.fill('evenodd');
}
