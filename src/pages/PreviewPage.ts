import type { Artwork } from '../types';
import { analyzeArtwork } from '../core/analysis';
import { mountPreview, type PreviewHandle } from '../render/mountPreview';
import { downloadSVG, printSVG } from '../core/export-svg';
import { navigate } from '../state/store';

export function renderPreviewPage(root: HTMLElement, art: Artwork) {
  const result = analyzeArtwork(art, { cellMm: 0.5, minBridgeMm: 2 });

  root.innerHTML = `
    <div class="card">
      <h2>展开预览 · ${art.name}</h2>
      <div class="toolbar">
        <label class="switch"><input type="checkbox" id="backlight" /> 🪟 贴窗逆光(透光效果)</label>
        <button class="btn ghost" id="backEdit">← 回到刻剪</button>
        <button class="btn gold" id="print">打印剪线稿</button>
        <button class="btn ghost" id="export">导出 SVG</button>
      </div>
      <div class="canvas-wrap" style="min-height:520px"><canvas id="pv"></canvas></div>
      <div class="row" style="margin-top:12px">
        <div class="legend">连通区域:${result.componentCount} · 脱落碎片:${result.fragmentCount} ·
          最窄连接:${result.minBridgeWidth ? result.minBridgeWidth.toFixed(1) + ' mm' : '—'}</div>
      </div>
    </div>

    <div class="card">
      <h2>断连 / 细颈检查</h2>
      ${result.issues
        .map(
          (i) => `
        <div class="issue">
          <span class="badge ${i.severity}">${
            i.severity === 'error' ? '错误' : i.severity === 'warning' ? '警告' : '提示'
          }</span>
          <div>${i.message}</div>
        </div>`
        )
        .join('')}
      <p class="hint">
        检查基于 0.5mm 精度软件栅格:4-邻域连通域识别脱落碎片与整张分裂,精确欧氏距离变换 +
        多阈值腐蚀定位细颈。闭合刀路内部是正常刻除的镂空,不会误报;只有同心内外环之间残留的孤岛才判定为碎片。
      </p>
    </div>`;

  const canvas = root.querySelector<HTMLCanvasElement>('#pv')!;
  const handle: PreviewHandle = mountPreview(canvas, () => art);

  root.querySelector<HTMLInputElement>('#backlight')!.addEventListener('change', (e) => {
    handle.setBacklight((e.target as HTMLInputElement).checked);
  });
  root.querySelector('#backEdit')!.addEventListener('click', () => navigate('cut'));
  root.querySelector('#print')!.addEventListener('click', () => printSVG(art));
  root.querySelector('#export')!.addEventListener('click', () => downloadSVG(art));

  return () => handle.dispose();
}
