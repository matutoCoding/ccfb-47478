// 展开映射:同一条 packet 刀线,对每个折叠单元:
//   1) 用 fromFolded 映回纸张坐标;
//   2) 与该单元的凸多边形求交,落在单元外的部分丢弃(刀线超出纸边)。
// 这是严格的逆过程:每个展开像素都能追溯到唯一单元与唯一 packet 刀线段。

import type { CutEntity, FoldGeometry, Pt } from '../types';
import * as M from './math/mat3';
import {
  clipConvex,
  clipPolylineToConvex,
  ensureCCW,
  holeToPolygon,
  strokeToConvexPieces,
} from './math/shapes';

export interface UnfoldedPiece {
  /** 展开后的凸多边形(纸张坐标 mm) */
  polygon: Pt[];
  /** 来源折叠单元 */
  cellIndex: number;
  /** 来源刀线 */
  cutId: string;
}

export interface UnfoldedLine {
  /** 中心线线段(纸张坐标 mm) */
  segments: Pt[][];
  cutId: string;
  kind: 'stroke' | 'hole';
  width: number;
}

/** 全部刀线展开后的填充多边形(用于渲染与断连栅格化) */
export function unfoldCutPolygons(geo: FoldGeometry, cuts: CutEntity[]): UnfoldedPiece[] {
  const out: UnfoldedPiece[] = [];
  for (const cut of cuts) {
    // packet 空间先把刀线变成凸多边形集合(含同心子环)
    let packetPolys: Pt[][];
    if (cut.tool === 'hole') {
      const c = cut.points[0];
      packetPolys = [holeToPolygon(c, cut.width)];
    } else {
      packetPolys = strokeToConvexPieces(cut.points, cut.width, cut.closed);
      for (const sub of cut.subLoops ?? []) {
        packetPolys.push(...strokeToConvexPieces(sub, cut.width, true));
      }
    }

    for (const cell of geo.cells) {
      for (const pp of packetPolys) {
        const mapped = pp.map((p) => M.apply(cell.fromFolded, p));
        const clipped = clipConvex(mapped, cell.polygon);
        if (clipped.length >= 3) {
          out.push({
            polygon: ensureCCW(clipped),
            cellIndex: cell.index,
            cutId: cut.id,
          });
        }
      }
    }
  }
  return out;
}

/** 全部刀线展开后的中心线(用于 SVG 打印稿,保持刀路语义) */
export function unfoldLineArt(geo: FoldGeometry, cuts: CutEntity[]): UnfoldedLine[] {
  const out: UnfoldedLine[] = [];
  for (const cut of cuts) {
    if (cut.tool === 'hole') {
      const segs: Pt[][] = [];
      const c = cut.points[0];
      for (const cell of geo.cells) {
        const circle = holeToPolygon(M.apply(cell.fromFolded, c), cut.width);
        const clipped = clipConvex(circle, cell.polygon);
        if (clipped.length >= 3) segs.push(clipped);
      }
      out.push({ segments: segs, cutId: cut.id, kind: 'hole', width: cut.width });
      continue;
    }

    const allSegs: Pt[][] = [];
    const rings = [cut.points, ...(cut.subLoops ?? [])];
    for (const ring of rings) {
      for (const cell of geo.cells) {
        const mapped = ring.map((p) => M.apply(cell.fromFolded, p));
        const inside = clipPolylineToConvex(mapped, cut.closed, cell.polygon);
        allSegs.push(...inside);
      }
    }
    out.push({ segments: allSegs, cutId: cut.id, kind: 'stroke', width: cut.width });
  }
  return out;
}

/** 单条 packet 折线的实时展开预览(编辑中光标用) */
export function previewPolylineUnfold(
  geo: FoldGeometry,
  points: Pt[],
  closed: boolean,
  width: number
): UnfoldedPiece[] {
  const packetPolys = strokeToConvexPieces(points, width, closed);
  const out: UnfoldedPiece[] = [];
  for (const cell of geo.cells) {
    for (const pp of packetPolys) {
      const mapped = pp.map((p) => M.apply(cell.fromFolded, p));
      const clipped = clipConvex(mapped, cell.polygon);
      if (clipped.length >= 3) out.push({ polygon: ensureCCW(clipped), cellIndex: cell.index, cutId: '__preview__' });
    }
  }
  return out;
}
