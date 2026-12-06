/**
 * 剪线稿导出：把展开后的完整图案（所有折叠层副本）写成毫米坐标系 SVG，
 * 可下载打印（100% 比例即真实尺寸），也可在新窗口中调用浏览器打印。
 * 折痕、纸边、剪线、刻孔分层绘制，与屏幕预览同源。
 */
import { buildFoldMap, unfoldAll } from '../core/fold';
import type { Artwork } from '../core/types';

function xmlEscape(s: string): string {
  return s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
}

function foldLabel(art: Artwork): string {
  const f = art.fold;
  if (f.kind === 'half') return f.axis === 'h' ? '对折（横折 · 2 层）' : '对折（竖折 · 2 层）';
  if (f.kind === 'third') return f.axis === 'h' ? '三折（横三等分 · 3 层）' : '三折（竖三等分 · 3 层）';
  return '米字折（八层 D4 对称）';
}

const PAPER_LABEL: Record<string, string> = {
  'xuan-red': '红宣',
  'wax-red': '蜡光纸',
};

export function buildCutSheetSVG(art: Artwork): string {
  const map = buildFoldMap(art.paper, art.fold);
  const unfolded = unfoldAll(art.paths, map);
  const W = art.paper.widthMm;
  const H = art.paper.heightMm;
  const pad = 14; // 打印页内边距 mm（SVG 画布在纸尺寸外另加标题区）
  const titleH = 26;
  const svgW = W + pad * 2;
  const svgH = H + pad * 2 + titleH;
  const ox = pad;
  const oy = pad + titleH;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}mm" height="${svgH}mm" viewBox="0 0 ${svgW} ${svgH}" font-family="'Noto Serif SC','SimSun','Songti SC',serif">`,
  );
  parts.push(`<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#ffffff"/>`);
  // 标题区
  parts.push(
    `<text x="${pad}" y="${pad + 6}" font-size="7" fill="#2b2b2b" font-weight="700">${xmlEscape(art.name)} · 剪纸剪线稿（展开图）</text>`,
  );
  parts.push(
    `<text x="${pad}" y="${pad + 15}" font-size="4.2" fill="#666">纸张：${PAPER_LABEL[art.paper.kind] ?? art.paper.kind} ${W}×${H}mm　|　折法：${foldLabel(art)}　|　路径 ${art.paths.length} 条 / 展开刀路 ${unfolded.length} 段</text>`,
  );
  parts.push(
    `<text x="${svgW - pad}" y="${pad + 15}" font-size="4.2" fill="#999" text-anchor="end">非遗剪纸工坊 · 打印请选 100% 实际大小</text>`,
  );

  // 纸张边界
  parts.push(`<rect x="${ox}" y="${oy}" width="${W}" height="${H}" fill="#fdf6ec" stroke="#b9a98c" stroke-width="0.35"/>`);

  // 折痕（虚线）
  for (const c of map.creases) {
    parts.push(
      `<line x1="${ox + c.x1}" y1="${oy + c.y1}" x2="${ox + c.x2}" y2="${oy + c.y2}" stroke="#c9b18a" stroke-width="0.3" stroke-dasharray="2.2 1.6"/>`,
    );
  }

  // 刀路：剪线黑色实线；刻孔深红实线 + 极浅填充提示剔除区
  for (const up of unfolded) {
    const pts = up.points.map((p) => `${(ox + p.x).toFixed(2)},${(oy + p.y).toFixed(2)}`).join(' ');
    if (up.tool === 'hole' && up.closed) {
      parts.push(`<polygon points="${pts}" fill="rgba(198,27,23,0.07)" stroke="#b3261e" stroke-width="0.45" stroke-linejoin="round"/>`);
    } else if (up.closed) {
      parts.push(`<polygon points="${pts}" fill="none" stroke="#1f1f1f" stroke-width="0.4" stroke-linejoin="round"/>`);
    } else {
      parts.push(`<polyline points="${pts}" fill="none" stroke="#1f1f1f" stroke-width="0.4" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
  }

  // 图例
  const ly = oy + H + 8;
  parts.push(`<line x1="${ox}" y1="${ly - 1.5}" x2="${ox + 8}" y2="${ly - 1.5}" stroke="#1f1f1f" stroke-width="0.4"/>`);
  parts.push(`<text x="${ox + 10}" y="${ly}" font-size="3.6" fill="#555">剪线（剪刀走刀）</text>`);
  parts.push(`<rect x="${ox + 46}" y="${ly - 3.2}" width="8" height="3.2" fill="rgba(198,27,23,0.10)" stroke="#b3261e" stroke-width="0.4"/>`);
  parts.push(`<text x="${ox + 56}" y="${ly}" font-size="3.6" fill="#555">刻孔（闭合环内剔除）</text>`);
  parts.push(`<line x1="${ox + 112}" y1="${ly - 1.5}" x2="${ox + 120}" y2="${ly - 1.5}" stroke="#c9b18a" stroke-width="0.3" stroke-dasharray="2 1.5"/>`);
  parts.push(`<text x="${ox + 122}" y="${ly}" font-size="3.6" fill="#555">折痕</text>`);
  parts.push(`</svg>`);
  return parts.join('\n');
}

export function downloadSVG(art: Artwork): void {
  const svg = buildCutSheetSVG(art);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${art.name.replace(/[\\/:*?"<>|]/g, '_')}-剪线稿.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 在新窗口打开剪线稿并唤起打印 */
export function printCutSheet(art: Artwork): void {
  const svg = buildCutSheetSVG(art);
  const W = art.paper.widthMm + 28;
  const H = art.paper.heightMm + 28 + 26;
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    // 弹窗被拦截时退化为下载
    downloadSVG(art);
    return;
  }
  win.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${xmlEscape(art.name)} 剪线稿打印</title>
<style>
  @page { size: ${W}mm ${H}mm; margin: 0; }
  html,body{margin:0;padding:0;background:#fff;}
  .sheet{width:${W}mm;height:${H}mm;display:flex;align-items:flex-start;justify-content:center;}
  svg{width:${W}mm;height:${H}mm;}
  .tip{font:13px/1.6 "Microsoft YaHei",sans-serif;color:#666;padding:12px 16px;}
  @media print { .tip{display:none;} }
</style></head><body>
  <div class="tip">打印对话框中请选择「实际大小 / 100%」，边距选「无」，即可得到与纸张等大的剪线稿。</div>
  <div class="sheet">${svg}</div>
  <script>window.onload=function(){ setTimeout(function(){ window.print(); }, 350); };<\/script>
</body></html>`);
  win.document.close();
}
