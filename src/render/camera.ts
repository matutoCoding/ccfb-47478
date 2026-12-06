/**
 * 毫米坐标 ↔ 画布 CSS 像素 的相机变换（2D 俯视，y 向下）。
 * GL 着色器与 Canvas2D 叠加层共用同一相机，保证图形与标注对齐。
 */
export interface Camera {
  /** CSS 像素 / 毫米 */
  scale: number;
  /** 毫米原点 (0,0) 在 CSS 像素中的位置 */
  ox: number;
  oy: number;
  cssW: number;
  cssH: number;
}

export interface MmRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function fitCamera(rect: MmRect, cssW: number, cssH: number, pad = 28): Camera {
  const availW = Math.max(50, cssW - pad * 2);
  const availH = Math.max(50, cssH - pad * 2);
  const scale = Math.min(availW / rect.w, availH / rect.h);
  const ox = (cssW - rect.w * scale) / 2 - rect.x * scale;
  const oy = (cssH - rect.h * scale) / 2 - rect.y * scale;
  return { scale, ox, oy, cssW, cssH };
}

export function mmToScreen(cam: Camera, x: number, y: number): { x: number; y: number } {
  return { x: x * cam.scale + cam.ox, y: y * cam.scale + cam.oy };
}

export function screenToMm(cam: Camera, sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - cam.ox) / cam.scale, y: (sy - cam.oy) / cam.scale };
}

/** 以屏幕点 (sx,sy) 为锚缩放（factor>1 放大） */
export function zoomAt(cam: Camera, factor: number, sx: number, sy: number, minScale = 0.2, maxScale = 60): Camera {
  const scale = Math.max(minScale, Math.min(maxScale, cam.scale * factor));
  const k = scale / cam.scale;
  // 保持锚点对应的毫米点不动：sx = mx*scale+ox => ox' = sx - mx*scale'
  const mx = (sx - cam.ox) / cam.scale;
  const my = (sy - cam.oy) / cam.scale;
  return { ...cam, scale, ox: sx - mx * scale, oy: sy - my * scale };
}

export function panBy(cam: Camera, dxPx: number, dyPx: number): Camera {
  return { ...cam, ox: cam.ox + dxPx, oy: cam.oy + dyPx };
}

/** 把相机限制在合理范围内（避免纸被拖飞） */
export function clampCamera(cam: Camera, rect: MmRect): Camera {
  const minX = cam.cssW - rect.w * cam.scale - 40;
  const maxX = 40;
  const minY = cam.cssH - rect.h * cam.scale - 40;
  const maxY = 40;
  return {
    ...cam,
    ox: Math.min(maxX, Math.max(minX, cam.ox)),
    oy: Math.min(maxY, Math.max(minY, cam.oy)),
  };
}
