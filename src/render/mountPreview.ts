// 共享 WebGL 预览:把当前(或指定)作品的展开几何喂给 PaperRenderer。

import type { Artwork, Pt } from '../types';
import { buildFoldGeometry } from '../core/folds';
import { unfoldCutPolygons } from '../core/unfold';
import { PaperRenderer } from './PaperRenderer';

export interface PreviewHandle {
  setBacklight(v: boolean): void;
  rerender(): void;
  dispose(): void;
}

export function mountPreview(
  canvas: HTMLCanvasElement,
  getArt: () => Artwork | null,
  opts: { backlight?: boolean } = {}
): PreviewHandle {
  let renderer: PaperRenderer | null = null;
  let backlight = opts.backlight ?? false;
  let raf = 0;
  let cached: ReturnType<typeof build> | null = null;
  let sig = '';

  const signature = (art: Artwork) =>
    `${art.cuts.length}:${art.cuts.reduce((n, c) => n + c.points.length + (c.subLoops?.length ?? 0), 0)}:` +
    `${art.bladeWidth}:${art.paper.type}:${art.fold.type}:${art.paper.width}x${art.paper.height}:${backlight}`;

  const build = (art: Artwork) => {
    const geo = buildFoldGeometry(art.paper.width, art.paper.height, art.fold);
    const pieces = unfoldCutPolygons(geo, art.cuts);
    const hw = art.paper.width / 2;
    const hh = art.paper.height / 2;
    const sheet: Pt[] = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
    return {
      sheet,
      cutPolys: pieces.map((p) => p.polygon),
      foldLines: geo.foldLines,
      halfW: hw,
      halfH: hh,
      paper: art.paper.type === 'lazer' ? 1 : 0,
      backlight,
    };
  };

  const loop = () => {
    const art = getArt();
    if (art && renderer) {
      const s = signature(art);
      if (s !== sig || !cached) {
        sig = s;
        cached = build(art);
      }
      // 每帧用缓存几何重绘(响应尺寸变化与逆光闪烁),不重算展开
      renderer.render(cached);
    }
    raf = requestAnimationFrame(loop);
  };

  try {
    renderer = new PaperRenderer(canvas);
    raf = requestAnimationFrame(loop);
  } catch (e) {
    const c = canvas;
    c.replaceWith(Object.assign(document.createElement('div'), {
      className: 'empty',
      textContent: 'WebGL2 初始化失败:' + (e as Error).message,
    }));
  }

  return {
    setBacklight(v) {
      backlight = v;
      sig = ''; // 强制下次重建(backlight 进入签名)
    },
    rerender() {
      const art = getArt();
      if (art && renderer) {
        cached = build(art);
        renderer.render(cached);
      }
    },
    dispose() {
      cancelAnimationFrame(raf);
    },
  };
}
