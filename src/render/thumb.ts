/**
 * 作品库缩略图：用核心栅格掩膜 + Canvas2D 合成（仅用于列表卡片，
 * 不创建 WebGL 上下文，避免几十个作品耗尽浏览器上下文配额）。
 * 缩略图与 WebGL 预览来自同一份掩膜，视觉一致。
 */
import { buildFoldMap, unfoldAll } from '../core/fold';
import { rasterizeUnfolded } from '../core/raster';
import type { Artwork } from '../core/types';

export function renderThumbnail(art: Artwork, size = 360): string {
  const map = buildFoldMap(art.paper, art.fold);
  const unfolded = unfoldAll(art.paths, map);
  const mask = rasterizeUnfolded(art.paper.widthMm, art.paper.heightMm, unfolded, { maxGridPx: 240 });

  const off = document.createElement('canvas');
  off.width = mask.gw;
  off.height = mask.gh;
  const octx = off.getContext('2d')!;
  const img = octx.createImageData(mask.gw, mask.gh);
  const red = art.paper.kind === 'wax-red' ? [176, 22, 28] : [198, 27, 23];
  for (let i = 0; i < mask.gw * mask.gh; i++) {
    const o = i * 4;
    if (mask.paper[i] === 255) {
      // 确定性的轻微纤维明暗
      const n = ((i * 2654435761) >>> 0) % 1000;
      const v = 0.94 + (n / 1000) * 0.10;
      img.data[o] = Math.min(255, red[0] * v);
      img.data[o + 1] = Math.min(255, red[1] * v);
      img.data[o + 2] = Math.min(255, red[2] * v);
      img.data[o + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);

  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, '#f8f2e4');
  bg.addColorStop(1, '#ece2cc');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const pad = size * 0.10;
  const scale = Math.min((size - pad * 2) / art.paper.widthMm, (size - pad * 2) / art.paper.heightMm);
  const dw = art.paper.widthMm * scale;
  const dh = art.paper.heightMm * scale;
  const dx = (size - dw) / 2;
  const dy = (size - dh) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // 掩膜纹理含四周一格边距，按 mask.ox/oy 对齐到纸张矩形
  ctx.drawImage(
    off,
    dx + mask.ox * scale,
    dy + mask.oy * scale,
    mask.gw * mask.cellMm * scale,
    mask.gh * mask.cellMm * scale,
  );
  return cv.toDataURL('image/png');
}
