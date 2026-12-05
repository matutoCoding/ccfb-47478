// 断连/细颈检查入口:栅格分析 + 刀线悬空检测,汇总为教学提示。

import type { AnalyzeResult, Artwork, CutEntity, Pt } from '../types';
import { buildFoldGeometry } from './folds';
import { Rasterizer } from './math/raster';
import { pointInPolygon } from './math/pip';
import { pointInConvex, holeToPolygon } from './math/shapes';
import * as M from './math/mat3';
import { clipConvex, ensureCCW } from './math/shapes';
import { unfoldCutPolygons } from './unfold';

export interface AnalyzeOptions {
  /** 栅格精度 mm/格,默认 0.5 */
  cellMm?: number;
  /** 最小允许连接桥宽度 mm */
  minBridgeMm?: number;
}

/**
 * 计算【闭合刀路】在展开纸上的轮廓环,按刀线分组。
 * 组 = 一条闭合刀线在所有折叠单元上的展开环;同一条刀线的同心内外环才构成嵌套。
 */
function unfoldedClosedLoops(art: Artwork): { cutId: string; loops: Pt[][] }[] {
  const geo = buildFoldGeometry(art.paper.width, art.paper.height, art.fold);
  const groups: { cutId: string; loops: Pt[][] }[] = [];
  for (const cut of art.cuts) {
    if (!cut.closed) continue;
    const perCell: Pt[][] = [];
    // 同一条刀线的主环与同心子环归入同一组
    const rings: Pt[][] =
      cut.tool === 'hole'
        ? [holeToPolygon(cut.points[0], cut.width)]
        : [cut.points, ...(cut.subLoops ?? [])];
    for (const cell of geo.cells) {
      for (const ring of rings) {
        const mapped = ring.map((p) => M.apply(cell.fromFolded, p));
        const clipped = clipConvex(mapped, cell.polygon);
        if (clipped.length >= 3) perCell.push(ensureCCW(clipped));
      }
    }
    if (perCell.length) groups.push({ cutId: cut.id, loops: perCell });
  }
  return groups;
}

/**
 * 孤岛点的最大嵌套深度:在【同一条闭合刀线】内部被几层环夹住。
 * 真碎片来自同一条刀路的同心外环+内环(外环之内、内环之外仍留纸),深度 >=2;
 * 不同刀线之间是并列镂空,各自独立、不累加。
 */
function maxNestingDepth(p: Pt, groups: { cutId: string; loops: Pt[][] }[]): number {
  let max = 0;
  for (const g of groups) {
    let depth = 0;
    for (const poly of g.loops) {
      if (pointInPolygon(p, poly)) depth++;
    }
    max = Math.max(max, depth);
  }
  return max;
}

/** 检测开放刀线端点是否悬空在 packet 内部(悬空端容易被学员误剪成碎口) */
function findDanglingEnds(art: Artwork): { cut: CutEntity; endIndex: number }[] {
  const geo = buildFoldGeometry(art.paper.width, art.paper.height, art.fold);
  const packet = geo.packetPolygon;
  const out: { cut: CutEntity; endIndex: number }[] = [];
  for (const cut of art.cuts) {
    if (cut.tool === 'hole' || cut.closed) continue;
    if (cut.points.length < 2) continue;
    const first = cut.points[0];
    const last = cut.points[cut.points.length - 1];
    if (pointInConvex(first, packet)) out.push({ cut, endIndex: 0 });
    if (pointInConvex(last, packet)) out.push({ cut, endIndex: cut.points.length - 1 });
  }
  return out;
}

export function analyzeArtwork(art: Artwork, opts: AnalyzeOptions = {}): AnalyzeResult {
  const cellMm = opts.cellMm ?? 0.5;
  const minBridgeMm = opts.minBridgeMm ?? 2;
  const geo = buildFoldGeometry(art.paper.width, art.paper.height, art.fold);

  const rz = new Rasterizer(art.paper.width, art.paper.height, cellMm);
  // 纸张外框(矩形)
  const hw = art.paper.width / 2;
  const hh = art.paper.height / 2;
  rz.fillSheet([
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ]);

  const pieces = unfoldCutPolygons(geo, art.cuts);
  for (const pc of pieces) rz.cutConvex(pc.polygon);

  const ra = rz.analyze(minBridgeMm);
  const issues: AnalyzeResult['issues'] = [];

  // 碎片语义判定:
  //   闭合刀路内部是"本该刻掉的料";真碎片是被外环与内环夹住、仍保留下来的纸,
  //   它同时落在 >=2 个闭合环内。单个闭合环(计数 1)是正常镂空,不报。
  const groups = unfoldedClosedLoops(art);
  const trueFragments = ra.fragments.filter((f) => maxNestingDepth(f.positions[0], groups) >= 2);

  // 碎片(孤岛):error
  for (const f of trueFragments) {
    issues.push({
      severity: 'error',
      kind: 'fragment',
      message: `发现与主体断开的碎片(约 ${(f.size * cellMm * cellMm).toFixed(1)} mm²),展开后会脱落。请加宽它与主体之间的连接桥,或把内侧刀路与外轮廓连通。`,
      positions: f.positions,
    });
  }

  // 整张分裂:多个接触纸边的连通域
  if (ra.splitComponents > 1) {
    issues.push({
      severity: 'error',
      kind: 'sheet-split',
      message: `纸张被刀线切成 ${ra.splitComponents} 个独立部分,成品会整体断开。请避免刀线贯通两侧纸边。`,
      positions: [],
    });
  }

  // 细颈:warning(仅报窄于阈值的)
  for (const neck of ra.necks) {
    if (neck.minWidth <= minBridgeMm) {
      issues.push({
        severity: 'warning',
        kind: 'thin-neck',
        message: `存在约 ${neck.minWidth.toFixed(1)} mm 宽的细连接,纸张张力下容易扯断,建议留足 ${minBridgeMm} mm 以上。`,
        positions: neck.positions,
        minWidth: neck.minWidth,
      });
    }
  }

  // 悬空刀线端点:info
  const dangling = findDanglingEnds(art);
  if (dangling.length) {
    issues.push({
      severity: 'info',
      kind: 'dangling',
      message: `${dangling.length} 处刀线端点停在纸层内部(未到纸边也未闭合),下剪时注意不要从端点撕裂。`,
      positions: [],
    });
  }

  if (issues.length === 0) {
    issues.push({
      severity: 'info',
      kind: 'ok',
      message: '检查通过:未发现断开碎片,连接宽度均在安全范围内。',
      positions: [],
    });
  }

  return {
    issues,
    componentCount: ra.result.componentCount,
    fragmentCount: trueFragments.length,
    minBridgeWidth: ra.minBridgeWidth,
  };
}
