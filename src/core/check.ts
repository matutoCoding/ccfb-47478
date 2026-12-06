/**
 * 检查编排：作品 → 折叠映射 → 展开 → 栅格 → 拓扑分析 → CheckReport。
 * 这是「断连检查不漏」的唯一入口，UI 与引擎自检都调用它。
 */
import { buildFoldMap, pointInPacket, unfoldAll } from './fold';
import { rasterizeUnfolded, type RasterMask } from './raster';
import { analyzeTopology, detectNecks } from './topology';
import type { Artwork, CheckOptions, CheckReport, CutPath, FoldMap } from './types';

export interface BuiltCheck {
  report: CheckReport;
  map: FoldMap;
  mask: RasterMask;
}

function polylineLengthMm(points: { x: number; y: number }[], closed: boolean): number {
  let len = 0;
  for (let i = 0; i < points.length - 1; i++) {
    len += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  if (closed && points.length > 2) {
    const a = points[points.length - 1];
    const b = points[0];
    len += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return len;
}

/** 路径级静态问题（坐标基准为折叠包） */
export function checkPathIssues(art: Artwork, map: FoldMap): CheckReport['issues'] {
  const issues: CheckReport['issues'] = [];
  for (const p of art.paths) {
    const name = p.name || (p.tool === 'hole' ? '刻孔' : '剪线');
    if (p.points.length < 2) {
      issues.push({ pathId: p.id, name, level: 'error', code: 'empty-path', message: '路径顶点不足，无法形成刀路' });
      continue;
    }
    if (p.tool === 'hole' && !p.closed) {
      issues.push({
        pathId: p.id, name, level: 'warning', code: 'hole-not-closed',
        message: '刻孔路径未闭合，展开后不能形成完整镂空孔，光源会从缺口异常透入',
      });
    }
    const out = p.points.find((pt) => !pointInPacket(pt, map, 0.05));
    if (out) {
      issues.push({
        pathId: p.id, name, level: 'warning', code: 'out-of-packet',
        message: `路径顶点 (${out.x.toFixed(1)}, ${out.y.toFixed(1)}) 超出折叠纸包范围，部分刀路不会落在纸上`,
      });
    }
  }
  return issues;
}

export function checkArtwork(art: Artwork, options: CheckOptions = {}): BuiltCheck {
  const map = buildFoldMap(art.paper, art.fold);
  const unfolded = unfoldAll(art.paths, map);
  const mask = rasterizeUnfolded(art.paper.widthMm, art.paper.heightMm, unfolded, {
    maxGridPx: options.maxGridPx ?? 1300,
  });
  const topo = analyzeTopology(mask, options);
  // 细桥在粗栅格上检测（抗剪线交汇/刀孔相切的单细胞毛刺）
  const neckMaskCoarse = rasterizeUnfolded(art.paper.widthMm, art.paper.heightMm, unfolded, {
    maxGridPx: options.neckGridPx ?? 560,
  });
  const necks = detectNecks(neckMaskCoarse, options);
  const issues = checkPathIssues(art, map);

  // 展开后全部层的刀路总长
  let cutLengthMm = 0;
  for (const up of unfolded) cutLengthMm += polylineLengthMm(up.points, up.closed);

  const hasDangerFragment = topo.fragments.some((f) => !f.debris);
  const hasDebris = topo.fragments.some((f) => f.debris);
  const hasDangerNeck = necks.some((n) => n.severity === 'danger');
  const hasThinNeck = necks.some((n) => n.severity === 'thin');
  const hasErrorIssue = issues.some((i) => i.level === 'error');
  const hasWarnIssue = issues.some((i) => i.level === 'warning');

  let verdict: CheckReport['verdict'] = 'ok';
  if (hasDangerFragment || hasDangerNeck || hasErrorIssue) verdict = 'danger';
  else if (hasDebris || hasThinNeck || hasWarnIssue) verdict = 'warning';

  const mainComp = topo.paperComps.find((c) => c.label === topo.mainLabel);
  const paperAreaMm2 = topo.paperComps.reduce((s, c) => s + c.count * mask.cellMm * mask.cellMm, 0);

  const report: CheckReport = {
    gridW: mask.gw,
    gridH: mask.gh,
    pxMm: mask.cellMm,
    paperComponents: topo.paperComps.length,
    mainAreaMm2: mainComp ? mainComp.count * mask.cellMm * mask.cellMm : 0,
    paperAreaMm2,
    fragments: topo.fragments,
    necks,
    holes: topo.holes,
    issues,
    cutLengthMm,
    verdict,
    overlay: topo.overlay,
  };
  return { report, map, mask };
}

/** 供实时预览使用的轻量掩膜（不做拓扑分析） */
export function previewMask(art: Artwork, maxGridPx = 640): RasterMask & { map: FoldMap } {
  const map = buildFoldMap(art.paper, art.fold);
  const unfolded = unfoldAll(art.paths, map);
  const mask = rasterizeUnfolded(art.paper.widthMm, art.paper.heightMm, unfolded, { maxGridPx });
  return { ...mask, map };
}

/** 路径工具：统计一条折叠包路径长度（编辑器显示用） */
export function pathLengthMm(p: CutPath): number {
  return polylineLengthMm(p.points, p.closed);
}
