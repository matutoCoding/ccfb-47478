/**
 * 几何工具：图案原语（圆/弧/多边形/花瓣/心形等，单位 mm，折叠包坐标）
 * 与手绘折线的平滑、Douglas–Peucker 抽稀。种子作品与编辑器共用，
 * 保证内置测试作品和用户手绘走同一套数据结构。
 */
import type { CutPath, CutTool, Vec2 } from './types';
import { uid } from './fold';

/** 默认刀缝宽度 mm（剪刀/刻刀切口的物理宽度；拓扑连续性另由栅格膨胀保证） */
export const DEFAULT_KERF_MM = 0.5;

export function makePath(tool: CutTool, points: Vec2[], opts: { closed?: boolean; kerfMm?: number; name?: string; id?: string } = {}): CutPath {
  return {
    id: opts.id ?? uid('p'),
    tool,
    points: points.map((p) => ({ x: round2(p.x), y: round2(p.y) })),
    closed: opts.closed ?? tool === 'hole',
    kerfMm: opts.kerfMm ?? DEFAULT_KERF_MM,
    name: opts.name,
  };
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** 圆（返回闭合环顶点） */
export function circle(cx: number, cy: number, r: number, seg = 48): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

/** 椭圆 */
export function ellipse(cx: number, cy: number, rx: number, ry: number, seg = 48, rot = 0): Vec2[] {
  const pts: Vec2[] = [];
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    pts.push({ x: cx + x * cr - y * sr, y: cy + x * sr + y * cr });
  }
  return pts;
}

/** 圆弧（open，从 a0 到 a1，角度弧度，y 向下） */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, seg = 24): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = a0 + ((a1 - a0) * i) / seg;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

/** 正多边形顶点（n 边），rot 为起始角 */
export function polygon(cx: number, cy: number, r: number, n: number, rot = -Math.PI / 2): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

/** 星形（多角星，outer/inner 半径交替） */
export function star(cx: number, cy: number, rOuter: number, rInner: number, points = 5, rot = -Math.PI / 2): Vec2[] {
  const pts: Vec2[] = [];
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = rot + (i / total) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

/**
 * 花瓣（透镜形闭合环）：以 (cx,cy) 为基部中心、沿角度 dir 伸出，
 * length 为瓣长、width 为最宽处。返回闭合轮廓。
 */
export function petal(cx: number, cy: number, dir: number, length: number, width: number, seg = 16): Vec2[] {
  const pts: Vec2[] = [];
  const dx = Math.cos(dir);
  const dy = Math.sin(dir);
  const nx = -dy;
  const ny = dx;
  // 两条贝塞尔样的边：基部 -> 尖端，用正弦鼓起
  const edge = (side: number) => {
    const arr: Vec2[] = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      const along = t * length;
      const bulge = Math.sin(Math.PI * t) * width * 0.5 * side;
      arr.push({
        x: cx + dx * along + nx * bulge,
        y: cy + dy * along + ny * bulge,
      });
    }
    return arr;
  };
  const e1 = edge(1);
  const e2 = edge(-1).reverse();
  return [...e1, ...e2.slice(1, -1)];
}

/** 半心（对折用）：对称轴在 x=0（折痕），心尖朝 +y，右半轮廓 u∈[0,r] */
export function halfHeart(creaseX: number, topY: number, size: number): Vec2[] {
  // 经典心形右半：从凹口 (creaseX, topY) 出发，经右弧到心尖 (creaseX, topY+size)
  const pts: Vec2[] = [];
  const s = size;
  // 用两段贝塞尔采样
  const cubic = (p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, n: number): Vec2[] => {
    const out: Vec2[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const mt = 1 - t;
      out.push({
        x: mt ** 3 * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t ** 3 * p3.x,
        y: mt ** 3 * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t ** 3 * p3.y,
      });
    }
    return out;
  };
  const notch = { x: creaseX, y: topY + s * 0.18 };
  const rightTop = { x: creaseX + s * 0.55, y: topY };
  const rightBelly = { x: creaseX + s * 0.62, y: topY + s * 0.42 };
  const tip = { x: creaseX, y: topY + s };
  const a = cubic(notch, { x: creaseX + s * 0.1, y: topY - s * 0.02 }, rightTop, rightTop, 12);
  const b = cubic(rightTop, { x: creaseX + s * 0.72, y: topY + s * 0.12 }, rightBelly, rightBelly, 12);
  const c = cubic(rightBelly, { x: creaseX + s * 0.6, y: topY + s * 0.7 }, { x: creaseX + s * 0.18, y: topY + s * 0.86 }, tip, 16);
  pts.push(...a, ...b.slice(1), ...c.slice(1));
  return pts;
}

/** Douglas–Peucker 抽稀（容差 mm） */
export function simplifyPolyline(points: Vec2[], toleranceMm: number): Vec2[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  const sqTol = toleranceMm * toleranceMm;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    const a = points[first];
    const b = points[last];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    for (let i = first + 1; i < last; i++) {
      const p = points[i];
      let d2: number;
      if (len2 === 0) {
        d2 = (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
      } else {
        let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        const qx = a.x + t * dx;
        const qy = a.y + t * dy;
        d2 = (p.x - qx) ** 2 + (p.y - qy) ** 2;
      }
      if (d2 > maxDist) { maxDist = d2; index = i; }
    }
    if (maxDist > sqTol && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]).map((p) => ({ ...p }));
}

/** 手绘点轻平滑（相邻平均 + 端点保持），用于减少抖动 */
export function smoothHand(points: Vec2[], passes = 1): Vec2[] {
  let pts = points.map((p) => ({ ...p }));
  for (let pass = 0; pass < passes; pass++) {
    if (pts.length < 3) break;
    const next = pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return { ...p };
      const a = pts[i - 1];
      const b = pts[i + 1];
      return { x: p.x * 0.5 + (a.x + b.x) * 0.25, y: p.y * 0.5 + (a.y + b.y) * 0.25 };
    });
    pts = next;
  }
  return pts;
}

/** 对折包坐标做边界夹取（手绘越界保护） */
export function clampToPacket(p: Vec2, w: number, h: number, triangle: boolean): Vec2 {
  let x = Math.max(0, Math.min(w, p.x));
  let y = Math.max(0, Math.min(h, p.y));
  if (triangle && x + y > w) {
    const s = w / (x + y);
    x *= s;
    y *= s;
  }
  return { x: round2(x), y: round2(y) };
}

/** 两点间折线（直线刀路工具） */
export function linePoints(a: Vec2, b: Vec2, seg = 1): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i <= seg; i++) out.push({ x: a.x + ((b.x - a.x) * i) / seg, y: a.y + ((b.y - a.y) * i) / seg });
  return out;
}
