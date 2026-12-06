/**
 * 自研矢量→栅格化（无 Canvas 依赖，可在 Node 自检中运行）。
 *
 * 把展开后的剪/刻路径栅格化为「剩余纸张掩膜」：
 * - 剪线 cut：按刀缝宽度把折线扫成胶囊（线段距离场），只切除刀路本身；
 *   闭合剪线圈内部仍是纸（因此会被连通分析识别为独立碎片）。
 * - 刻孔 hole：先用扫描线填充闭合环内部（整块剔除），再扫刀缝环，
 *   形成真正的透光孔。
 *
 * 网格在纸张四周留 1 个单元的外边距，纸外单元为背景，保证：
 * - 贯通到纸边的刀路与外部背景连通；
 * - 纸边附近细桥的距离场正确（纸边也是边界）。
 *
 * 同一份掩膜既喂给 topology.ts 的断连/细连接分析，也上传为 WebGL2 纹理，
 * 保证检查结论与画面完全一致。
 *
 * 坐标约定：单元 (col,row) 中心的毫米坐标为
 *   mmX = ox + (col + 0.5) * cellMm，mmY = oy + (row + 0.5) * cellMm
 * 其中 ox = oy = -cellMm（四周留一格）。
 */
import type { UnfoldedPath } from './types';

export interface RasterMask {
  /** 网格宽（像素列数，含边距） */
  gw: number;
  /** 网格高（像素行数，含边距） */
  gh: number;
  /** 每像素对应的毫米数（各向同性） */
  cellMm: number;
  /** 网格原点偏移 mm（单元中心公式中的 ox/oy） */
  ox: number;
  oy: number;
  /** 剩余纸张掩膜：255=纸，0=切除/纸外；长度 gw*gh，行优先，y 向下 */
  paper: Uint8Array;
  /** 刻孔内部区域掩膜：1=刻孔剔除区（用于孔域统计与叠加） */
  holeRegion: Uint8Array;
  widthMm: number;
  heightMm: number;
}

export interface RasterOptions {
  /** 纸张长边对应的目标网格像素数（不含边距） */
  maxGridPx?: number;
  /** 刀缝半宽额外膨胀（像素），保证斜线刀路 4 连通无断口 */
  barrierDilatePx?: number;
}

/** 点到线段距离（像素坐标） */
function distToSegmentPx(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return Math.hypot(px - qx, py - qy);
}

/** 扫描线填充闭合多边形（偶-奇规则，支持凹多边形），命中的单元置 1。坐标为像素空间 */
function fillPolygon(mask: Uint8Array, gw: number, gh: number, ptsPx: { x: number; y: number }[], value: number): void {
  if (ptsPx.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of ptsPx) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(gh - 1, Math.ceil(maxY));
  const edges: { ax: number; ay: number; bx: number; by: number }[] = [];
  for (let i = 0; i < ptsPx.length; i++) {
    const a = ptsPx[i];
    const b = ptsPx[(i + 1) % ptsPx.length];
    if (Math.abs(a.y - b.y) > 1e-9) edges.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
  }
  for (let row = y0; row <= y1; row++) {
    const cy = row + 0.5; // 单元中心（像素空间）
    const xs: number[] = [];
    for (const e of edges) {
      const lo = e.ay < e.by ? e.ay : e.by;
      const hi = e.ay < e.by ? e.by : e.ay;
      if (cy < lo || cy >= hi) continue; // 半开区间避免顶点重复
      const t = (cy - e.ay) / (e.by - e.ay);
      xs.push(e.ax + t * (e.bx - e.ax));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      let c0 = Math.ceil(xs[k] - 0.5);
      let c1 = Math.floor(xs[k + 1] - 0.5);
      c0 = c0 < 0 ? 0 : c0;
      c1 = c1 > gw - 1 ? gw - 1 : c1;
      for (let col = c0; col <= c1; col++) mask[row * gw + col] = value;
    }
  }
}

/** 栅格化一条展开路径（直接修改 paper 掩膜） */
function carvePath(
  paper: Uint8Array,
  holeRegion: Uint8Array,
  gw: number,
  gh: number,
  cellMm: number,
  ox: number,
  oy: number,
  path: UnfoldedPath,
  dilatePx: number,
): void {
  const pts = path.points;
  if (pts.length === 0) return;
  const rp = path.kerfMm / 2 / cellMm + dilatePx; // 刀路胶囊半径（像素）
  // mm → 像素空间（单元中心 col+0.5 对应 mm = ox+(col+0.5)*cell）
  const toPx = (p: { x: number; y: number }) => ({ x: (p.x - ox) / cellMm, y: (p.y - oy) / cellMm });

  // 刻孔：先填充内部
  if (path.tool === 'hole' && path.closed && pts.length >= 3) {
    const poly = pts.map(toPx);
    fillPolygon(holeRegion, gw, gh, poly, 1);
  }

  // 扫刀路胶囊（每条线段）
  const segCount = path.closed && pts.length > 2 ? pts.length : pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = toPx(pts[i]);
    const b = toPx(pts[(i + 1) % pts.length]);
    const minC = Math.max(0, Math.floor(Math.min(a.x, b.x) - rp - 1));
    const maxC = Math.min(gw - 1, Math.ceil(Math.max(a.x, b.x) + rp + 1));
    const minR = Math.max(0, Math.floor(Math.min(a.y, b.y) - rp - 1));
    const maxR = Math.min(gh - 1, Math.ceil(Math.max(a.y, b.y) + rp + 1));
    for (let row = minR; row <= maxR; row++) {
      const cy = row + 0.5;
      const base = row * gw;
      for (let col = minC; col <= maxC; col++) {
        const cx = col + 0.5;
        if (distToSegmentPx(cx, cy, a.x, a.y, b.x, b.y) <= rp) {
          paper[base + col] = 0;
        }
      }
    }
  }
}

/**
 * 栅格化展开路径集合。
 * @param widthMm 纸张宽
 * @param heightMm 纸张高
 * @param unfolded unfoldAll 的结果
 */
export function rasterizeUnfolded(
  widthMm: number,
  heightMm: number,
  unfolded: UnfoldedPath[],
  opts: RasterOptions = {},
): RasterMask {
  const maxGridPx = opts.maxGridPx ?? 1300;
  const dilatePx = opts.barrierDilatePx ?? 0.35;
  const cellMm = Math.max(widthMm, heightMm) / maxGridPx;
  const ox = -cellMm;
  const oy = -cellMm;
  // 纸张范围 [0,W] 需要的单元数 + 两侧各一格边距
  const gw = Math.ceil(widthMm / cellMm) + 2;
  const gh = Math.ceil(heightMm / cellMm) + 2;
  const n = gw * gh;

  // 初始：单元中心落在纸内即为纸，否则为纸外背景
  const paper = new Uint8Array(n);
  for (let row = 0; row < gh; row++) {
    const cyMm = oy + (row + 0.5) * cellMm;
    const inY = cyMm >= 0 && cyMm <= heightMm;
    const base = row * gw;
    if (!inY) continue;
    for (let col = 0; col < gw; col++) {
      const cxMm = ox + (col + 0.5) * cellMm;
      if (cxMm >= 0 && cxMm <= widthMm) paper[base + col] = 255;
    }
  }

  const holeRegion = new Uint8Array(n);
  for (const p of unfolded) carvePath(paper, holeRegion, gw, gh, cellMm, ox, oy, p, dilatePx);

  // 刻孔内部整块剔除（填充结果）
  for (let i = 0; i < n; i++) {
    if (holeRegion[i]) paper[i] = 0;
  }

  return { gw, gh, cellMm, ox, oy, paper, holeRegion, widthMm, heightMm };
}

/** 栅格单元中心 → 毫米 */
export function cellCenterMm(mask: RasterMask, col: number, row: number): { x: number; y: number } {
  return { x: mask.ox + (col + 0.5) * mask.cellMm, y: mask.oy + (row + 0.5) * mask.cellMm };
}
