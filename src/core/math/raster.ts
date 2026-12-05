// 纯 TS 软件栅格器 + 断连/细颈分析(无 DOM 依赖,可在 Node 下单测)。
// 思路:
//   纸张像素=true,所有展开刀路多边形覆盖处置 false;
//   4-邻域 BFS 求连通域 —— 内部孤岛即【断开的碎片】,主体被切成多个即【整张分裂】;
//   Felzenszwalb 精确欧氏距离变换给出每个纸像素到最近刀路/纸边的距离,
//   多阈值腐蚀观察连通域何时断裂 —— 断裂阈值即细颈半宽。

import type { AnalyzeIssue, Pt } from '../../types';
import { pointInPolygon } from './pip';

export interface RasterResult {
  cols: number;
  rows: number;
  cellMm: number;
  /** 纸张掩码(含刀路后),行优先,true=纸 */
  paper: Uint8Array;
  /** 连通域标签(0 表示刀路/纸外) */
  labels: Int32Array;
  componentCount: number;
  /** 每个连通域的像素数与是否接触纸张外边界 */
  compStats: { size: number; touchesBorder: boolean; pixels: number[] }[];
}

export interface NeckIssue {
  positions: Pt[];
  minWidth: number;
}

export interface RasterAnalysis {
  result: RasterResult;
  fragments: { positions: Pt[]; size: number }[];
  splitComponents: number;
  necks: NeckIssue[];
  minBridgeWidth: number;
}

/** Felzenszwalb 1D 平方距离变换(输入:零点为 0,其余为大数) */
function dt1d(f: Float64Array): Float64Array {
  const n = f.length;
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s: number;
    while (true) {
      const i2 = v[k];
      s = (f[q] + q * q - (f[i2] + i2 * i2)) / (2 * (q - i2));
      if (s <= z[k] && k > 0) {
        k--;
      } else break;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const site = v[k];
    d[q] = (q - site) * (q - site) + f[site];
  }
  return d;
}

/** 2D 精确欧氏距离变换:返回每个 true 像素到最近 false 像素的距离(格) */
export function distanceTransform(mask: Uint8Array, cols: number, rows: number): Float32Array {
  // 无零点区域用网格对角线量级作为"无穷远",避免 1D 平方项溢出
  const inf = (cols + rows) * (cols + rows) + 1;
  const work = new Float64Array(cols * rows);
  for (let i = 0; i < work.length; i++) work[i] = mask[i] ? inf : 0;
  // 沿列
  const col = new Float64Array(rows);
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) col[y] = work[y * cols + x];
    const d = dt1d(col);
    for (let y = 0; y < rows; y++) work[y * cols + x] = d[y];
  }
  // 沿行
  const row = new Float64Array(cols);
  const out = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) row[x] = work[y * cols + x];
    const d = dt1d(row);
    for (let x = 0; x < cols; x++) out[y * cols + x] = Math.sqrt(d[x]);
  }
  return out;
}

export class Rasterizer {
  readonly cols: number;
  readonly rows: number;
  readonly cellMm: number;
  readonly halfW: number;
  readonly halfH: number;
  private mask: Uint8Array;
  /** 刀路挖空掩码(1=该像素被刀路刻除),独立于纸外背景 */
  private cutMask: Uint8Array;

  constructor(widthMm: number, heightMm: number, cellMm = 0.5) {
    this.cellMm = cellMm;
    this.cols = Math.max(8, Math.ceil(widthMm / cellMm));
    this.rows = Math.max(8, Math.ceil(heightMm / cellMm));
    this.halfW = widthMm / 2;
    this.halfH = heightMm / 2;
    this.mask = new Uint8Array(this.cols * this.rows);
    this.cutMask = new Uint8Array(this.cols * this.rows);
  }

  /** 像素中心 -> 纸张坐标 mm */
  pixelToMm(px: number, py: number): Pt {
    return {
      x: -this.halfW + (px + 0.5) * this.cellMm,
      y: this.halfH - (py + 0.5) * this.cellMm,
    };
  }

  private idx(x: number, y: number) {
    return y * this.cols + x;
  }

  /** 填充纸张外框(在裁刀之前调用) */
  fillSheet(sheetPoly: Pt[]) {
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const p = this.pixelToMm(x, y);
        if (pointInPolygon(p, sheetPoly)) this.mask[this.idx(x, y)] = 1;
      }
    }
  }

  /** 刀路多边形:覆盖处置 0(挖空)。多边形为凸,用半平面测试 */
  cutConvex(poly: Pt[]) {
    // 包围盒快速过滤
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of poly) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const x0 = Math.max(0, Math.floor((minX + this.halfW) / this.cellMm) - 1);
    const x1 = Math.min(this.cols - 1, Math.ceil((maxX + this.halfW) / this.cellMm) + 1);
    const y0 = Math.max(0, Math.floor((this.halfH - maxY) / this.cellMm) - 1);
    const y1 = Math.min(this.rows - 1, Math.ceil((this.halfH - minY) / this.cellMm) + 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = this.pixelToMm(x, y);
        const id = this.idx(x, y);
        if (pointInPolygon(p, poly)) {
          this.mask[id] = 0;
          this.cutMask[id] = 1;
        }
      }
    }
  }

  private labelComponents(): {
    labels: Int32Array;
    stats: { size: number; touchesBorder: boolean; pixels: number[] }[];
  } {
    const { cols, rows, mask } = this;
    const labels = new Int32Array(cols * rows);
    const stats: { size: number; touchesBorder: boolean; pixels: number[] }[] = [];
    const queue = new Int32Array(cols * rows);
    let next = 1;
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || labels[start]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      labels[start] = next;
      const pixels: number[] = [];
      let touchesBorder = false;
      while (head < tail) {
        const id = queue[head++];
        pixels.push(id);
        const x = id % cols;
        const y = (id / cols) | 0;
        if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) touchesBorder = true;
        // 4 邻域
        if (x > 0) {
          const n = id - 1;
          if (mask[n] && !labels[n]) {
            labels[n] = next;
            queue[tail++] = n;
          }
        }
        if (x < cols - 1) {
          const n = id + 1;
          if (mask[n] && !labels[n]) {
            labels[n] = next;
            queue[tail++] = n;
          }
        }
        if (y > 0) {
          const n = id - cols;
          if (mask[n] && !labels[n]) {
            labels[n] = next;
            queue[tail++] = n;
          }
        }
        if (y < rows - 1) {
          const n = id + cols;
          if (mask[n] && !labels[n]) {
            labels[n] = next;
            queue[tail++] = n;
          }
        }
      }
      stats.push({ size: tail, touchesBorder, pixels });
      next++;
    }
    return { labels, stats };
  }

  /** 按距离阈值腐蚀指定连通域,统计腐蚀后的 4-邻域分量数并返回各分量像素 */
  private erodeAndLabel(
    pixels: number[],
    dt: Float32Array,
    threshold: number
  ): number[][] {
    const { cols, rows } = this;
    const member = new Uint8Array(cols * rows);
    for (const id of pixels) member[id] = 1;
    const seen = new Uint8Array(cols * rows);
    const comps: number[][] = [];
    for (const root of pixels) {
      if (seen[root] || dt[root] < threshold) continue;
      seen[root] = 1;
      const stack = [root];
      const comp: number[] = [];
      while (stack.length) {
        const id = stack.pop()!;
        comp.push(id);
        const x = id % cols;
        const y = (id / cols) | 0;
        const ns = [x > 0 ? id - 1 : -1, x < cols - 1 ? id + 1 : -1, y > 0 ? id - cols : -1, y < rows - 1 ? id + cols : -1];
        for (const n of ns) {
          if (n < 0 || seen[n] || !member[n] || dt[n] < threshold) continue;
          seen[n] = 1;
          stack.push(n);
        }
      }
      comps.push(comp);
    }
    return comps;
  }

  /**
   * 完整分析。
   * @param minBridgeMm 判定细颈的最小允许连接宽度(mm)
   */
  analyze(minBridgeMm: number): RasterAnalysis {
    const { labels, stats } = this.labelComponents();
    const result: RasterResult = {
      cols: this.cols,
      rows: this.rows,
      cellMm: this.cellMm,
      paper: this.mask,
      labels,
      componentCount: stats.length,
      compStats: stats,
    };

    // 碎片:不接触纸张外边界的连通域(封闭刀路刻出的孤岛)
    const fragments: { positions: Pt[]; size: number }[] = [];
    for (let i = 0; i < stats.length; i++) {
      if (!stats[i].touchesBorder) {
        // 取质心标注
        let sx = 0;
        let sy = 0;
        for (const id of stats[i].pixels) {
          sx += id % this.cols;
          sy += (id / this.cols) | 0;
        }
        const c = this.pixelToMm(sx / stats[i].size, sy / stats[i].size);
        fragments.push({ positions: [c], size: stats[i].size });
      }
    }

    // 距离变换(到最近刀路/纸边)
    const dt = distanceTransform(this.mask, this.cols, this.rows);

    // 细颈判定(腐蚀-连通域增量法,精确定义"桥"):
    // 在阈值 t 腐蚀后,若某个原连通域分裂出【更多】分量,说明该域存在一条宽度
    // 小于 2t 的窄桥;桥在腐蚀到它的半宽时断开。用每个域各自的 t=1 形态做基线,
    // 这样闭合刻孔(基线时孔就已存在)不会因为"孔周围窄"而被误报。
    // 为排除折痕处多层刀路对齐造成的假桥,要求分裂出的分量都具有可观面积(>= 4 个桥宽)。
    const necks: NeckIssue[] = [];
    let minBridgeWidth = Infinity;
    const maxT = Math.max(3, Math.ceil(minBridgeMm / this.cellMm) + 1);
    for (let ci = 0; ci < stats.length; ci++) {
      const { pixels } = stats[ci];
      const baseComps = this.erodeAndLabel(pixels, dt, 1);
      let reported = false;
      for (let t = 2; t <= maxT && !reported; t++) {
        // 存活分量需具备与当前腐蚀尺度相称的面积,避免把刀路锯齿/折痕细缝当桥
        const minViable = Math.max(4, t * t);
        const comps = this.erodeAndLabel(pixels, dt, t).filter((c) => c.length >= minViable);
        if (comps.length > baseComps.length && comps.length >= 2) {
          const widthMm = 2 * (t - 1) * this.cellMm;
          minBridgeWidth = Math.min(minBridgeWidth, widthMm);
          const positions = comps.slice(0, 4).map((comp) => {
            let best = comp[0];
            let bestD = Infinity;
            for (const id of comp) {
              if (dt[id] < bestD) {
                bestD = dt[id];
                best = id;
              }
            }
            return this.pixelToMm(best % this.cols, (best / this.cols) | 0);
          });
          necks.push({ positions, minWidth: widthMm });
          reported = true;
        }
      }
    }
    if (!isFinite(minBridgeWidth)) minBridgeWidth = 0;

    return {
      result,
      fragments,
      splitComponents: stats.filter((s) => s.touchesBorder).length,
      necks,
      minBridgeWidth,
    };
  }
}
