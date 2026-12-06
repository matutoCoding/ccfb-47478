/**
 * 断连 / 细连接拓扑分析（纯 TypeScript）。
 *
 * 三道检查，覆盖学员最担心的两类事故，且互不遗漏：
 * 1. 断开碎片：对「剩余纸张」做 4 连通域标记。最大域为主纸体，
 *    其余纸域就是展开后会掉下来的碎片（切口贯通到纸边 / 闭合剪线圈内芯等）。
 * 2. 太细连接：对纸掩膜做精确欧氏距离变换，取每个纸像素到最近切口/纸边的距离。
 *    宽度小于阈值的纸桥其像素全部落在「细带」(距离 < 阈值/2) 内；
 *    对细带做连通域标记，若一条细带同时邻接 >=2 个「厚核」连通域，
 *    它就是连接两个大块的窄桥，报告最窄处实测宽度与位置。
 *    —— 已经完全断开的桥会在第 1 步成为碎片，这里只抓「还连着但快断」的。
 * 3. 镂空孔：对刻孔填充区做连通域统计，得到每个透光孔的面积/位置。
 */
import type { CheckOptions, CheckOverlay, FragmentInfo, HoleInfo, NeckInfo } from './types';
import type { RasterMask } from './raster';

export interface CompStat {
  label: number;
  count: number;
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
  sumX: number; // 单元中心 x 之和（像素）
  sumY: number;
}

/** 4 连通域标记；foreground[idx]!=0 为前景。labels 0 表示背景 */
export function labelComponents(
  foreground: Uint8Array | Uint32Array,
  gw: number,
  gh: number,
): { labels: Uint32Array; count: number; comps: CompStat[] } {
  const n = gw * gh;
  const labels = new Uint32Array(n);
  const stack = new Int32Array(n);
  const comps: CompStat[] = [];
  let label = 0;
  for (let start = 0; start < n; start++) {
    if (!foreground[start] || labels[start] !== 0) continue;
    label++;
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    let count = 0;
    let minCol = gw;
    let maxCol = -1;
    let minRow = gh;
    let maxRow = -1;
    let sumX = 0;
    let sumY = 0;
    while (top > 0) {
      const idx = stack[--top];
      const col = idx % gw;
      const row = (idx / gw) | 0;
      count++;
      if (col < minCol) minCol = col;
      if (col > maxCol) maxCol = col;
      if (row < minRow) minRow = row;
      if (row > maxRow) maxRow = row;
      sumX += col + 0.5;
      sumY += row + 0.5;
      // 4 邻域
      if (col > 0) {
        const ni = idx - 1;
        if (foreground[ni] && labels[ni] === 0) { labels[ni] = label; stack[top++] = ni; }
      }
      if (col + 1 < gw) {
        const ni = idx + 1;
        if (foreground[ni] && labels[ni] === 0) { labels[ni] = label; stack[top++] = ni; }
      }
      if (row > 0) {
        const ni = idx - gw;
        if (foreground[ni] && labels[ni] === 0) { labels[ni] = label; stack[top++] = ni; }
      }
      if (row + 1 < gh) {
        const ni = idx + gw;
        if (foreground[ni] && labels[ni] === 0) { labels[ni] = label; stack[top++] = ni; }
      }
    }
    comps.push({ label, count, minCol, maxCol, minRow, maxRow, sumX, sumY });
  }
  return { labels, count: label, comps };
}

/** 一维平方距离变换（Felzenszwalb & Huttenlocher 抛物线包络） */
function dt1d(f: Float64Array): Float64Array {
  const n = f.length;
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const BIG = 1e12;
  for (let i = 0; i < n; i++) if (!isFinite(f[i])) f[i] = BIG;
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k] && k > 0) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const vk = v[k];
    d[q] = (q - vk) * (q - vk) + f[vk];
  }
  return d;
}

/** 二维精确欧氏距离（单位：像素），返回每个栅格到最近背景(纸外/切除)单元的距离 */
export function euclideanDistanceToBg(mask: RasterMask): Float64Array {
  const { gw, gh, paper } = mask;
  const n = gw * gh;
  const d2 = new Float64Array(n);
  const BIG = 1e12;
  for (let i = 0; i < n; i++) d2[i] = paper[i] === 255 ? BIG : 0;

  const tmp = new Float64Array(Math.max(gw, gh));
  // 列方向
  for (let c = 0; c < gw; c++) {
    for (let r = 0; r < gh; r++) tmp[r] = d2[r * gw + c];
    const out = dt1d(tmp.subarray(0, gh));
    for (let r = 0; r < gh; r++) d2[r * gw + c] = out[r];
  }
  // 行方向
  for (let r = 0; r < gh; r++) {
    const base = r * gw;
    for (let c = 0; c < gw; c++) tmp[c] = d2[base + c];
    const out = dt1d(tmp.subarray(0, gw));
    for (let c = 0; c < gw; c++) d2[base + c] = out[c];
  }
  for (let i = 0; i < n; i++) d2[i] = Math.sqrt(d2[i]);
  return d2;
}

export interface TopologyAnalysis {
  paperLabels: Uint32Array;
  paperComps: CompStat[];
  mainLabel: number;
  fragments: FragmentInfo[];
  necks: NeckInfo[];
  holes: HoleInfo[];
  overlay: CheckOverlay;
}

export function analyzeTopology(mask: RasterMask, opts: CheckOptions = {}): TopologyAnalysis {
  const thinWidth = opts.thinWidthMm ?? 2.0;
  const dangerWidth = opts.dangerWidthMm ?? 0.9;
  const debrisArea = opts.debrisAreaMm2 ?? 12;
  const minFragmentArea = opts.minFragmentAreaMm2 ?? 1.0;
  const { gw, gh, cellMm, paper, holeRegion } = mask;
  const n = gw * gh;

  // ---- 1. 纸张连通域 / 碎片（亚分辨率单元级噪声按面积过滤）----
  const paperFg = new Uint8Array(n);
  for (let i = 0; i < n; i++) paperFg[i] = paper[i] === 255 ? 1 : 0;
  const paperLab = labelComponents(paperFg, gw, gh);
  const paperComps = paperLab.comps;
  let mainLabel = 1;
  let mainCount = -1;
  for (const c of paperComps) {
    if (c.count > mainCount) { mainCount = c.count; mainLabel = c.label; }
  }

  const fragments: FragmentInfo[] = [];
  for (const c of paperComps) {
    if (c.label === mainLabel) continue;
    const areaMm2 = c.count * cellMm * cellMm;
    if (areaMm2 < minFragmentArea) continue; // 单细胞级栅格毛刺，不是真实碎片
    fragments.push({
      id: c.label,
      areaMm2,
      bbox: {
        x: mask.ox + c.minCol * cellMm,
        y: mask.oy + c.minRow * cellMm,
        w: (c.maxCol - c.minCol + 1) * cellMm,
        h: (c.maxRow - c.minRow + 1) * cellMm,
      },
      centroid: { x: mask.ox + (c.sumX / c.count) * cellMm, y: mask.oy + (c.sumY / c.count) * cellMm },
      debris: areaMm2 < debrisArea,
    });
  }
  fragments.sort((a, b) => b.areaMm2 - a.areaMm2);

  // ---- 2. 细连接不在高分辨率掩膜上直接做 ----
  // 高分辨率下剪线交汇点、刀路与孔相切处会产生单细胞级脊点毛刺。
  // 细桥检测统一由 detectNecks() 在独立的粗分辨率掩膜上完成（见 check.ts），
  // 此处保留空结果与空叠加层。
  const necks: NeckInfo[] = [];
  const neckMask = new Uint8Array(n);

  // ---- 3. 刻孔统计 ----
  const holeFg = new Uint8Array(n);
  for (let i = 0; i < n; i++) holeFg[i] = holeRegion[i] ? 1 : 0;
  const holeLab = labelComponents(holeFg, gw, gh);
  const holes: HoleInfo[] = [];
  for (const c of holeLab.comps) {
    holes.push({
      id: c.label,
      areaMm2: c.count * cellMm * cellMm,
      bbox: {
        x: mask.ox + c.minCol * cellMm,
        y: mask.oy + c.minRow * cellMm,
        w: (c.maxCol - c.minCol + 1) * cellMm,
        h: (c.maxRow - c.minRow + 1) * cellMm,
      },
      centroid: { x: mask.ox + (c.sumX / c.count) * cellMm, y: mask.oy + (c.sumY / c.count) * cellMm },
    });
  }
  holes.sort((a, b) => b.areaMm2 - a.areaMm2);

  const fragmentLabels = fragments.map((f) => f.id);
  const overlay: CheckOverlay = {
    labels: paperLab.labels,
    fragmentLabels,
    neckMask,
    holeLabels: holeLab.labels,
  };

  return { paperLabels: paperLab.labels, paperComps, mainLabel, fragments, necks, holes, overlay };
}

/**
 * 细连接（窄纸桥）检测，建议在粗分辨率掩膜上调用（cell ≈ 0.4–0.6mm），
 * 以抑制剪线交汇/刀孔相切处的亚像素毛刺，同时不漏掉宽度 < thinWidthMm 的桥。
 *
 * 算法：距离场 d → 厚核 core={d≥T/2} 连通域；细带 thin={纸且 d<T/2} 连通域；
 * 一条细带邻接 ≥2 个厚核即判定为连接两个大块的窄桥；桥宽取细带内最窄脊点
 * （距离场局部极大）的 2d。返回按宽度升序的 NeckInfo。
 */
export function detectNecks(mask: RasterMask, opts: CheckOptions = {}): NeckInfo[] {
  const thinWidth = opts.thinWidthMm ?? 2.0;
  const dangerWidth = opts.dangerWidthMm ?? 0.9;
  const { gw, gh, cellMm, paper } = mask;
  const n = gw * gh;

  // 主纸体标签（细桥只统计主纸体内部）
  const paperFg = new Uint8Array(n);
  for (let i = 0; i < n; i++) paperFg[i] = paper[i] === 255 ? 1 : 0;
  const paperLab = labelComponents(paperFg, gw, gh);
  let mainLabel = 1;
  let mainCount = -1;
  for (const c of paperLab.comps) if (c.count > mainCount) { mainCount = c.count; mainLabel = c.label; }

  const distPx = euclideanDistanceToBg(mask);
  const distMm = new Float64Array(n);
  for (let i = 0; i < n; i++) distMm[i] = distPx[i] * cellMm;

  const thinHalf = thinWidth / 2;
  const coreFg = new Uint8Array(n);
  const thinFg = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (paper[i] !== 255) continue;
    if (distMm[i] >= thinHalf) coreFg[i] = 1;
    else thinFg[i] = 1;
  }
  const coreLab = labelComponents(coreFg, gw, gh);
  const thinLab = labelComponents(thinFg, gw, gh);

  // 脊线（8 邻域局部极大）
  const ridgeFg = new Uint8Array(n);
  for (let row = 0; row < gh; row++) {
    for (let col = 0; col < gw; col++) {
      const i = row * gw + col;
      if (paper[i] !== 255) continue;
      let isRidge = true;
      const d0 = distMm[i];
      for (let dr = -1; dr <= 1 && isRidge; dr++) {
        const rr = row + dr;
        if (rr < 0 || rr >= gh) continue;
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const cc = col + dc;
          if (cc < 0 || cc >= gw) continue;
          const j = rr * gw + cc;
          if (paper[j] === 255 && distMm[j] > d0 + 1e-9) { isRidge = false; break; }
        }
      }
      if (isRidge) ridgeFg[i] = 1;
    }
  }

  const necks: NeckInfo[] = [];
  let neckId = 0;
  for (const tc of thinLab.comps) {
    const adjacentCores = new Set<number>();
    let paperLabelOfBand = 0;
    let bestRidgeD = Infinity;
    let bestRidgeIdx = -1;
    let maxD = -1;
    let maxIdx = -1;
    for (let i = 0; i < n; i++) {
      if (thinLab.labels[i] !== tc.label) continue;
      if (paperLabelOfBand === 0) paperLabelOfBand = paperLab.labels[i];
      if (distMm[i] > maxD) { maxD = distMm[i]; maxIdx = i; }
      if (ridgeFg[i] && distMm[i] < bestRidgeD) { bestRidgeD = distMm[i]; bestRidgeIdx = i; }
      const col = i % gw;
      const row = (i / gw) | 0;
      if (col > 0 && coreLab.labels[i - 1]) adjacentCores.add(coreLab.labels[i - 1]);
      if (col + 1 < gw && coreLab.labels[i + 1]) adjacentCores.add(coreLab.labels[i + 1]);
      if (row > 0 && coreLab.labels[i - gw]) adjacentCores.add(coreLab.labels[i - gw]);
      if (row + 1 < gh && coreLab.labels[i + gw]) adjacentCores.add(coreLab.labels[i + gw]);
    }
    if (paperLabelOfBand !== mainLabel) continue;
    if (adjacentCores.size < 2) continue;
    neckId++;
    const measureIdx = bestRidgeIdx >= 0 ? bestRidgeIdx : maxIdx;
    // 栅格中心距对宽度有约半个像素的系统偏差，补回一个 cell 的量化量
    const widthMm = Math.max(0.2, 2 * distMm[measureIdx] + cellMm * 0.5);
    const severity: NeckInfo['severity'] = widthMm < dangerWidth ? 'danger' : 'thin';
    const mc = measureIdx % gw;
    const mr = (measureIdx / gw) | 0;
    necks.push({
      id: neckId,
      x: mask.ox + (mc + 0.5) * cellMm,
      y: mask.oy + (mr + 0.5) * cellMm,
      widthMm: Math.round(widthMm * 100) / 100,
      severity,
      cores: adjacentCores.size,
    });
  }
  necks.sort((a, b) => a.widthMm - b.widthMm);
  // 重新编号（排序后 id 连续）
  necks.forEach((nk, i) => { nk.id = i + 1; });
  return necks;
}
