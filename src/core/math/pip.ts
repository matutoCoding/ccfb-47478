// 点在多边形内:射线法,支持凹多边形;边界点视为内部。

import type { Pt } from '../../types';

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  const n = poly.length;
  if (n < 3) return false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poly[i];
    const b = poly[j];
    // 边界判定:叉积为 0 且在包围盒内
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (
      Math.abs(cross) < 1e-9 &&
      Math.min(a.x, b.x) - 1e-9 <= p.x &&
      p.x <= Math.max(a.x, b.x) + 1e-9 &&
      Math.min(a.y, b.y) - 1e-9 <= p.y &&
      p.y <= Math.max(a.y, b.y) + 1e-9
    ) {
      return true;
    }
    if (a.y > p.y !== b.y > p.y) {
      const xHit = a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (xHit > p.x) inside = !inside;
    }
  }
  return inside;
}
