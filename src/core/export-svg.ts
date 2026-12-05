// 导出剪线稿 SVG(可直接打印)。中心线语义保留,折痕以灰色虚线提示。

import type { Artwork } from '../types';
import { buildFoldGeometry } from './folds';
import { unfoldLineArt } from './unfold';

function esc(s: string): string {
  return s.replace(/[<>&"']/g, (c) =>
    c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c === '"' ? '&quot;' : '&#39;'
  );
}

/** 纸张坐标(原点中心,y 向上)-> SVG 坐标(原点左上,y 向下) */
function svgPath(points: { x: number; y: number }[], halfW: number, halfH: number): string {
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x + halfW).toFixed(2)},${(halfH - p.y).toFixed(2)}`)
    .join(' ');
}

export function buildPrintSVG(art: Artwork): string {
  const { width: W, height: H } = art.paper;
  const halfW = W / 2;
  const halfH = H / 2;
  const geo = buildFoldGeometry(W, H, art.fold);
  const lines = unfoldLineArt(geo, art.cuts);

  const foldPaths = geo.foldLines
    .map(
      (f) =>
        `  <path d="${svgPath([f.a, f.b], halfW, halfH)}" stroke="#9aa0a6" stroke-width="0.6" stroke-dasharray="4 3" fill="none" />`
    )
    .join('\n');

  const cutPaths: string[] = [];
  for (const line of lines) {
    for (const seg of line.segments) {
      const sw = line.kind === 'hole' ? Math.max(0.8, line.width * 0.15) : Math.max(0.8, line.width * 0.45);
      cutPaths.push(
        `  <path d="${svgPath(seg, halfW, halfH)}${line.kind === 'hole' ? ' Z' : ''}" stroke="#111" stroke-width="${sw.toFixed(2)}" fill="${line.kind === 'hole' ? 'none' : 'none'}" stroke-linecap="round" stroke-linejoin="round" />`
      );
    }
  }

  const paperFill = art.paper.type === 'lazer' ? '#f6d7d2' : '#d9302b';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">
  <title>${esc(art.name)} · 剪线稿</title>
  <rect x="0" y="0" width="${W}" height="${H}" fill="${paperFill}" opacity="0.18" />
  <rect x="0.4" y="0.4" width="${W - 0.8}" height="${H - 0.8}" fill="none" stroke="#444" stroke-width="0.6" />
${foldPaths}
${cutPaths.join('\n')}
  <text x="4" y="${H - 4}" font-size="5" fill="#555" font-family="sans-serif">${esc(art.name)} · ${esc(
    art.fold.type === 'half' ? '对折' : art.fold.type === 'tri' ? '三折(六层)' : '米字折(八层)'
  )} · ${W}×${H}mm · 剪韵坊</text>
</svg>`;
}

export function downloadSVG(art: Artwork): void {
  const svg = buildPrintSVG(art);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${art.name.replace(/[\\/:*?"<>|]/g, '_')}-剪线稿.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function printSVG(art: Artwork): void {
  const svg = buildPrintSVG(art);
  const win = window.open('', '_blank');
  if (!win) {
    downloadSVG(art);
    return;
  }
  win.document.write(
    `<!doctype html><html><head><title>${esc(art.name)} · 打印</title><style>
      @page { size: ${art.paper.width}mm ${art.paper.height}mm; margin: 0; }
      body { margin:0; display:flex; justify-content:center; }
      svg { width: 96vw; height: auto; }
    </style></head><body>${svg}<script>window.onload=()=>{setTimeout(()=>window.print(),300)}<\/script></body></html>`
  );
  win.document.close();
}
